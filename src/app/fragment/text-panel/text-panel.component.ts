import { EditorSignOutService } from '../../user/signout/editor-sign-out.service';
import { Component, OnDestroy, OnInit, ViewChild, ChangeDetectionStrategy } from '@angular/core';
import { ModelContext } from '../../model/model-context';
import { EditLockInfo, Fragment } from '../../model/fragment';
import { auditTime, combineLatest, distinctUntilChanged, firstValueFrom, from, Subject, take, takeUntil, throwIfEmpty } from 'rxjs';
import { QuillModule } from 'ngx-quill';
import { FormControl, FormGroup, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { RpcError, RpcService } from '../../mqtt/rpc.service';

// import the Material modules and types
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatDatepickerModule, MatDatepicker } from '@angular/material/datepicker';
import { MatNativeDateModule } from '@angular/material/core';
import { MatDatepickerInputEvent } from '@angular/material/datepicker';
import { DateFormatter } from '../../utilities/DateFormatter';
import Quill from 'quill';
import { TEXT_EDITOR_MODULES, blockInlineImageInsertion } from '../quill-text-toolbar';
import { AccessTokenService } from '../../user/token/accessTokenService';
import { RefreshTokenService } from '../../user/token/refreshTokenService';
import { HttpStatusCode } from '@angular/common/http';
import { Router } from '@angular/router';
import { FragmentLockService } from '../fragment-lock.service';
import { ConfigService } from '../../config/config.service';
import { buildLegacyImageBaseUrl, resolveLegacyFragmentHtml, restoreLegacyFragmentHtml } from '../../utilities/legacy-fragment-html.pipe';
import { FragmentActionsComponent, FragmentImageReferenceComponent } from '../panel-actions.component';
import { DraftStore } from '../../drafts/draft-store';

/** 0070: what is kept of an unsaved transcription/date edit. */
export interface FragmentDraft {
  html: string;
  year: number;
  month: number;
  day: number;
}

@Component({
  selector: 'app-text-panel',
  standalone: true,
  imports: [
    QuillModule,
    ReactiveFormsModule,
    FormsModule,
    MatFormFieldModule,
    MatInputModule,
    MatDatepickerModule,
    MatNativeDateModule,
    FragmentActionsComponent,
    FragmentImageReferenceComponent
],
  templateUrl: './text-panel.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./text-panel.component.scss']
})
export class TextPanelComponent implements OnInit, OnDestroy {


  @ViewChild('picker') picker!: MatDatepicker<Date>;

  fragment: Fragment | null = null;
  htmlContent = '';  // two-way bound HTML

  private originalYear = 0;
  private originalMonth = 0;
  private originalDay = 0;

  form: FormGroup = new FormGroup({
    body: new FormControl('<p>Hello, Quill!</p>')
  });

  editorModules = TEXT_EDITOR_MODULES;
  private stopImageInsertionGuard?: () => void;

  formattedDate = '';
  isDateValid = false;
  saveInFlight = false;
  saveError: string | null = null;
  retainedEditConflict = false;
  /** 0069 E5: feedback for the Copy and Refresh conflict actions. */
  conflictActionMessage: string | null = null;
  /** 0070: unsaved changes from earlier in this tab were put back into the editor. */
  draftRestored = false;
  private saveFragmentIdInFlight: number | null = null;
  /**
   * 0069 E1: refresh the lock while the user types. The Responder expires a lock
   * one timeout after its last refresh, so an editor left alone loses its lock,
   * but never its text.
   */
  static readonly LOCK_REFRESH_INTERVAL_MS = 60_000;
  private lockRefreshTimer: ReturnType<typeof setInterval> | null = null;
  private inputSinceLockRefresh = false;
  /** 0069 E3: the fragment whose lock this editor last held (detects a lock that expired on the server). */
  private lockHeldForFragmentId: number | null = null;
  /** 0069 E5: latest retained (server) copy of the fragment, used by Refresh during a conflict. */
  private latestServerFragment: Fragment | null = null;
  private latestLegacyImageBaseUrl = '';
  private destroyed = false;
  private destroy$ = new Subject<void>();
  // Serialize lock/unlock RPCs per Fragment. Undo, re-edit and navigation can
  // otherwise overtake an outstanding request and leave a lock stranded.
  private lockOperations = new Map<number, { kind: 'lock' | 'unlock'; promise: Promise<void> }>();
  private readonly failedUnlocks = new Set<number>();
  private lockReconciliationSuspended = false;
  signOutFrozen = false;
  private unregisterSignOut?: () => void;
  private readonly pendingSaves = new Set<Promise<boolean>>();
  private failedLockForFragmentId: number | null = null;
  private datePickerOpen = false;
  private quill?: Quill;
  private editorServerText = '';
  // Quill may normalise loaded markup (e.g. harmless spans or HTML entities).
  // Compare canonical rich-text operations, not only the serialized HTML.
  private canonicalSavedHtml: string | null = null;
  private canonicalEditedHtml: string | null = null;
  private lastCanonicalEditedSource: string | null = null;
  private legacyImageBaseUrl = '';

  // Tracks the fragment we are currently "on" so we can unlock when leaving
  private currentFragment: Fragment | null = null;

  constructor(
    private modelContext: ModelContext,
    private rpcService: RpcService,
    private accessTokenService: AccessTokenService,
    private refreshTokenService: RefreshTokenService,
    private router: Router,
    private fragmentLockService: FragmentLockService,
    private configService: ConfigService,
    private signOutService?: EditorSignOutService,
    private drafts?: DraftStore
  ) {
    this.unregisterSignOut = this.signOutService?.register({
      freeze: () => {
        this.signOutFrozen = true;
        this.suspendLockReconciliation();
        this.picker?.close();
        this.updateEditorReadOnlyState();
      },
      settle: () => this.settleForSignOut(),
      hasUnsavedEdits: () => this.hasEdits,
      save: () => this.saveForSignOut(),
      releaseLocks: () => this.releaseLocksForSignOut(),
      resume: () => {
        this.signOutFrozen = false;
        this.updateEditorReadOnlyState();
        this.resumeLockReconciliation();
      }
    });
  }

  private async settleForSignOut(): Promise<void> {
    while (this.pendingSaves.size || this.lockOperations.size) {
      await Promise.all([...this.pendingSaves, ...[...this.lockOperations.values()].map(op => op.promise)]);
    }
  }

  private async saveForSignOut(): Promise<void> {
    await this.settleForSignOut();
    const id = this.fragment?.id;
    if (!this.hasEdits) return;
    if (this.retainedEditConflict) throw new Error('Transcription changed on the server; preserve your draft before reloading the fragment');
    if (id == null || this.isLockedByOther) throw new Error('Cannot save transcription without its lock');
    if (!this.isLockedByMe) await this.lockCurrentFragmentForBodyEdit(id);
    if (this.fragment?.id !== id || !this.isLockedByMe || !await this.onSave(true)) {
      throw new Error('Unable to save transcription before sign out');
    }
  }


  // ---------------------------------------------------------------------------
  // Angular lifecycle
  // ---------------------------------------------------------------------------

  ngOnInit(): void {
    console.log(`TextPanelComponent.ngOnInit`);

    const bodyCtrl = this.form.get('body')!;

    // 1) Keep the panel updated when selected fragment OR lock owner changes
    const selectedFragment$ = this.modelContext.selectedFragment$
      .pipe(
        distinctUntilChanged((a, b) => {
          if (a === b) return true;
          if (!a || !b) return false;

          const aLock = a.lock ?? null;
          const bLock = b.lock ?? null;

          return a.id === b.id
            && a.version === b.version
            && aLock?.lockUserId === bLock?.lockUserId
            && aLock?.lockSessionId === bLock?.lockSessionId
            && aLock?.lockTimeStamp === bLock?.lockTimeStamp
            && aLock?.lockUserName === bLock?.lockUserName
            && aLock?.lockKnownAs === bLock?.lockKnownAs;
        })
      );

    combineLatest([
      selectedFragment$,
      this.modelContext.selectedDiary$,
      from(this.configService.getConfig())
    ])
      .pipe(takeUntil(this.destroy$))
      .subscribe(([fragment, diary, config]) => {
        const prevId = this.fragment?.id ?? null;
        const nextId = fragment?.id ?? null;
        const switchingFragment = prevId !== nextId;

        const nextLegacyImageBaseUrl = buildLegacyImageBaseUrl(
          config.baseUrl,
          config.files,
          diary.name
        );
        const legacyImageBaseChanged = this.legacyImageBaseUrl !== nextLegacyImageBaseUrl;
        this.latestServerFragment = fragment ? { ...fragment } : null;
        this.latestLegacyImageBaseUrl = nextLegacyImageBaseUrl;

        // A retained notification is not permission to replace a local draft
        // or rebase it onto a newer server version. Keep the edit baseline and
        // local date, but observe the latest lock ownership for safety.
        if (!switchingFragment && fragment && this.fragment) {
          const local = this.fragment;
          if (this.saveFragmentIdInFlight === local.id && fragment.version < local.version) {
            // An old retained snapshot may precede the outstanding save ACK.
            return;
          }
          if (this.hasEdits || this.retainedEditConflict) {
            const changed = fragment.version !== local.version ||
              fragment.text !== local.text || fragment.sequence !== local.sequence ||
              (fragment.year || 0) !== this.originalYear ||
              (fragment.month || 0) !== this.originalMonth ||
              (fragment.day || 0) !== this.originalDay || legacyImageBaseChanged;
            if (changed) this.retainedEditConflict = true;
            this.fragment = { ...local, lock: fragment.lock };
            this.currentFragment = this.fragment;
            this.updateEditorReadOnlyState();
            // 0069 E2: a retained notification never (re)acquires a lock; only input or Save does.
            if (this.hasEdits) this.reconcileFragmentLock(undefined, false);
            return;
          }
        }
        this.legacyImageBaseUrl = nextLegacyImageBaseUrl;

        const leaving = this.fragment;

        console.log(`TextPanelComponent: we are leaving fragment.id=${leaving?.id}`);

        if (switchingFragment) {
          // 0070: keep the latest keystrokes of the fragment being left.
          this.persistDraft();
          /*
           * If an update for the fragment we are leaving is already in flight,
           * do not race that update with a separate unlock RPC. UpdateFragment
           * clears the lock atomically on success; its error path performs the
           * failed-edit unlock for the original fragment id.
           */
          if (leaving?.id !== this.saveFragmentIdInFlight) {
            void this.releaseFragmentLockIfOwned(leaving, 'switching fragment');
          }
        }

        // Track current fragment after any switch logic
        this.currentFragment = fragment ? { ...fragment } : null;

        // Capture previous server text before we overwrite this.fragment
        const prevServerText = this.fragment?.text ?? '';
        const nextServerText = fragment?.text ?? '';
        const nextEditorText = resolveLegacyFragmentHtml(nextServerText, this.legacyImageBaseUrl);

        // now update fragment reference
        this.fragment = this.currentFragment;

        if (switchingFragment) {
          this.saveError = null;
          this.draftRestored = false;
          this.retainedEditConflict = false;
          this.conflictActionMessage = null;
          this.lockHeldForFragmentId = null;
          this.stopLockRefresh();
          this.datePickerOpen = false;
          this.failedLockForFragmentId = null;
        }

        // update baselines from server (important so Save becomes grey after sync)
        if (fragment) {
          this.originalYear = fragment.year;
          this.originalMonth = fragment.month;
          this.originalDay = fragment.day;
        } else {
          this.originalYear = 0;
          this.originalMonth = 0;
          this.originalDay = 0;
        }

        const serverTextChanged = prevServerText !== nextServerText;

        if (switchingFragment || serverTextChanged || legacyImageBaseChanged) {
          const sel = this.quill?.getSelection();
          this.editorServerText = nextEditorText;
          this.invalidateCanonicalBodyCache();
          bodyCtrl.setValue(nextEditorText, { emitEvent: false, emitModelToViewChange: true });

          // Restore cursor only when staying on the same fragment
          if (sel && this.quill && !switchingFragment) {
            queueMicrotask(() => this.quill?.setSelection(sel.index, sel.length ?? 0, 'silent'));
          }
        }

        const df = fragment
          ? new DateFormatter(fragment.year, fragment.month, fragment.day)
          : new DateFormatter(0, 0, 0);

        this.formattedDate = df.formattedDate;
        this.isDateValid = df.isDateValid;

        if (switchingFragment && fragment) this.restoreDraft(fragment);

        this.updateEditorReadOnlyState();
        // Do not release an already-owned lock merely because its retained
        // state arrived; only an edit/undo or a completed RPC triggers release.
        // 0069 E2: nor (re)acquire one: only input or Save does.
        if (this.hasEdits) this.reconcileFragmentLock(undefined, false);
      });

    // Reconcile the complete body/date dirty state on EVERY body change.
    // A single true->false transition is not enough when an RPC arrives late.
    bodyCtrl.valueChanges
      .pipe(auditTime(0), takeUntil(this.destroy$))
      .subscribe(() => {
        this.failedLockForFragmentId = null; // another edit permits a new attempt
        this.inputSinceLockRefresh = true;
        this.reconcileFragmentLock();
      });

    // 0070: keep the unsaved draft in this tab so a reload or a new sign-in can restore it.
    bodyCtrl.valueChanges
      .pipe(auditTime(300), takeUntil(this.destroy$))
      .subscribe(() => this.persistDraft());
  }

  /** 0070: store (or, with no edits left, forget) this fragment's draft. */
  private persistDraft(): void {
    const fragment = this.fragment;
    if (!this.drafts || !fragment || this.destroyed) return;
    const userId = this.accessTokenService.userId;
    if (!this.hasEdits) {
      if (!this.retainedEditConflict) this.drafts.remove(userId, 'fragment', fragment.id);
      return;
    }
    this.drafts.put<FragmentDraft>(userId, 'fragment', fragment.id, fragment.version ?? null, {
      html: (this.form.get('body')!.value as string) ?? '',
      year: fragment.year || 0,
      month: fragment.month || 0,
      day: fragment.day || 0
    });
  }

  /**
   * 0070: put back a draft left in this tab (reload, authentication loss, or
   * leaving the fragment). A draft started from an older version than the
   * server's is shown as a conflict and is never saved over the newer version.
   */
  private restoreDraft(fragment: Fragment): void {
    const userId = this.accessTokenService.userId;
    const draft = this.drafts?.get<FragmentDraft>(userId, 'fragment', fragment.id);
    if (!draft || this.fragment?.id !== fragment.id) return;
    const payload = draft.payload;
    this.form.get('body')!.setValue(payload.html ?? '', { emitEvent: false, emitModelToViewChange: true });
    this.fragment.year = payload.year || 0;
    this.fragment.month = payload.month || 0;
    this.fragment.day = payload.day || 0;
    const df = new DateFormatter(this.fragment.year, this.fragment.month, this.fragment.day);
    this.formattedDate = df.formattedDate;
    this.isDateValid = df.isDateValid;
    if (!this.hasEdits) {
      this.drafts!.remove(userId, 'fragment', fragment.id);
      return;
    }
    if (draft.baseVersion != null && draft.baseVersion !== fragment.version) {
      // Keep the draft's own baseline: a Save would be refused as stale anyway.
      this.fragment.version = draft.baseVersion;
      this.retainedEditConflict = true;
    }
    this.draftRestored = true;
    // No lock is taken on restore (0069 E2); the next input or Save takes it (0069 E3 path).
    this.lockHeldForFragmentId = fragment.id;
  }

  ngOnDestroy(): void {
    console.log(`TextPanelComponent.ngOnDestroy`);

    // 0070: keep the latest keystrokes (reload, authentication loss, leaving the page).
    // After a voluntary sign-out the DraftStore refuses writes until the next sign-in.
    this.persistDraft();
    this.destroyed = true;
    this.stopLockRefresh();
    this.unregisterSignOut?.();
    this.stopImageInsertionGuard?.();
    this.stopImageInsertionGuard = undefined;
    if (this.fragment?.id !== this.saveFragmentIdInFlight) {
      void this.releaseFragmentLockIfOwned(this.fragment, 'destroy');
    }

    this.destroy$.next();
    this.destroy$.complete();
  }


  // ---------------------------------------------------------------------------
  // Template state
  // ---------------------------------------------------------------------------

  get date(): Date | null {
    if (!this.fragment) return null;
    const year = this.fragment.year || 0;
    const month = this.fragment.month || 0;
    const day = this.fragment.day || 0;
    // no date set
    if (year === 0 && month === 0 && day === 0) {
      return null;
    }
    // JS Date: months are 0–11
    return new Date(year, month - 1, day);
  }

  get hasEdits(): boolean {
    if (!this.fragment) return false;

    // 2) check body
    const currentBody = this.form.get('body')!.value as string;
    const originalBody = this.editorServerText;
    const bodyChanged = !this.sameEditorContent(currentBody, originalBody);

    // 3) check date
    const dateChanged =
      (this.fragment.year || 0) !== this.originalYear ||
      (this.fragment.month || 0) !== this.originalMonth ||
      (this.fragment.day || 0) !== this.originalDay;

    return bodyChanged || dateChanged;
  }

  private invalidateCanonicalBodyCache(): void {
    this.canonicalSavedHtml = null;
    this.canonicalEditedHtml = null;
    this.lastCanonicalEditedSource = null;
  }

  /**
   * Serialized HTML is not a stable dirty-state representation for Quill.
   * Compare the editor's Delta operations so visually/semantically restored
   * text and formatting do not strand an edit lock due to markup differences.
   */
  private sameEditorContent(currentHtml: string | null, savedHtml: string | null): boolean {
    const current = currentHtml ?? '';
    const saved = savedHtml ?? '';
    if (current === saved) return true;
    if (!this.quill) return false;

    try {
      if (this.canonicalSavedHtml === null) {
        this.canonicalSavedHtml = JSON.stringify(this.quill.clipboard.convert({ html: saved }).ops);
      }
      if (this.lastCanonicalEditedSource !== current || this.canonicalEditedHtml === null) {
        this.canonicalEditedHtml = JSON.stringify(this.quill.clipboard.convert({ html: current }).ops);
        this.lastCanonicalEditedSource = current;
      }
      return this.canonicalEditedHtml === this.canonicalSavedHtml;
    } catch (error) {
      console.warn('TextPanelComponent: unable to compare canonical Quill contents', error);
      return false; // Conservative: never discard a potentially real edit.
    }
  }

  // ---------------------------------------------------------------------------
  // Date editing
  // ---------------------------------------------------------------------------

  async editDate(): Promise<void> {
    if (this.signOutFrozen || !this.fragment || this.isLockedByOther) return;

    const fragmentId = this.fragment.id;
    this.datePickerOpen = true;

    // The picker requires an acknowledged lock. In particular, wait for a
    // pending undo-unlock to finish and reacquire before opening the picker.
    while (!this.destroyed && this.fragment?.id === fragmentId && !this.isLockedByOther
        && (!this.isLockedByMe || this.lockOperations.has(fragmentId))) {
      this.reconcileFragmentLock();
      const pending = this.lockOperations.get(fragmentId);
      if (!pending) break; // failed/denied lock; do not open an editable picker
      await pending.promise;
    }

    if (this.signOutFrozen || this.destroyed || this.fragment?.id !== fragmentId || !this.isLockedByMe) {
      this.datePickerOpen = false;
      this.reconcileFragmentLock();
      return;
    }

    this.picker.open();
  }

  /** when the user picks a date, write it back into the Fragment */
  onDateSelected(event: MatDatepickerInputEvent<Date>): void {
    const newDate = event.value;

    if (this.signOutFrozen || !this.fragment || !newDate) {
      return;
    }

    this.inputSinceLockRefresh = true;
    this.draftRestored = false;
    this.fragment.year = newDate.getFullYear();
    this.fragment.month = newDate.getMonth() + 1;
    this.fragment.day = newDate.getDate();

    const df = new DateFormatter(
      this.fragment.year,
      this.fragment.month,
      this.fragment.day
    );

    this.formattedDate = df.formattedDate;
    this.isDateValid = df.isDateValid;

    /*
     * If the selected date returns the fragment to its original state,
     * release the lock. This mirrors your existing "edits undone" logic,
     * but that existing logic only watches bodyCtrl.valueChanges.
     */
    this.reconcileFragmentLock();
    this.persistDraft();
  }

  /** true if either the body or the date has been edited */
  onDatePickerClosed(): void {
    console.log(`TextPanelComponent.onDatePickerClosed`);

    if (!this.fragment) {
      return;
    }

    /*
     * If the user opened the picker but did not actually change anything,
     * release the lock again.
     *
     * If they did change the date, keep the lock until Save, undo, destroy,
     * or rollback/error handling.
     */
    this.datePickerOpen = false;
    this.reconcileFragmentLock('date picker closed without edits');
  }


  // ---------------------------------------------------------------------------
  // Saving
  // ---------------------------------------------------------------------------

  onSave(forSignOut = false): Promise<boolean> {
    if (this.signOutFrozen && !forSignOut) return Promise.resolve(false);
    if (this.retainedEditConflict) return Promise.resolve(false);
    // 0069 E3: the lock expired while the user was away: re-take it, then save.
    if (this.lockExpired && !this.saveInFlight) return this.relockThenSave(forSignOut);

    console.log('TextPanelComponent.onSave', {
      fragmentId: this.fragment?.id,
      version: this.fragment?.version
    });

    if (!this.fragment || this.saveInFlight || !this.hasEdits || !this.isLockedByMe
        || this.isLockedByOther || this.lockOperations.has(this.fragment.id)) return Promise.resolve(false);

    this.saveError = null;
    const currentEditorBody = this.form.get('body')!.value as string;

    // Snapshots for rollback
    const prevFragment: Fragment = { ...this.fragment };
    const prevOriginals = {
      y: this.originalYear,
      m: this.originalMonth,
      d: this.originalDay,
    };

    const currentBody = this.sameEditorContent(currentEditorBody, this.editorServerText)
      ? prevFragment.text ?? ''
      : restoreLegacyFragmentHtml(
          currentEditorBody,
          prevFragment.text,
          this.legacyImageBaseUrl
        );

    // Build "server payload": keep the PREVIOUS version here
    // (typical optimistic concurrency expects the server to bump)
    const requestPayload: Fragment = {
      ...prevFragment,
      text: currentBody,
      year: this.fragment.year,
      month: this.fragment.month,
      day: this.fragment.day,
      version: prevFragment.version, // send old version to the server
    };

    // ---- OPTIMISTIC LOCAL UPDATE ----
    // 1) bump local version for immediate UI feedback
    this.fragment = {
      ...requestPayload,
      version: (prevFragment.version ?? 0) + 1,
    };

    // keep currentFragment in sync with fragment reference
    this.currentFragment = this.fragment;

    // 2) update baselines & header so hasEdits() becomes false, date header matches
    this.originalYear = this.fragment.year || 0;
    this.originalMonth = this.fragment.month || 0;
    this.originalDay = this.fragment.day || 0;
    this.editorServerText = currentEditorBody;
    this.invalidateCanonicalBodyCache();

    const df = new DateFormatter(this.fragment.year || 0, this.fragment.month || 0, this.fragment.day || 0);
    this.formattedDate = df.formattedDate;
    this.isDateValid = df.isDateValid;

    // 3) optionally mark the form pristine now that we've "saved"
    this.form.markAsPristine();

    // ---- SERVER CALL ----
    const savedFragmentId = requestPayload.id;
    this.saveInFlight = true;
    this.saveFragmentIdInFlight = savedFragmentId;
    const pending = new Promise<boolean>(resolve => {
      this.rpcService.updateFragment$(requestPayload).pipe(take(1), throwIfEmpty(() => new Error("No save acknowledgement"))).subscribe({
        next: () => {
          this.saveInFlight = false;
          this.saveFragmentIdInFlight = null;
          this.saveError = null;
          console.log('TextPanelComponent.onSave: success (optimistic accepted)');

          // UpdateFragment clears the saved fragment's lock atomically. Only
          // mirror that locally if the user is still looking at that fragment;
          // a later selection may have acquired its own independent lock.
          this.failedUnlocks.delete(savedFragmentId);
          if (this.fragment?.id === savedFragmentId) {
            this.markFragmentUnlocked();
            this.draftRestored = false;
            this.persistDraft(); // 0070: forgets the draft unless newer edits were typed meanwhile
          } else {
            this.drafts?.remove(this.accessTokenService.userId, 'fragment', savedFragmentId);
          }
          resolve(true);
        },
        error: (err) => {
          this.saveInFlight = false;
          this.saveFragmentIdInFlight = null;
          console.log(`TextPanelComponent.onSave: error -> rolling back: ${err}`);
          this.saveError = `Unable to save fragment ${savedFragmentId}: ${err instanceof Error ? err.message : String(err)}. Your changes have not been saved; you can retry.`;
          if (this.lockHeldForFragmentId === savedFragmentId) this.lockHeldForFragmentId = null;
          // 0069 E3: the Responder refused a save based on an out-of-date version.
          const staleVersion = String((err as any)?.message ?? err).includes('Stale update');

          const stillOnSavedFragment = this.fragment?.id === savedFragmentId;

          if (stillOnSavedFragment) {
            // ---- ROLLBACK ----
            this.fragment = prevFragment;
            this.currentFragment = prevFragment;

            this.originalYear = prevOriginals.y;
            this.originalMonth = prevOriginals.m;
            this.originalDay = prevOriginals.d;

            const rollDf = new DateFormatter(prevFragment.year || 0, prevFragment.month || 0, prevFragment.day || 0);
            this.formattedDate = rollDf.formattedDate;
            this.isDateValid = rollDf.isDateValid;

            // Restore the server baseline, but preserve the unsaved Quill buffer
            // so the user can retry after the failed RPC.
            this.editorServerText = resolveLegacyFragmentHtml(prevFragment.text, this.legacyImageBaseUrl);
            this.invalidateCanonicalBodyCache();
            this.form.get('body')!.setValue(currentEditorBody, {
              emitEvent: false,
              emitModelToViewChange: true
            });
            if (staleVersion) {
              this.retainedEditConflict = true;
              this.saveError = null; // the conflict alert explains what to do
            }
          }

          /*
           * Release the lock belonging to the request that failed, even if the
           * user has since navigated to a different Fragment. Using the explicit
           * fragment id avoids accidentally unlocking or rewriting the new
           * selection.
           */
          void this.fragmentLockService.unlockFragmentAfterFailedEdit(savedFragmentId).then(() => {
            // Failed-edit unlock preserves the server lock contract. A retry
            // reacquires the lock through the existing dirty-state machinery.
            if (!this.destroyed && this.fragment?.id === savedFragmentId && this.hasEdits) {
              this.reconcileFragmentLock();
            }
          }).then(() => resolve(false), () => resolve(false));

          if (err?.status === HttpStatusCode.Unauthorized &&
              !this.accessTokenService.deferSignOutAuthenticationFailure?.()) {
            // clear auth
            this.accessTokenService.clearToken();
            this.refreshTokenService.clearToken();

            // go to signin; keep current URL so you can return after signing in
            this.router.navigateByUrl(`/signin?returnUrl=${encodeURIComponent(this.router.url)}`);
          }
        },
      });
    });
    this.pendingSaves.add(pending);
    void pending.then(() => this.pendingSaves.delete(pending), () => this.pendingSaves.delete(pending));
    return pending;
  }


  // ---------------------------------------------------------------------------
  // Editor integration
  // ---------------------------------------------------------------------------

  onEditorCreated(quill: Quill) {
    console.log(`TextPanelComponent.onEditorCreated`);
    this.quill = quill;
    this.invalidateCanonicalBodyCache();
    this.stopImageInsertionGuard?.();
    this.stopImageInsertionGuard = blockInlineImageInsertion(quill.root, quill);
    this.updateEditorReadOnlyState(); // apply initial state
  }

  private updateEditorReadOnlyState(): void {
    const bodyCtrl = this.form.get('body')!;
    const readOnly = this.signOutFrozen || this.isLockedByOther;

    if (readOnly) {
      bodyCtrl.disable({ emitEvent: false });
    } else {
      bodyCtrl.enable({ emitEvent: false });
    }

    // Quill UI read-only (prevents typing/cursor edits)
    this.quill?.enable(!readOnly);
  }


  // ---------------------------------------------------------------------------
  // Lock display state
  // ---------------------------------------------------------------------------

  /** Current signed-in user id (null if not signed in / not yet known). */
  get myUserId(): number | null {
    return this.accessTokenService.userId;
  }

  /** Current signed-in display name (known-as preferred, else username). */
  get myDisplayName(): string | null {
    return this.accessTokenService.knownAs ?? this.accessTokenService.username;
  }

  /** Current signed-in display name (known-as preferred, else username). */
  get mySessionId(): string | null {
    return this.accessTokenService.sessionId;
  }

  /** Lock owner userId from the selected fragment (supports nested lock or legacy flattened fields). */
  get lockUserId(): number | null {
    return this.fragment?.lock?.lockUserId ?? null;
  }

  get isLockedByMe(): boolean {
    const lock = this.fragment?.lock;

    // console.log(`TextPanelComponent.isLockedByMe: lock: userId: ${lock!.lockUserId}, sessionId: ${lock!.lockSessionId}`);
    // console.log(`TextPanelComponent.isLockedByMe: this: userId: ${this.myUserId}, sessionId: ${this.mySessionId}`);

    return !!lock
      && lock.lockUserId != null
      && this.myUserId != null
      && lock.lockUserId === this.myUserId
      && lock.lockSessionId != null
      && this.mySessionId != null
      && lock.lockSessionId === this.mySessionId;
  }

  get isLockedByOther(): boolean {
    const lock = this.fragment?.lock;
    return this.isLockActive(lock) && !this.isLockedByMe;
  }

  /**
   * Display name for the lock owner.
   *
   * Note: AccessTokenService only knows *me*. If the lock is held by someone
   * else, we can only show their name if the server includes it in the fragment payload.
   */
  get lockOwnerDisplay(): string {
    const lock = this.fragment?.lock;
    if (!lock) return '';
    if (!this.isLockActive(lock)) return '';

    // same user, different session -> very common in your setup
    if (lock.lockUserId === this.myUserId && lock.lockSessionId !== this.mySessionId) {
      return 'another window';
    }

    return (
      lock.lockKnownAs?.trim() ||
      lock.lockUserName?.trim() ||
      (lock.lockUserId != null ? `${lock.lockUserId}` : 'someone')
    );
  }

  get lockButtonText(): string {
    if (!this.isLockActive(this.fragment?.lock)) return 'Unlocked';
    if (this.isLockedByMe) return 'Locked';
    return `Locked by ${this.lockOwnerDisplay}`;
  }

  isLocked(): void {
    console.log('TextPanelComponent.isLocked', {
      fragmentId: this.fragment?.id,
      version: this.fragment?.version,
      lockedByMe: this.isLockedByMe,
      lockedByOther: this.isLockedByOther
    });
  }

  onLockInfo(): void {
    const lock = this.fragment?.lock;

    console.log('TextPanelComponent.onLockInfo', {
      fragmentId: this.fragment?.id,
      lockUserId: lock?.lockUserId ?? null,
      lockUserName: lock?.lockUserName ?? null,
      lockKnownAs: lock?.lockKnownAs ?? null,
      hasLockSessionId: !!lock?.lockSessionId,
      lockTimeStamp: lock?.lockTimeStamp ?? null
    });
  }


  // ---------------------------------------------------------------------------
  // Lock state changes
  // ---------------------------------------------------------------------------

  /**
   * 0069 E3: this editor held the lock, the Responder expired it while the user
   * was away, and the user still has unsaved edits. The text is kept; the next
   * input or Save re-takes the lock.
   */
  get lockExpired(): boolean {
    const id = this.fragment?.id;
    return id != null && this.lockHeldForFragmentId === id && this.hasEdits && !this.isLockedByMe
      && !this.isLockedByOther && !this.lockOperations.has(id) && !this.saveInFlight;
  }

  private async relockThenSave(forSignOut: boolean): Promise<boolean> {
    const id = this.fragment?.id;
    if (id == null) return false;
    this.failedLockForFragmentId = null;
    await this.lockCurrentFragmentForBodyEdit(id);
    if (this.destroyed || this.fragment?.id !== id || !this.isLockedByMe || this.retainedEditConflict) return false;
    return this.onSave(forSignOut);
  }

  private startLockRefresh(): void {
    if (this.lockRefreshTimer !== null || this.destroyed) return;
    this.lockRefreshTimer = setInterval(() => this.refreshLockIfActive(), TextPanelComponent.LOCK_REFRESH_INTERVAL_MS);
  }

  private stopLockRefresh(): void {
    if (this.lockRefreshTimer !== null) {
      clearInterval(this.lockRefreshTimer);
      this.lockRefreshTimer = null;
    }
  }

  /** 0069 E1: refresh only if the user typed since the previous refresh. */
  private refreshLockIfActive(): void {
    const id = this.fragment?.id;
    if (id == null || this.destroyed || !this.isLockedByMe) {
      this.stopLockRefresh();
      return;
    }
    if (!this.inputSinceLockRefresh || this.signOutFrozen || this.lockReconciliationSuspended
        || this.saveInFlight || !this.hasEdits || this.lockOperations.has(id)) return;
    this.inputSinceLockRefresh = false;
    void this.lockCurrentFragmentForBodyEdit(id);
  }

  /** 0069 E5: copy the unsaved draft to the clipboard (HTML and plain text where supported). */
  async copyDraft(): Promise<void> {
    const html = (this.form.get('body')!.value as string) ?? '';
    const container = document.createElement('div');
    container.innerHTML = html;
    const text = this.quill?.getText() ?? container.textContent ?? '';
    try {
      const clipboard = navigator.clipboard as Clipboard | undefined;
      if (!clipboard) throw new Error('Clipboard not available');
      if (typeof ClipboardItem !== 'undefined' && typeof clipboard.write === 'function') {
        await clipboard.write([new ClipboardItem({
          'text/html': new Blob([html], { type: 'text/html' }),
          'text/plain': new Blob([text], { type: 'text/plain' })
        })]);
      } else {
        await clipboard.writeText(text);
      }
      this.conflictActionMessage = 'Your text has been copied.';
    } catch (error) {
      console.warn('TextPanelComponent.copyDraft: clipboard write failed', error);
      this.conflictActionMessage = 'Could not copy automatically. Select the text in the editor and copy it before pressing Refresh.';
    }
  }

  /**
   * 0069 E5 / 0085 E4: discard the draft and load the latest saved version (no confirmation,
   * owner decisions 2026-12-16 and 2026-12-22). Used both after a conflict and to undo ordinary edits.
   */
  refreshFromServer(): void {
    const latest = this.latestServerFragment;
    if (!latest || this.saveInFlight || this.signOutFrozen || this.fragment?.id !== latest.id) return;

    this.legacyImageBaseUrl = this.latestLegacyImageBaseUrl;
    this.fragment = { ...latest };
    this.currentFragment = this.fragment;
    this.originalYear = latest.year || 0;
    this.originalMonth = latest.month || 0;
    this.originalDay = latest.day || 0;
    this.editorServerText = resolveLegacyFragmentHtml(latest.text, this.legacyImageBaseUrl);
    this.invalidateCanonicalBodyCache();
    this.form.get('body')!.setValue(this.editorServerText, { emitEvent: false, emitModelToViewChange: true });
    this.form.markAsPristine();

    const df = new DateFormatter(latest.year || 0, latest.month || 0, latest.day || 0);
    this.formattedDate = df.formattedDate;
    this.isDateValid = df.isDateValid;

    this.retainedEditConflict = false;
    this.saveError = null;
    this.conflictActionMessage = null;
    this.draftRestored = false;
    this.drafts?.remove(this.accessTokenService.userId, 'fragment', latest.id); // 0070: discarded
    this.failedLockForFragmentId = null;
    if (!this.isLockedByMe) {
      this.lockHeldForFragmentId = null;
      this.stopLockRefresh();
    }
    this.updateEditorReadOnlyState();
    // No edits remain: releases this editor's lock if it still holds one.
    this.reconcileFragmentLock('refreshed');
  }

  /** 0085 E4: Refresh is shown with Save (to undo the edits) and during a conflict. */
  get showRefresh(): boolean {
    return this.retainedEditConflict || (!this.isLockedByOther && this.hasEdits);
  }

  /** 0069: Save is shown only when there is something to save and it may be saved. */
  get showSave(): boolean {
    return !this.retainedEditConflict && !this.isLockedByOther && (this.hasEdits || this.saveInFlight);
  }

  get isLockTransitioning(): boolean {
    return this.fragment != null && this.lockOperations.has(this.fragment.id);
  }

  /** An operation is never overtaken by another lock/unlock for the same id. */
  private reconcileFragmentLock(unlockReason = 'edits undone', allowAcquire = true): void {
    if (this.lockReconciliationSuspended || this.destroyed || !this.fragment || this.saveFragmentIdInFlight === this.fragment.id) return;

    const fragmentId = this.fragment.id;
    if (this.lockOperations.has(fragmentId)) return;

    if (this.hasEdits || this.datePickerOpen) {
      if (allowAcquire && !this.retainedEditConflict && !this.isLockedByMe && !this.isLockedByOther
          && this.failedLockForFragmentId !== fragmentId) {
        void this.lockCurrentFragmentForBodyEdit(fragmentId);
      }
    } else if (this.isLockedByMe) {
      void this.unlockCurrentFragment(unlockReason);
    }
  }

  private async lockCurrentFragmentForBodyEdit(fragmentId: number): Promise<void> {
    const existing = this.lockOperations.get(fragmentId);
    if (existing) {
      await existing.promise;
      return;
    }

    const promise = this.fragmentLockService.lockFragmentForEdit(fragmentId);
    const operation = { kind: 'lock' as const, promise: Promise.resolve() as Promise<void> };
    const finished = (async () => {
      const locked = await promise;
      if (!locked) {
        if (this.fragment?.id === fragmentId) this.failedLockForFragmentId = fragmentId;
      } else if (!this.destroyed && this.fragment?.id === fragmentId) {
        this.markFragmentLockedByMe();
      }

      this.lockOperations.delete(fragmentId);

      if (locked && (this.destroyed || this.fragment?.id !== fragmentId)) {
        // The request succeeded after navigation/destruction; release this id,
        // not the user's current selection.
        await this.releaseFragmentLock(
          fragmentId,
          this.destroyed
            ? 'body edit lock completed after editor destroy'
            : 'body edit lock completed after fragment switch'
        );
      } else {
        // If the user undid the edit before the lock ACK, this releases it.
        this.reconcileFragmentLock();
      }
    })();
    operation.promise = finished;
    this.lockOperations.set(fragmentId, operation);
    await finished;
  }

  private async unlockCurrentFragment(reason: string): Promise<void> {
    const fragment = this.fragment;
    if (!fragment || !this.isLockedByMe) return;
    await this.releaseFragmentLock(fragment.id, reason);
  }

  private async releaseFragmentLockIfOwned(fragment: Fragment | null, reason: string): Promise<void> {
    if (!fragment || !this.isLockedByMeFragment(fragment)) return;
    await this.releaseFragmentLock(fragment.id, reason);
  }

  private async releaseFragmentLock(fragmentId: number, reason: string): Promise<void> {
    const existing = this.lockOperations.get(fragmentId);
    if (existing) {
      await existing.promise;
      return;
    }

    const operation = { kind: 'unlock' as const, promise: Promise.resolve() as Promise<void> };
    const finished = (async () => {
      const unlocked = await this.fragmentLockService.unlockFragment(fragmentId, reason);
      if (unlocked) this.failedUnlocks.delete(fragmentId);
      else this.failedUnlocks.add(fragmentId);
      if (unlocked && this.fragment?.id === fragmentId) {
        this.markFragmentUnlocked();
      }
      this.lockOperations.delete(fragmentId);
      // If the user re-edited while unlock was pending, acquire a fresh lock
      // only AFTER the old unlock has completed on the responder.
      if (unlocked) this.reconcileFragmentLock();
    })();
    operation.promise = finished;
    this.lockOperations.set(fragmentId, operation);
    await finished;
  }

  /** Suspend only automatic lock reconciliation; the sign-out adapter must
   * also freeze user input and settle saves before invoking cleanup. */
  suspendLockReconciliation(): void {
    this.lockReconciliationSuspended = true;
  }

  resumeLockReconciliation(): void {
    this.lockReconciliationSuspended = false;
    this.reconcileFragmentLock();
  }

  /** Called with reconciliation suspended, after saves have settled. */
  async releaseLocksForSignOut(): Promise<void> {
    if (!this.lockReconciliationSuspended || this.saveInFlight) {
      throw new Error('Cannot release locks while editing operations are active');
    }
    while (this.lockOperations.size) {
      await Promise.all([...this.lockOperations.values()].map(op => op.promise));
    }
    const ids = new Set(this.failedUnlocks);
    if (this.fragment && this.isLockedByMe) ids.add(this.fragment.id);
    for (const id of ids) {
      await this.releaseFragmentLock(id, 'sign out');
      if (this.failedUnlocks.has(id)) {
        throw new Error(`Could not release fragment ${id} before sign out`);
      }
    }
  }

  async unlockFragment(fragmentId: number, reason = 'unlock'): Promise<boolean> {
    try {
      console.log(`FragmentLockService: unlocking fragment ${fragmentId}: ${reason}`);

      await firstValueFrom(
        this.rpcService.unlockFragment$(fragmentId).pipe(take(1))
      );

      console.log(`FragmentLockService: unlocked fragment ${fragmentId}: ${reason}`);
      return true;

    } catch (err: unknown) {
      /*
       * If the fragment has just been deleted, there is no lock left to release.
       * Treat this as a successful no-op rather than warning.
       */
      if (
        err instanceof RpcError &&
        err.status === HttpStatusCode.InternalServerError &&
        String(err.message ?? '').includes('Fragment not found')
      ) {
        console.info(
          `FragmentLockService: fragment ${fragmentId} no longer exists; unlock ignored: ${reason}`
        );
        return true;
      }

      console.warn(
        `FragmentLockService: failed to unlock fragment ${fragmentId}: ${reason}`,
        err
      );

      return false;
    }
  }

  /**
   * Returns a real Date if year/month/day are set (>0),
   * otherwise null if they’re still at the 0/0/0 default.
   */
  private markFragmentLockedByMe(): void {
    if (!this.fragment) return;

    const myUserId = this.myUserId;
    const mySessionId = this.mySessionId;

    if (myUserId == null || mySessionId == null) {
      console.warn('TextPanelComponent.markFragmentLockedByMe: missing user/session');
      return;
    }

    const prevLock = this.fragment.lock ?? {};

    this.fragment = {
      ...this.fragment,
      lock: {
        ...prevLock,
        lockUserId: myUserId,
        lockSessionId: mySessionId,
        lockUserName: this.accessTokenService.username ?? null,
        lockKnownAs: this.accessTokenService.knownAs ?? null,
        lockTimeStamp: Date.now(),
      }
    };

    this.currentFragment = this.fragment;
    this.lockHeldForFragmentId = this.fragment.id;
    this.inputSinceLockRefresh = false; // acquiring (or refreshing) the lock is itself a refresh
    this.startLockRefresh();
    this.updateEditorReadOnlyState();
  }

  private markFragmentUnlocked(): void {
    this.lockHeldForFragmentId = null;
    this.stopLockRefresh();
    if (!this.fragment) return;

    this.fragment = {
      ...this.fragment,
      lock: null
    } as any;

    this.currentFragment = this.fragment;
    this.updateEditorReadOnlyState();
  }

  private isLockedByMeFragment(f: Fragment): boolean {
    const lock = f.lock;

    return this.isLockActive(lock)
      && this.myUserId != null
      && this.mySessionId != null
      && lock!.lockUserId === this.myUserId
      && lock!.lockSessionId === this.mySessionId;
  }

  private isLockActive(lock: EditLockInfo | null | undefined): boolean {
    return !!lock
      && lock.lockUserId != null
      && lock.lockSessionId != null
      && lock.lockSessionId.trim() !== '';
  }
}
