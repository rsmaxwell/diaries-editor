import { Component, Input, OnChanges, OnDestroy, SimpleChanges, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { QuillModule } from 'ngx-quill';
import { CdkDragDrop, DragDropModule } from '@angular/cdk/drag-drop';
import { AnnualQuillPreviewDirective } from './annual-quill-preview.directive';
import { Page } from '../../model/page';
import Quill from 'quill';
import { TEXT_EDITOR_MODULES, blockInlineImageInsertion } from '../../fragment/quill-text-toolbar';
import { BehaviorSubject, firstValueFrom, from, Subject, switchMap, take, takeUntil } from 'rxjs';
import { Dialog, DialogRef } from '@angular/cdk/dialog';
import { FileSelection, FilesListDialogComponent } from '../../files-list-dialog/files-list-dialog.component';
import { confirmation, openConfirmDialog } from '../../dialogs/confirm-dialog.component';
import { AnnualPlacement, annualTopicFilter, orderedAnnualFragments } from '../../model/annual-fragments';
import { AddAnnualFragmentRequest } from '../../model/annual-fragment-request';
import { Fragment } from '../../model/fragment';
import { MqttService } from '../../mqtt/mqtt.service';
import { LiveObjectListService } from '../../mqtt/live.object.list.service';
import { RpcService } from '../../mqtt/rpc.service';
import { FragmentLockService } from '../../fragment/fragment-lock.service';
import { FragmentReorderService } from '../../fragment/fragment-reorder.service';
import { EditorSignOutService } from '../../user/signout/editor-sign-out.service';
import { AlertService } from '../../alerts/alert.service';
import { alertText, describeRpcError, escapeHtml } from '../../utilities/rpc-reason';
import { DraftStore } from '../../drafts/draft-store';
import { AccessTokenService } from '../../user/token/accessTokenService';

/** 0070: what is kept of an unsaved annual fragment (new or being edited). */
export interface AnnualDraft {
  text: string;
  imageId: number | null;
  imageLabel: string;
  linkUrl: string;
}

/** Year-owned editorial material; deliberately distinct from Page/Marquee editing. */
@Component({
  selector: 'app-annual-editor',
  standalone: true,
  imports: [FormsModule, QuillModule, DragDropModule, AnnualQuillPreviewDirective],
  templateUrl: './annual-editor.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./annual-editor.component.scss']
})
export class AnnualEditorComponent implements OnChanges, OnDestroy {
  @Input({ required: true }) diaryId!: number;
  @Input() diaryName = '';
  @Input() pages: Page[] = [];
  private datedFragments: Fragment[] = [];
  private yearManuallySelected = false;
  private datedSubscription = new Subject<void>();
  year = new Date().getFullYear();
  placement: AnnualPlacement = 'PREAMBLE';
  fragments: Fragment[] = [];
  newText = '';
  newImageId: number | null = null;
  /** What the catalogue dialog returned for newImageId, shown beside the Choose button. */
  newImageLabel = '';
  newImageLinkUrl = '';
  editingId: number | null = null;
  editText = '';
  editImageLinkUrl = '';
  /** 0093-CHG: the Image being edited (null = none) and the catalogue path last chosen for it. */
  editImageId: number | null = null;
  editImageLabel = '';
  readonly editorModules = TEXT_EDITOR_MODULES;
  private imageInsertionGuards = new Map<HTMLElement, () => void>();
  readonly maxHtmlLength = 4096;
  private editQuill: Quill | null = null;
  private originalEditHtml = '';
  private pendingGroupRefresh = false;
  private leaving = false;
  private editLockHeld = false;
  /**
   * 0069 E1: refresh the edit lock at most once a minute while the text or link
   * changes. An editor left alone loses its lock on the server; Save re-takes it.
   */
  static readonly LOCK_REFRESH_INTERVAL_MS = 60_000;
  private lockRefreshTimer: ReturnType<typeof setInterval> | null = null;
  private lastRefreshedEdit = '';
  signOutSuspended = false;
  private unregisterSignOut?: () => void;
  private originalEditFragment: Fragment | null = null;
  contextConflict = false;
  private deferredDiaryChange = false;
  /** 0070: a new-fragment draft left earlier in this tab was put back. */
  newDraftRestored = false;
  /** 0070: annual fragments in the current group with an unsaved edit kept in this tab. */
  storedEditIds = new Set<number>();
  private draftSaveTimer: ReturnType<typeof setTimeout> | null = null;

  private get preserveContext(): boolean {
    return this.signOutSuspended || this.busy || this.hasUnsavedEditsForSignOut();
  }

  private applyDiaryChange(): void {
    this.deferredDiaryChange = false;
    this.contextConflict = false;
    this.yearManuallySelected = false;
    this.datedFragments = [];
    this.year = new Date().getFullYear();
    this.subscribeToDatedFragments();
    void this.requestGroupRefresh();
  }

  discardNewDraft(): void {
    if (this.signOutSuspended || this.busy || this.editingId !== null) return;
    this.newText = '';
    this.newImageId = null;
    this.newImageLabel = '';
    this.newImageLinkUrl = '';
    this.newDraftRestored = false;
    this.persistDrafts(); // 0070: discarded
    if (this.deferredDiaryChange) this.applyDiaryChange();
  }

  private hasNewText(): boolean {
    return !/^(?:\s|<p><br\s*\/?><\/p>|<p><\/p>)*$/i.test(this.newText ?? '');
  }

  hasNewDraft(): boolean {
    return this.hasNewText() || this.newImageId !== null || !!this.newImageLinkUrl.trim();
  }

  hasUnsavedEditsForSignOut(): boolean {
    return this.hasNewDraft() || this.hasEditChanges();
  }

  private hasEditChanges(): boolean {
    const original = this.originalEditFragment;
    return this.editingId !== null && (!original ||
      this.editImageLinkUrl.trim() !== (original.imageLinkUrl ?? '') ||
      this.editImageId !== (original.imageId ?? null) || !this.isTextUnchanged());
  }

  // ---------------------------------------------------------------------------
  // 0070-FEAT: drafts kept in this tab
  // ---------------------------------------------------------------------------

  private get userId(): number | null {
    return this.accessToken?.userId ?? null;
  }

  private newDraftKey(): string {
    return `${this.diaryId}/${this.year}/${this.placement}/new`;
  }

  private editDraftKey(fragmentId: number): string {
    return `edit/${fragmentId}`;
  }

  /** Called on every change to a buffer; stores shortly afterwards. */
  scheduleDraftSave(): void {
    if (!this.drafts) return;
    if (this.draftSaveTimer !== null) clearTimeout(this.draftSaveTimer);
    this.draftSaveTimer = setTimeout(() => {
      this.draftSaveTimer = null;
      this.persistDrafts();
    }, 300);
  }

  /** Store (or, with nothing left unsaved, forget) the new-fragment draft and the open edit. */
  persistDrafts(): void {
    if (!this.drafts) return;
    if (this.draftSaveTimer !== null) {
      clearTimeout(this.draftSaveTimer);
      this.draftSaveTimer = null;
    }
    const userId = this.userId;
    if (this.hasNewDraft()) {
      this.drafts.put<AnnualDraft>(userId, 'annual', this.newDraftKey(), null, {
        text: this.newText ?? '', imageId: this.newImageId, imageLabel: this.newImageLabel, linkUrl: this.newImageLinkUrl
      });
    } else {
      this.drafts.remove(userId, 'annual', this.newDraftKey());
    }
    const original = this.originalEditFragment;
    if (this.editingId !== null && original) {
      if (this.hasEditChanges()) {
        this.drafts.put<AnnualDraft>(userId, 'annual', this.editDraftKey(this.editingId), original.version ?? null, {
          text: this.editText ?? '', imageId: this.editImageId, imageLabel: this.editImageLabel, linkUrl: this.editImageLinkUrl
        });
        this.storedEditIds.add(this.editingId);
      } else if (!this.contextConflict) {
        this.forgetEditDraft(this.editingId);
      }
    }
  }

  private forgetEditDraft(fragmentId: number): void {
    this.drafts?.remove(this.userId, 'annual', this.editDraftKey(fragmentId));
    this.storedEditIds.delete(fragmentId);
  }

  private restoreNewDraft(): void {
    if (!this.drafts || this.hasNewDraft()) return;
    const draft = this.drafts.get<AnnualDraft>(this.userId, 'annual', this.newDraftKey());
    if (!draft) return;
    const p = draft.payload;
    this.newText = p.text ?? '';
    this.newImageId = p.imageId ?? null;
    this.newImageLabel = this.newImageId !== null ? (p.imageLabel ?? '') : '';
    this.newImageLinkUrl = this.newImageId !== null ? (p.linkUrl ?? '') : '';
    this.newDraftRestored = this.hasNewDraft();
    if (!this.newDraftRestored) this.drafts.remove(this.userId, 'annual', this.newDraftKey());
  }

  private refreshStoredEdits(): void {
    this.storedEditIds = new Set(this.drafts ? this.fragments
      .filter(f => f.id !== this.editingId && this.drafts!.get(this.userId, 'annual', this.editDraftKey(f.id)))
      .map(f => f.id) : []);
  }

  /**
   * Open the fragment for editing and put back the unsaved edit kept in this tab.
   * If the fragment changed on the server since, the edit is shown but cannot be saved (owner decision D3).
   */
  async resumeStoredEdit(fragment: Fragment): Promise<void> {
    const draft = this.drafts?.get<AnnualDraft>(this.userId, 'annual', this.editDraftKey(fragment.id));
    if (!draft) {
      this.storedEditIds.delete(fragment.id);
      return;
    }
    await this.beginEdit(fragment);
    if (this.editingId !== fragment.id) return;
    const p = draft.payload;
    this.editText = p.text ?? '';
    this.editImageId = p.imageId ?? null;
    this.editImageLabel = this.editImageId !== null ? (p.imageLabel ?? '') : '';
    this.editImageLinkUrl = this.editImageId !== null ? (p.linkUrl ?? '') : '';
    if (draft.baseVersion != null && draft.baseVersion !== fragment.version) {
      this.contextConflict = true;
      this.saveError = 'This annual fragment changed on the server after your unsaved edit was made. '
        + 'Your edit is shown but cannot be saved: copy your text, then Cancel to load the latest version.';
    }
  }

  /** Explicit discard of an unsaved edit kept in this tab. */
  discardStoredEdit(fragment: Fragment): void {
    if (this.signOutSuspended || this.busy) return;
    this.forgetEditDraft(fragment.id);
  }

  private async saveForSignOut(): Promise<void> {
    if (this.pendingGroupRefresh || this.contextConflict) throw new Error('Annual editing context changed; review the draft before signing out');
    if (this.editingId !== null) {
      const original = this.originalEditFragment;
      if (!original || !await this.save(original, true)) throw new Error('Annual edit could not be saved');
    }
    if (this.hasNewDraft() && !await this.add(true)) throw new Error('Annual draft could not be saved');
  }
  private idleWaiters: (() => void)[] = [];

  suspendForSignOut(): void {
    this.signOutSuspended = true;
  }

  async settleForSignOut(): Promise<void> {
    while (this.busy) await new Promise<void>(resolve => this.idleWaiters.push(resolve));
  }

  async releaseLocksForSignOut(): Promise<void> {
    if (!this.signOutSuspended) throw new Error('Annual editor must be suspended first');
    await this.settleForSignOut();
    if (this.editingId === null || !this.editLockHeld) return;
    const id = this.editingId;
    if (!await this.locks.unlockFragment(id, 'annual sign out'))
      throw new Error(`Unable to release annual Fragment ${id} lock`);
    this.editLockHeld = false;
  }

  resumeAfterSignOut(): void {
    this.signOutSuspended = false;
    // Keep the buffer open. Save reacquires a released lock before writing.
  }
  busy = false;
  saveError: string | null = null;
  reorderInFlight = false;
  private activeSubscription = new Subject<void>();
  private destroyed = new Subject<void>();

  constructor(
    private mqtt: MqttService,
    private liveLists: LiveObjectListService,
    private rpc: RpcService,
    private locks: FragmentLockService,
    private alerts: AlertService,
    private reorder: FragmentReorderService,
    signOut?: EditorSignOutService,
    private dialog?: Dialog,
    private drafts?: DraftStore,
    private accessToken?: AccessTokenService
  ) {
    this.unregisterSignOut = signOut?.register({
      freeze: () => this.suspendForSignOut(),
      settle: () => this.settleForSignOut(),
      hasUnsavedEdits: () => this.hasUnsavedEditsForSignOut(),
      save: () => this.saveForSignOut(),
      releaseLocks: () => this.releaseLocksForSignOut(),
      resume: () => this.resumeAfterSignOut()
    });
  }

  ngOnChanges(changes: SimpleChanges): void {
    if (changes['diaryId']) {
      if (this.preserveContext) {
        this.deferredDiaryChange = true;
        this.contextConflict = true;
        return;
      }
      this.applyDiaryChange();
    } else if (changes['pages']) {
      this.initialiseYearFromDated();
    }
  }

  changeYear(): void {
    if (this.signOutSuspended) return;
    this.yearManuallySelected = true;
    this.changeGroup();
  }

  changeGroup(): void {
    if (this.signOutSuspended || this.busy || this.editingId !== null || this.hasNewDraft()) return;
    void this.requestGroupRefresh();
  }

  /** A diary switch can arrive through @Input even while the editor is locked. */
  private async requestGroupRefresh(): Promise<void> {
    if (this.leaving) return;
    if (this.busy || this.signOutSuspended) {
      this.pendingGroupRefresh = true;
      return;
    }
    this.pendingGroupRefresh = false;
    if (this.editingId !== null) {
      await this.cancel();
      if (this.editingId !== null || this.leaving) {
        // Failed unlock: keep editor and its buffer for explicit retry.
        return;
      }
    }
    if (!this.leaving) this.subscribeToGroup();
  }

  private finishOperation(): void {
    this.busy = false;
    for (const resolve of this.idleWaiters.splice(0)) resolve();
    if (this.pendingGroupRefresh && !this.leaving && !this.signOutSuspended) void this.requestGroupRefresh();
  }

  onEditQuillCreated(editor: Quill): void {
    this.editQuill = editor;
    this.onQuillCreated(editor);
  }

  onQuillCreated(editor: Quill): void {
    if (!this.imageInsertionGuards.has(editor.root)) {
      this.imageInsertionGuards.set(editor.root, blockInlineImageInsertion(editor.root, editor));
    }
  }

  /** Compare rich-text operations, not Quill's normalised HTML string. */
  private isTextUnchanged(): boolean {
    if ((this.editText ?? '') === this.originalEditHtml) return true;
    if (!this.editQuill) return false;
    try {
      const original = this.editQuill.clipboard.convert({ html: this.originalEditHtml });
      const edited = this.editQuill.clipboard.convert({ html: this.editText ?? '' });
      return JSON.stringify(original.ops) === JSON.stringify(edited.ops);
    } catch {
      return false;
    }
  }

  private subscribeToDatedFragments(): void {
    this.datedSubscription.next();
    if (!Number.isSafeInteger(this.diaryId) || this.diaryId <= 0) return;
    const diaryId = this.diaryId;
    from(this.mqtt.getConnection()).pipe(
      switchMap(client => this.liveLists.subscribeToTopicTree$<Fragment>(
        client, ['diaries/fragments/+'], buf => JSON.parse(buf.toString()) as Fragment
      )),
      takeUntil(this.datedSubscription),
      takeUntil(this.destroyed)
    ).subscribe({
      next: items => {
        if (this.diaryId !== diaryId) return;
        this.datedFragments = items;
        this.initialiseYearFromDated();
      },
      error: err => this.alerts.error(alertText(err, 'Could not load the fragments'))
    });
  }

  private initialiseYearFromDated(): void {
    if (this.hasNewDraft() || this.deferredDiaryChange || this.signOutSuspended || this.yearManuallySelected || this.editingId !== null || this.busy) return;
    const pageIds = new Set(this.pages.filter(p => p.diaryId === this.diaryId).map(p => p.id));
    const dates = this.datedFragments.filter(f =>
      (f.placement === 'DATED' || !f.placement) &&
      f.pageId != null && pageIds.has(f.pageId) &&
      Number.isInteger(f.year) && f.year >= 1 && f.year <= 9999
    );
    if (!dates.length) return;
    const year = Math.min(...dates.map(f => f.year));
    if (year !== this.year) {
      this.year = year;
      void this.requestGroupRefresh();
    }
  }

  private subscribeToGroup(): void {
    this.activeSubscription.next();
    this.fragments = [];
    this.storedEditIds.clear();
    this.restoreNewDraft();
    if (!Number.isSafeInteger(this.diaryId) || this.diaryId <= 0 ||
        !Number.isSafeInteger(this.year) || this.year < 1 || this.year > 9999) return;
    const year = this.year;
    const placement = this.placement;
    const filter = annualTopicFilter(year, placement);
    from(this.mqtt.getConnection()).pipe(
      switchMap(client => this.liveLists.subscribeToTopicTree$<Fragment>(
        client, [filter], buf => JSON.parse(buf.toString()) as Fragment
      )),
      takeUntil(this.activeSubscription),
      takeUntil(this.destroyed)
    ).subscribe({
      next: items => this.acceptGroup(items, year, placement),
      error: err => this.alerts.error(alertText(err, 'Could not load the fragments'))
    });
  }

  private acceptGroup(items: Fragment[], year: number, placement: AnnualPlacement): void {
    const next = orderedAnnualFragments(items, year, placement);
    const original = this.originalEditFragment;
    if (this.editingId !== null && original && !this.busy) {
      const current = next.find(f => f.id === original.id);
      if (!current || current.version !== original.version || current.imageId !== original.imageId ||
          current.text !== original.text || current.imageLinkUrl !== original.imageLinkUrl) {
        this.contextConflict = true;
        this.saveError = 'The annual fragment changed on the server. Copy your edits before cancelling.';
        // Preserve the row and its editor even if the retained object was removed.
        this.fragments = next.filter(f => f.id !== original.id).concat(original)
          .sort((a, b) => a.sequence - b.sequence || a.id - b.id);
        return;
      }
    }
    if (!this.contextConflict) {
      this.fragments = next;
      this.refreshStoredEdits();
    }
  }

  async add(forSignOut = false): Promise<boolean> {
    if (this.contextConflict || (this.signOutSuspended && !forSignOut) || this.busy || this.editingId !== null) return false;
    this.busy = true;
    try {
      const last = this.fragments[this.fragments.length - 1];
      const request = new AddAnnualFragmentRequest({
        year: this.year, placement: this.placement,
        sequence: last ? last.sequence + 1 : 1,
        text: this.newText ?? '',
        // 0093-CHG: one fragment kind; the Image and the link are optional.
        imageId: this.newImageId ?? undefined,
        // A link needs an Image; it is only offered (and sent) with one.
        imageLinkUrl: this.newImageId !== null ? (this.newImageLinkUrl.trim() || undefined) : undefined
      });
      await firstValueFrom(this.rpc.addAnnualFragment$(request).pipe(take(1)));
      this.newText = '';
      this.newImageId = null;
      this.newImageLabel = '';
      this.newImageLinkUrl = '';
      this.newDraftRestored = false;
      this.persistDrafts(); // 0070: saved, so the draft is forgotten
      return true;
    } catch (err) { this.alerts.error(alertText(err, 'Could not add the fragment')); return false; }
    finally { this.finishOperation(); }
  }

  /**
   * 0093-CHG: choose the new fragment's Image from the Image Catalogue, using the same
   * catalogue-image dialog as Select image on a page fragment.
   */
  async chooseNewImage(): Promise<void> {
    if (this.signOutSuspended || this.busy || this.editingId !== null) return;
    const chosen = await this.pickCatalogueImage('Choose a catalogued Image for the new annual fragment');
    if (!chosen) return;
    this.newImageId = chosen.id;
    this.newImageLabel = chosen.label;
    this.persistDrafts();
  }

  /** 0093-CHG: choose, change or clear the Image of the annual fragment being edited. */
  async chooseEditImage(): Promise<void> {
    if (this.signOutSuspended || this.busy || this.editingId === null) return;
    const chosen = await this.pickCatalogueImage(`Choose a catalogued Image for fragment ${this.editingId}`);
    if (!chosen) return;
    this.editImageId = chosen.id;
    this.editImageLabel = chosen.label;
    this.persistDrafts();
  }

  /** Clearing the Image also clears the link: a link needs an Image. */
  clearEditImage(): void {
    this.editImageId = null;
    this.editImageLabel = '';
    this.editImageLinkUrl = '';
    this.persistDrafts();
  }

  /** The catalogue-image dialog used by Select image on page fragments; null if cancelled or refused. */
  private async pickCatalogueImage(ariaLabel: string): Promise<{ id: number; label: string } | null> {
    if (!this.dialog) return null;
    const path$ = new BehaviorSubject<string>(this.diaryName?.trim() ? `/${this.diaryName.trim()}/images` : '/');
    const ref: DialogRef<FileSelection, FilesListDialogComponent> =
      this.dialog.open(FilesListDialogComponent, {
        width: '80vw',
        height: '70vh',
        minWidth: 'min(560px, 96vw)',
        minHeight: 'min(380px, 92vh)',
        maxWidth: '96vw',
        maxHeight: '92vh',
        panelClass: 'files-dialog-panel',
        ariaLabel,
        autoFocus: 'first-tabbable',
        restoreFocus: true,
        data: { path$, select: true, selectionMode: 'catalogue-image' }
      });
    let selection: FileSelection | undefined;
    try {
      selection = await firstValueFrom(ref.closed.pipe(take(1)));
    } finally {
      path$.complete();
    }
    if (!selection) return null;
    const imageId = selection.imageId;
    if (!Number.isInteger(imageId) || (imageId as number) <= 0) {
      this.alerts.error('The selected file is not a catalogued Image.');
      return null;
    }
    return { id: imageId as number, label: selection.relativePath || selection.name || '' };
  }

  /** Clearing the Image also clears the link: a link needs an Image (0093-CHG). */
  clearNewImage(): void {
    this.newImageId = null;
    this.newImageLabel = '';
    this.newImageLinkUrl = '';
    this.persistDrafts();
  }

  async beginEdit(fragment: Fragment): Promise<void> {
    if (this.signOutSuspended || this.busy || this.editingId !== null) return;
    this.busy = true;
    try {
      if (await this.locks.lockFragmentForEdit(fragment.id)) {
        if (this.leaving) {
          if (!await this.locks.unlockFragment(fragment.id, 'editor destroyed during lock'))
            this.alerts.error('Unable to release annual Fragment lock on navigation');
          return;
        }
        this.saveError = null;
        this.editLockHeld = true;
        this.editingId = fragment.id;
        this.originalEditFragment = { ...fragment };
        this.originalEditHtml = fragment.text ?? '';
        this.editText = this.originalEditHtml;
        this.editQuill = null;
        this.editImageLinkUrl = fragment.imageLinkUrl ?? '';
        this.editImageId = fragment.imageId ?? null;
        this.editImageLabel = '';
        this.startLockRefresh();
      }
    } finally { this.finishOperation(); }
  }

  async save(fragment: Fragment, forSignOut = false): Promise<boolean> {
    if (this.contextConflict || (this.signOutSuspended && !forSignOut) || this.busy || this.editingId !== fragment.id) return false;
    fragment = this.originalEditFragment ?? fragment;
    this.busy = true;
    this.saveError = null;
    try {
      // 0069 E3: always (re)take the lock before writing. It may have expired on
      // the server while the editor was idle; for a held lock this is a refresh.
      if (!await this.locks.lockFragmentForEdit(fragment.id))
        throw new Error('Unable to reacquire annual Fragment lock');
      this.editLockHeld = true;
      // 0093-CHG: one fragment kind; text, Image and link are saved together in one update.
      if ((this.editText ?? '').length > this.maxHtmlLength)
        throw new Error(`Text exceeds ${this.maxHtmlLength} characters (HTML)`);
      // A link needs an Image: without one, nothing is sent for the link (clearing the Image clears it).
      const requestedLink = this.editImageId !== null ? this.editImageLinkUrl.trim() : '';
      const imageChanged = this.editImageId !== (fragment.imageId ?? null);
      const linkChanged = this.editImageId !== null && requestedLink !== (fragment.imageLinkUrl ?? '');
      const edited = { ...fragment, text: this.isTextUnchanged() ? fragment.text : (this.editText ?? '') };
      if (imageChanged || linkChanged) {
        const change: { imageId?: number | null; link?: { set: string } | { clear: true } } = {};
        if (imageChanged) change.imageId = this.editImageId;
        if (linkChanged) change.link = requestedLink ? { set: requestedLink } : { clear: true };
        await firstValueFrom(this.rpc.updateFragmentContent$(edited, change).pipe(take(1)));
      } else if (!this.isTextUnchanged()) {
        await firstValueFrom(this.rpc.updateFragment$(edited).pipe(take(1)));
      } else if (!await this.locks.unlockFragment(fragment.id, 'annual edit unchanged')) {
        throw new Error('Unable to release annual Fragment lock');
      }
      this.editLockHeld = false;
      this.editingId = null;
      this.editQuill = null;
      this.stopLockRefresh();
      this.forgetEditDraft(fragment.id); // 0070: saved
      return true;
    } catch (err) {
      this.saveError = `Unable to save fragment ${fragment.id}. ${describeRpcError(err)} Your changes have not been saved.`;
      this.alerts.error(escapeHtml(this.saveError));
      // Keep the buffer for retry while mounted; a destroyed editor must release its lock.
      if (this.leaving && this.editingId !== null && this.editLockHeld) {
        if (await this.locks.unlockFragment(this.editingId, 'failed annual save after navigation')) {
          this.editLockHeld = false;
          this.editingId = null;
          this.stopLockRefresh();
        }
        else this.alerts.error('Unable to release annual Fragment lock on navigation');
      }
      return false;
    } finally { this.finishOperation(); }
  }

  async cancel(): Promise<void> {
    if (this.signOutSuspended || this.busy || this.editingId === null) return;
    this.busy = true;
    try {
      const cancelledId = this.editingId;
      if (!this.editLockHeld || await this.locks.unlockFragment(this.editingId, 'cancel annual edit')) {
        this.forgetEditDraft(cancelledId); // 0070: Cancel discards the edit
        this.editLockHeld = false;
        this.editingId = null;
        this.stopLockRefresh();
        this.editQuill = null;
        this.saveError = null;
        if (!this.deferredDiaryChange) {
          if (this.contextConflict) this.subscribeToGroup();
          this.contextConflict = false;
        } else if (!this.hasNewDraft()) this.applyDiaryChange();
      }
      else this.alerts.error('Unable to release annual Fragment lock');
    } finally { this.finishOperation(); }
  }

  async delete(fragment: Fragment): Promise<void> {
    if (this.signOutSuspended || this.busy || this.editingId !== null || !this.dialog) return;
    // 0061-FEAT: the shared confirmation dialog (was the browser's confirm()).
    const ref = openConfirmDialog(this.dialog, confirmation(
      'Delete fragment?', `Delete annual Fragment ${fragment.id}? This cannot be undone.`, 'Delete fragment', 'danger'));
    if ((await firstValueFrom(ref.closed, { defaultValue: undefined })) !== true) return;
    if (this.signOutSuspended || this.busy || this.editingId !== null) return;
    this.busy = true;
    let acquired = false;
    try {
      acquired = await this.locks.lockFragmentForEdit(fragment.id);
      if (!acquired) return;
      await firstValueFrom(this.rpc.deleteFragment$(fragment.id).pipe(take(1)));
      acquired = false;
    } catch (err) { this.alerts.error(alertText(err, 'Could not delete the fragment')); }
    finally {
      if (acquired) await this.locks.unlockFragmentAfterFailedEdit(fragment.id);
      this.finishOperation();
    }
  }

  /** Reorder within the selected calendar year and section only. */
  async drop(event: CdkDragDrop<Fragment[]>): Promise<void> {
    if (this.signOutSuspended || this.busy || this.editingId !== null) return;
    const plan = this.reorder.plan(this.fragments, event.previousIndex, event.currentIndex);
    if (!plan) return;

    this.busy = true;
    this.reorderInFlight = true;
    try {
      const saved = await this.reorder.persist(plan, items => this.fragments = items);
      if (!saved) this.fragments = plan.original;
    } catch (err) {
      this.fragments = plan.original;
      this.alerts.error(alertText(err, 'Could not reorder the annual fragments'));
    } finally {
      this.reorderInFlight = false;
      this.finishOperation();
    }
  }

  private editSnapshot(): string {
    return JSON.stringify([this.editText ?? '', this.editImageLinkUrl ?? '']);
  }

  private startLockRefresh(): void {
    this.stopLockRefresh();
    this.lastRefreshedEdit = this.editSnapshot();
    this.lockRefreshTimer = setInterval(() => this.refreshLockIfActive(), AnnualEditorComponent.LOCK_REFRESH_INTERVAL_MS);
  }

  private stopLockRefresh(): void {
    if (this.lockRefreshTimer !== null) {
      clearInterval(this.lockRefreshTimer);
      this.lockRefreshTimer = null;
    }
  }

  /** 0069 E1: refresh only if the edit changed since the previous refresh. */
  private refreshLockIfActive(): void {
    const id = this.editingId;
    if (id === null || this.leaving) {
      this.stopLockRefresh();
      return;
    }
    if (!this.editLockHeld || this.busy || this.signOutSuspended || this.contextConflict) return;
    const snapshot = this.editSnapshot();
    if (snapshot === this.lastRefreshedEdit) return;
    this.lastRefreshedEdit = snapshot;
    void this.locks.lockFragmentForEdit(id);
  }

  ngOnDestroy(): void {
    // 0070: keep the latest changes (reload, authentication loss, leaving the page).
    // After a voluntary sign-out the DraftStore refuses writes until the next sign-in.
    this.persistDrafts();
    this.stopLockRefresh();
    this.unregisterSignOut?.();
    for (const stop of this.imageInsertionGuards.values()) stop();
    this.imageInsertionGuards.clear();
    this.leaving = true;
    this.activeSubscription.next();
    this.activeSubscription.complete();
    this.datedSubscription.next();
    this.datedSubscription.complete();
    this.destroyed.next();
    this.destroyed.complete();
    if (this.editingId !== null && this.editLockHeld && !this.busy) {
      // Best effort on navigation; never race a save RPC with an unlock.
      void this.locks.unlockFragment(this.editingId, 'leave annual editor').then(unlocked => {
        if (!unlocked) this.alerts.error('Unable to release annual Fragment lock on navigation');
      });
    }
  }
}
