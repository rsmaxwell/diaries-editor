// fragment.component.ts
import { Component, OnInit, ViewChild, OnDestroy, ElementRef, AfterViewInit, ApplicationRef, EnvironmentInjector, createComponent, ComponentRef, EventEmitter, Injector, Optional } from '@angular/core';
import { CommonModule } from '@angular/common';
import { PageheaderComponent } from '../headers/pageheader/pageheader.component';
import { PagefooterComponent } from '../headers/pagefooter/pagefooter.component';
import { GoldenLayout, RowOrColumnItemConfig, Side, LayoutConfig, StackItemConfig } from 'golden-layout';
import { ImageViewerComponent } from './image-viewer/image-viewer.component';
import { TextPanelComponent } from './text-panel/text-panel.component';
import { ModelContext } from '../model/model-context';
import { BehaviorSubject, catchError, combineLatest, distinctUntilChanged, filter, firstValueFrom, forkJoin, map, Observable, of, Subject, switchMap, take, takeUntil, timeout } from 'rxjs';
import { AdjacentFragment } from '../model/adjacent-fragment';
import { ActivatedRoute, Router } from '@angular/router';
import { DayviewComponent } from '../dayview/dayview.component';
import { Page } from '../model/page';
import { FileSelection, FilesListDialogComponent } from '../files-list-dialog/files-list-dialog.component';
import { Dialog, DialogModule, DialogRef } from '@angular/cdk/dialog';
import { Rectangle } from '../utilities/rectangle';
import { Marquee } from '../model/marquee';
import { RpcService } from '../mqtt/rpc.service';
import { AlertService } from '../alerts/alert.service';
import { FragmentLockService } from './fragment-lock.service';
import { AddImageFragmentRequest, Fragment, hasAuthoritativePage, ImageFragment, isImageFragment, isMarqueeFragment, requireSafeImageLinkUrl } from '../model/fragment';
import { canAddImageFragment, nextFragmentSequence } from './image-fragment-authoring';
import { FragmentActionsService, FragmentCommand } from './fragment-actions.service';
import { ClearImageConfirmationComponent } from './clear-image-confirmation.component';
import { ImageFragmentActionStateService } from './image-fragment-action-state.service';
import { imageFragmentAuthoringErrorMessage } from './image-fragment-authoring-errors';
import { alertText } from '../utilities/rpc-reason';


@Component({
  selector: 'app-fragment',
  standalone: true,
  imports: [
    CommonModule,
    PageheaderComponent,
    PagefooterComponent,
    DialogModule
  ],
  templateUrl: './fragment.component.html',
  styleUrls: ['./fragment.component.scss'],
  providers: [ImageFragmentActionStateService, FragmentActionsService]
})
export class FragmentComponent implements OnInit, AfterViewInit, OnDestroy {

  @ViewChild('layoutContainer', { static: true }) layoutContainer!: ElementRef<HTMLDivElement>;

  private destroy$ = new Subject<void>();
  private layout: GoldenLayout | undefined;
  private resizeObserver?: ResizeObserver;
  private editorBreakpoint?: MediaQueryList;
  /** 0085-FEAT: short screens (e.g. a phone in landscape) — the narrow pager without its tab bar. */
  private compactBreakpoint?: MediaQueryList;
  layoutMode?: 'wide' | 'narrow' | 'compact';
  readonly panelTitles = ['Source', 'Entry', 'Day'];
  /**
   * 0085-FEAT Step 3: one Angular instance per panel type for the life of the page.
   * Golden Layout containers only host the panel's element, so changing the arrangement
   * moves the panels instead of destroying them (keeps the unsaved text, the lock, its
   * refresh timer and the conflict state).
   */
  private readonly panels = new Map<string, ComponentRef<unknown>>();
  private rearranging = false;

  /** 0085-FEAT E1: narrow pager — the panel shown, kept across rearrangements. */
  narrowPanelIndex = 0;
  private swipeStart: { x: number; y: number; time: number } | null = null;
  static readonly SWIPE_MIN_PX = 48;
  /** A swipe is a quick flick; a slower drag is left to whatever is under the finger. */
  static readonly SWIPE_MAX_MS = 700;
  /** Controls never start a panel swipe. */
  static readonly SWIPE_EXCLUDED = 'input, textarea, select, button, a, [role="slider"], .marquee-target, .selected-outline';
  /** Text: a finger may swipe across it, but a mouse drag there selects text. */
  static readonly SWIPE_TEXT = '.ql-editor, [contenteditable="true"]';

  /**
   * 0085-FEAT: in the pager (narrow or compact) a sideways swipe anywhere on the Source page,
   * Transcription or Day reader panel — or on the tab bar — changes panel. On the source image
   * only while it is at "Fit page" (the viewer then does not pan); zoomed in, a drag pans.
   */
  private swipeMayStartAt(target: Element | null, pointerType: string): boolean {
    if (this.layoutMode === 'wide' || !target?.closest) return false;
    if (target.closest('.lm_header')) return true;
    if (target.closest(FragmentComponent.SWIPE_EXCLUDED)) return false;
    if (target.closest(FragmentComponent.SWIPE_TEXT)) return pointerType !== 'mouse';
    if (target.closest('svg')) {
      return target.closest('app-image-viewer')?.getAttribute('data-at-fit') === 'true';
    }
    return true;
  }

  /** Pointers currently down: a second finger (pinch) is never a swipe. */
  private readonly swipePointers = new Set<number>();
  private readonly onSwipeDown = (event: PointerEvent): void => {
    // The first finger of a new touch: forget pointers whose "up" happened outside the layout.
    if (event.isPrimary) this.swipePointers.clear();
    this.swipePointers.add(event.pointerId);
    const target = event.target as Element | null;
    this.swipeStart = this.swipePointers.size === 1 && this.swipeMayStartAt(target, event.pointerType)
      ? { x: event.clientX, y: event.clientY, time: event.timeStamp }
      : null;
  };
  private readonly onSwipeUp = (event: PointerEvent): void => {
    this.swipePointers.delete(event.pointerId);
    const start = this.swipeStart;
    this.swipeStart = null;
    if (!start || this.layoutMode === 'wide') return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) < FragmentComponent.SWIPE_MIN_PX || Math.abs(dx) < Math.abs(dy) * 1.5) return;
    if (event.timeStamp - start.time > FragmentComponent.SWIPE_MAX_MS) return;
    const selection = typeof window.getSelection === 'function' ? window.getSelection() : null;
    if (selection && !selection.isCollapsed && event.pointerType === 'mouse') return;
    this.stepNarrowPanel(dx < 0 ? 1 : -1);
  };

  private readonly onSwipeCancel = (event: PointerEvent): void => {
    this.swipePointers.delete(event.pointerId);
    this.swipeStart = null;
  };
  private readonly onEditorBreakpointChange = (): void => this.loadResponsiveLayout();

  pages: Page[] = [];
  /** 0085-FEAT: the current page (route) and its neighbouring fragments in date order. */
  private currentPageId: number | null = null;
  previousFragment: AdjacentFragment | null = null;
  nextFragment: AdjacentFragment | null = null;

  get hasPreviousPage(): boolean {
    return this.pages.findIndex(p => p.id === this.currentPageId) >= 1;
  }

  get hasNextPage(): boolean {
    const i = this.pages.findIndex(p => p.id === this.currentPageId);
    return i >= 0 && i < this.pages.length - 1;
  }

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private appRef: ApplicationRef,
    private environmentInjector: EnvironmentInjector,
    private modelContext: ModelContext,
    private dialog: Dialog,
    private rpcService: RpcService,
    private alertService: AlertService,
    private fragmentLockService: FragmentLockService,
    private imageFragmentActionState: ImageFragmentActionStateService,
    @Optional() private fragmentActions?: FragmentActionsService,
    @Optional() private injector?: Injector
  ) { }

  // ---------------------------------------------------------------------------
  // Angular lifecycle
  // ---------------------------------------------------------------------------

  ngOnInit(): void {
    // 0085-FEAT E5: actions raised from the panels.
    this.fragmentActions?.command$
      .pipe(takeUntil(this.destroy$))
      .subscribe(command => void this.runCommand(command));

    // Resolve ids from this route or any parent using the helper
    const diaryId$ = this.idFromRoute$('diaryId');
    const pageId$ = this.idFromRoute$('pageId');
    const rawFragId$ = this.idFromRoute$('fragmentId');

    // Push into ModelContext (allow null to clear; ModelContext guards handle NaN)
    diaryId$.pipe(takeUntil(this.destroy$)).subscribe(id => this.modelContext.setDiaryId(id));
    pageId$.pipe(takeUntil(this.destroy$)).subscribe(id => {
      this.currentPageId = id;
      this.modelContext.setPageId(id);
    });

    // 0085-FEAT: the previous/next fragment in date order, for the ‹ and › buttons. Asked again
    // when the fragment, its date or its position changes.
    this.modelContext.selectedFragment$.pipe(
      map(f => f ? { id: f.id, key: `${f.id}|${f.year}|${f.month}|${f.day}|${f.sequence}` } : null),
      distinctUntilChanged((a, b) => a?.key === b?.key),
      switchMap(f => f
        ? forkJoin([this.adjacentFragment$(f.id, 'previous'), this.adjacentFragment$(f.id, 'next')])
        : of([null, null] as [AdjacentFragment | null, AdjacentFragment | null])),
      takeUntil(this.destroy$)
    ).subscribe(([previous, next]) => {
      this.previousFragment = previous;
      this.nextFragment = next;
    });

    // Normalize fragment id (null when absent or 0)
    const fragmentIdOrNull$ = rawFragId$.pipe(
      map(id => (id != null && id > 0) ? id : null),
      distinctUntilChanged()
    );

    // Push to ModelContext; clear marquee if fragment clears
    fragmentIdOrNull$
      .pipe(takeUntil(this.destroy$))
      .subscribe(fid => {
        this.modelContext.setFragmentId(fid);
        if (fid === null) {
          this.modelContext.setMarqueeId(null);
        }
      });

    // A Fragment's retained pageId is authoritative. Correct a stale/mistyped
    // route only after the retained Fragment for that same route ID has arrived.
    combineLatest([
      this.modelContext.selectedFragment$,
      pageId$,
      fragmentIdOrNull$
    ]).pipe(
      filter(([fragment, routePageId, routeFragmentId]) =>
        hasAuthoritativePage(fragment) &&
        fragment.id === routeFragmentId &&
        fragment.pageId !== routePageId
      ),
      switchMap(([fragment]) =>
        this.modelContext.getLivePage$(fragment!.pageId as number).pipe(
          take(1),
          map(page => ({ fragment: fragment!, page }))
        )
      ),
      takeUntil(this.destroy$)
    ).subscribe(({ fragment, page }) => {
      this.router.navigate(
        ['/diary', page.diaryId, fragment.pageId, fragment.id],
        { replaceUrl: true }
      );
    });

    // Pages list - ordered by sequence number (unchanged)
    this.modelContext.pages$
      .pipe(
        map(pages => pages ?? []),
        map(pages => pages.slice().sort((a, b) => a.sequence - b.sequence)),
        distinctUntilChanged((a, b) => a.length === b.length && a.every((x, i) => x.id === b[i].id)),
        takeUntil(this.destroy$)
      )
      .subscribe(pages => {
        this.pages = pages;
      });
  }

  ngAfterViewInit(): void {
    this.layout = new GoldenLayout(this.layoutContainer.nativeElement);

    // Register Angular components once; crossing the responsive breakpoint only
    // reloads their Golden Layout arrangement.
    this.layout.registerComponentFactoryFunction('ImageViewer', (container) => {
      this.bindComponent<ImageViewerComponent>(container, ImageViewerComponent);
    });

    this.layout.registerComponentFactoryFunction('TextPanel', (container) => {
      this.bindComponent<TextPanelComponent>(container, TextPanelComponent);
    });

    this.layout.registerComponentFactoryFunction('Dayview', (container) => {
      this.bindComponent<DayviewComponent>(container, DayviewComponent);
    });

    this.editorBreakpoint = window.matchMedia('(max-width: 56rem)');
    this.editorBreakpoint.addEventListener('change', this.onEditorBreakpointChange);
    this.compactBreakpoint = window.matchMedia('(max-height: 30rem)');
    this.compactBreakpoint.addEventListener('change', this.onEditorBreakpointChange);
    this.loadResponsiveLayout();

    this.resizeObserver = new ResizeObserver(entries => {
      for (const entry of entries) {
        const { width, height } = entry.contentRect;
        this.layout?.setSize(width, height);
      }
    });
    this.resizeObserver.observe(this.layoutContainer.nativeElement);

    // 0085-FEAT D3/E1: in the narrow pager, a horizontal swipe on the tab bar changes panel.
    const host = this.layoutContainer.nativeElement;
    host.addEventListener('pointerdown', this.onSwipeDown);
    host.addEventListener('pointerup', this.onSwipeUp);
    host.addEventListener('pointercancel', this.onSwipeCancel);
  }

  private narrowStack(): any {
    const root = this.layout?.rootItem as any;
    return this.layoutMode !== 'wide' && root?.isStack ? root : null;
  }

  private stepNarrowPanel(step: number): void {
    const stack = this.narrowStack();
    if (!stack) return;
    const items: any[] = stack.contentItems ?? [];
    const next = items.indexOf(stack.getActiveComponentItem()) + step;
    if (next < 0 || next >= items.length) return;
    stack.setActiveComponentItem(items[next], false, true);
    this.narrowPanelIndex = next;
  }

  private createLayoutConfig(narrow: boolean, compact = false): LayoutConfig {
    if (narrow) {
      // 0085-FEAT E1/E2: below 56rem one panel at a time, chosen by the tab bar.
      return {
        root: <StackItemConfig>{
          type: 'stack',
          activeItemIndex: this.narrowPanelIndex,
          content: [
            { type: 'component', componentType: 'ImageViewer', title: 'Source' },
            { type: 'component', componentType: 'TextPanel', title: 'Entry' },
            { type: 'component', componentType: 'Dayview', title: 'Day' }
          ]
        },
        settings: {
          // 0085-FEAT: on short screens no tab bar — swipe on the panel; dots show where you are.
          hasHeaders: !compact,
          reorderEnabled: false,
          showPopoutIcon: false,
          showMaximiseIcon: false,
          showCloseIcon: false
        },
        dimensions: { headerHeight: compact ? 0 : 44 },
        header: { show: compact ? false : Side.top, close: false }
      };
    }
    return {
      root: <RowOrColumnItemConfig>{
        type: narrow ? 'column' : 'row',
        content: [
          {
            type: 'component',
            componentType: 'ImageViewer',
            title: 'Source',
            width: 50,
            height: narrow ? 45 : undefined
          },
          {
            type: 'stack',
            width: 50,
            height: narrow ? 55 : undefined,
            content: [
              {
                type: 'component',
                componentType: 'TextPanel',
                title: 'Entry'
              }
              ,
              {
                type: 'component',
                componentType: 'Dayview',
                title: 'Day'
              }
            ]
          }
        ]
      },
      settings: {
        hasHeaders: true,
        showPopoutIcon: false,
        showMaximiseIcon: false,
        showCloseIcon: false
      },
      header: {
        show: Side.top,
        close: false
      }
    };
  }

  private loadResponsiveLayout(): void {
    if (!this.layout || !this.editorBreakpoint) return;

    const nextMode = !this.editorBreakpoint.matches ? 'wide'
      : this.compactBreakpoint?.matches ? 'compact' : 'narrow';
    if (this.layoutMode === nextMode) return;

    const stack = this.narrowStack();
    if (stack) {
      const index = (stack.contentItems ?? []).indexOf(stack.getActiveComponentItem());
      if (index >= 0) this.narrowPanelIndex = index;
    }
    this.layoutMode = nextMode;
    // Set directly (not by template binding) so the touch rules apply as the layout is rebuilt,
    // before the next change detection.
    const container = this.layoutContainer.nativeElement.classList;
    container.toggle('in-pager', nextMode !== 'wide');
    container.toggle('is-compact', nextMode === 'compact');
    this.rearranging = true;
    try {
      this.layout.loadLayout(this.createLayoutConfig(nextMode !== 'wide', nextMode === 'compact'));
    } finally {
      this.rearranging = false;
    }
  }

  ngOnDestroy(): void {
    console.log(`FragmentComponent.ngOnDestroy`);

    this.destroy$.next();
    this.destroy$.complete();

    this.resizeObserver?.disconnect();
    const host = this.layoutContainer?.nativeElement;
    host?.removeEventListener('pointerdown', this.onSwipeDown);
    host?.removeEventListener('pointerup', this.onSwipeUp);
    host?.removeEventListener('pointercancel', this.onSwipeCancel);
    this.editorBreakpoint?.removeEventListener('change', this.onEditorBreakpointChange);
    this.compactBreakpoint?.removeEventListener('change', this.onEditorBreakpointChange);

    if (this.layout) {
      this.layout.destroy();
      console.log('FragmentComponent: destroyed GoldenLayout');
    }
    for (const key of [...this.panels.keys()]) {
      this.destroyPanel(key);
    }
  }

  // ---------------------------------------------------------------------------
  // Panel actions (0085-FEAT E5)
  // ---------------------------------------------------------------------------

  private async runCommand(command: FragmentCommand): Promise<void> {
    switch (command.kind) {
      case 'add': return this.onAddButtonClick();
      case 'delete': return this.onDeleteButtonClick();
      case 'addImageFragment': return this.onAddImageFragmentClick();
      case 'createMarquee': return this.onCreateMarqueeClick();
      case 'editMarquee': return this.onEditMarqueeClick();
      case 'deleteMarquee': return this.onDeleteMarqueeClick();
      case 'selectImage': return this.onSelectImageForFragmentClick();
      case 'clearImage': return this.onClearImageForFragmentClick();
      case 'setImageLink': return this.onSetImageLinkClick(command.url);
      case 'clearImageLink': return this.onClearImageLinkClick();
      case 'showOnSourcePage': return this.onShowOnSourcePageClick();
    }
  }

  // ---------------------------------------------------------------------------
  // Header actions
  // ---------------------------------------------------------------------------

  onAddButtonClick() {
    console.log(`FragmentComponent.onAddButtonClick`);
    this.modelContext.fireAddButtonClick();
  }

  onDeleteButtonClick(): void {
    console.log(`FragmentComponent.onDeleteButtonClick`);
    this.modelContext.fireDeleteButtonClick();
  }

  async onAddImageFragmentClick(): Promise<void> {
    console.log('FragmentComponent.onAddImageFragmentClick');

    if (!this.imageFragmentActionState.tryBeginAddImageFragment()) {
      return;
    }

    try {
      const [sourceFragment, sourcePage, sourceDiary] = await firstValueFrom(
        combineLatest([
          this.modelContext.selectedFragment$,
          this.modelContext.selectedPage$,
          this.modelContext.selectedDiary$
        ]).pipe(take(1))
      );

      if (!canAddImageFragment(sourceDiary, sourcePage, sourceFragment)) {
        this.alertService.warning('Select a fragment with a valid diary, page and day before adding an Image Fragment.');
        return;
      }

      const sourceFragmentId = sourceFragment!.id;
      const sourcePageId = sourcePage!.id;
      const sourceDiaryId = sourceDiary!.id;
      const sourceYear = sourceFragment!.year;
      const sourceMonth = sourceFragment!.month;
      const sourceDay = sourceFragment!.day;
      const path$ = new BehaviorSubject<string>(`/${sourceDiary!.name}/images`);

      const ref: DialogRef<FileSelection, FilesListDialogComponent> =
        this.dialog.open(FilesListDialogComponent, {
          width: '80vw',
          height: '70vh',
          minWidth: 'min(560px, 96vw)',
          minHeight: 'min(380px, 92vh)',
          maxWidth: '96vw',
          maxHeight: '92vh',
          panelClass: 'files-dialog-panel',
          ariaLabel: 'Choose a catalogued Image for the new Image Fragment',
          autoFocus: 'first-tabbable',
          restoreFocus: true,
          data: {
            path$,
            select: true,
            selectionMode: 'catalogue-image'
          }
        });

      let selection: FileSelection | undefined;
      try {
        selection = await firstValueFrom(ref.closed.pipe(take(1)));
      } finally {
        path$.complete();
      }

      if (!selection) {
        return;
      }

      if (!Number.isInteger(selection.imageId) || (selection.imageId as number) <= 0) {
        this.alertService.error('The selected file is not a catalogued Image.');
        return;
      }

      // The chooser can remain open while navigation or retained state changes.
      // Re-read the live context and abort rather than creating against a new day/page.
      const [fragment, page, diary, fragments] = await firstValueFrom(
        combineLatest([
          this.modelContext.selectedFragment$,
          this.modelContext.selectedPage$,
          this.modelContext.selectedDiary$,
          this.modelContext.fragments$
        ]).pipe(take(1))
      );

      const contextUnchanged =
        canAddImageFragment(diary, page, fragment) &&
        fragment!.id === sourceFragmentId &&
        page!.id === sourcePageId &&
        diary!.id === sourceDiaryId &&
        fragment!.year === sourceYear &&
        fragment!.month === sourceMonth &&
        fragment!.day === sourceDay;

      if (!contextUnchanged) {
        this.alertService.warning('The active fragment or page changed while choosing the image. No Image Fragment was created.');
        return;
      }

      const request = new AddImageFragmentRequest(
        page!.id,
        fragment!.year,
        fragment!.month,
        fragment!.day,
        nextFragmentSequence(fragments, fragment!.sequence),
        '',
        selection.imageId as number
      );

      try {
        // addImageFragment is not idempotent. Deliberately make exactly one RPC
        // attempt and require the user to reconcile/refresh an ambiguous failure.
        const created = await firstValueFrom(this.rpcService.addImageFragment$(request).pipe(take(1)));

        if (created.type !== 'IMAGE' || created.marqueeId !== null || !hasAuthoritativePage(created)) {
          this.alertService.error(
            'The Image Fragment may have been created, but the reply was incomplete. Refresh before attempting another creation.'
          );
          return;
        }

        this.modelContext.setPageId(created.pageId);
        this.modelContext.setFragmentId(created.id);
        this.modelContext.setMarqueeId(null);

        await this.router.navigate([
          '/diary',
          diary!.id,
          created.pageId,
          created.id
        ]);

        this.alertService.info(`Image Fragment ${created.id} added`);
      } catch (err: any) {
        console.warn('FragmentComponent.onAddImageFragmentClick failed', err);
        this.alertService.error(imageFragmentAuthoringErrorMessage(err, 'create'));
      }
    } finally {
      this.imageFragmentActionState.endAddImageFragment();
    }
  }

  async onSelectImageForFragmentClick(): Promise<void> {
    console.log('FragmentComponent.onSelectImageForFragmentClick');

    if (!this.imageFragmentActionState.tryBeginImageMutation()) {
      return;
    }

    try {
      const [sourceFragment, sourcePage, sourceDiary] = await firstValueFrom(
        combineLatest([
          this.modelContext.selectedFragment$,
          this.modelContext.selectedPage$,
          this.modelContext.selectedDiary$
        ]).pipe(take(1))
      );

      if (!isImageFragment(sourceFragment) || !hasAuthoritativePage(sourceFragment) ||
          sourcePage?.id !== sourceFragment.pageId || sourceDiary?.id !== sourcePage.diaryId ||
          !sourceDiary.name?.trim()) {
        this.alertService.warning('Select an IMAGE Fragment with a valid diary and page before choosing an Image.');
        return;
      }

      const sourceFragmentId = sourceFragment.id;
      const sourcePageId = sourcePage.id;
      const sourceDiaryId = sourceDiary.id;
      const path$ = new BehaviorSubject<string>(`/${sourceDiary.name}/images`);

      const ref: DialogRef<FileSelection, FilesListDialogComponent> =
        this.dialog.open(FilesListDialogComponent, {
          width: '80vw',
          height: '70vh',
          minWidth: 'min(560px, 96vw)',
          minHeight: 'min(380px, 92vh)',
          maxWidth: '96vw',
          maxHeight: '92vh',
          panelClass: 'files-dialog-panel',
          ariaLabel: 'Choose a catalogued Image for the selected Image Fragment',
          autoFocus: 'first-tabbable',
          restoreFocus: true,
          data: {
            path$,
            select: true,
            selectionMode: 'catalogue-image'
          }
        });

      let selection: FileSelection | undefined;
      try {
        selection = await firstValueFrom(ref.closed.pipe(take(1)));
      } finally {
        path$.complete();
      }

      if (!selection) {
        return;
      }

      const selectedImageId = selection.imageId;
      if (!Number.isInteger(selectedImageId) || (selectedImageId as number) <= 0) {
        this.alertService.error('The selected file is not a catalogued Image.');
        return;
      }

      const [currentFragment, currentPage, currentDiary] = await firstValueFrom(
        combineLatest([
          this.modelContext.selectedFragment$,
          this.modelContext.selectedPage$,
          this.modelContext.selectedDiary$
        ]).pipe(take(1))
      );

      if (!isImageFragment(currentFragment) || currentFragment.id !== sourceFragmentId ||
          !hasAuthoritativePage(currentFragment) || currentFragment.pageId !== sourcePageId ||
          currentPage?.id !== sourcePageId || currentDiary?.id !== sourceDiaryId) {
        this.alertService.warning('The active IMAGE Fragment or page changed while choosing the image. No change was made.');
        return;
      }

      if (currentFragment.imageId === selectedImageId) {
        return;
      }

      await this.mutateImageReference(currentFragment, selectedImageId as number);
    } finally {
      this.imageFragmentActionState.endImageMutation();
    }
  }

  async onClearImageForFragmentClick(): Promise<void> {
    console.log('FragmentComponent.onClearImageForFragmentClick');

    if (!this.imageFragmentActionState.tryBeginImageMutation()) {
      return;
    }

    try {
      const sourceFragment = await firstValueFrom(this.modelContext.selectedFragment$.pipe(take(1)));
      if (!isImageFragment(sourceFragment) || !Number.isInteger(sourceFragment.imageId) ||
          (sourceFragment.imageId as number) <= 0) {
        this.alertService.warning('The selected IMAGE Fragment does not currently reference an Image.');
        return;
      }

      const sourceImageId = sourceFragment.imageId as number;
      const confirmation = this.dialog.open<boolean>(ClearImageConfirmationComponent, {
        data: { fragmentId: sourceFragment.id, imageId: sourceImageId },
        ariaLabelledBy: 'clear-image-title',
        autoFocus: 'first-tabbable',
        restoreFocus: true,
        width: '440px',
        maxWidth: '90vw'
      });

      const confirmed = await firstValueFrom(confirmation.closed.pipe(take(1)));
      if (confirmed !== true) {
        return;
      }

      const currentFragment = await firstValueFrom(this.modelContext.selectedFragment$.pipe(take(1)));
      if (!isImageFragment(currentFragment) || currentFragment.id !== sourceFragment.id ||
          currentFragment.imageId !== sourceImageId) {
        this.alertService.warning('The active IMAGE Fragment or Image reference changed while confirming. No change was made.');
        return;
      }

      await this.mutateImageReference(currentFragment, null);
    } finally {
      this.imageFragmentActionState.endImageMutation();
    }
  }

  private async mutateImageReference(fragment: ImageFragment, imageId: number | null): Promise<void> {
    const locked = await this.fragmentLockService.lockFragmentForEdit(fragment.id);
    if (!locked) {
      return;
    }

    try {
      // LockFragment publishes the locked Fragment before replying. Resolve the
      // retained object again after the lock so the update carries the latest
      // authoritative version and fields rather than the pre-dialog snapshot.
      const priorLockTimestamp = fragment.lock?.lockTimeStamp ?? null;
      const latest = await firstValueFrom(
        this.modelContext.getLiveFragment$(fragment.id).pipe(
          filter(candidate =>
            isImageFragment(candidate) &&
            candidate.id === fragment.id &&
            candidate.lock?.lockTimeStamp != null &&
            candidate.lock.lockTimeStamp !== priorLockTimestamp
          ),
          take(1),
          timeout({ first: 5000 })
        )
      );
      const selected = await firstValueFrom(this.modelContext.selectedFragment$.pipe(take(1)));

      if (!isImageFragment(latest) || !isImageFragment(selected) || selected.id !== fragment.id ||
          latest.id !== fragment.id || !hasAuthoritativePage(latest)) {
        await this.fragmentLockService.unlockFragmentAfterFailedEdit(fragment.id);
        this.alertService.warning('The active IMAGE Fragment changed before the Image update. No change was made.');
        return;
      }

      if (latest.imageId === imageId) {
        // We acquired the lock, but retained state already has the requested
        // value (for example another completed edit became visible). No update
        // is needed, so explicitly release the otherwise-unused lock.
        await this.fragmentLockService.unlockFragment(fragment.id, 'Image reference already current');
        return;
      }

      await firstValueFrom(
        this.rpcService.updateImageFragment$(latest, imageId).pipe(take(1))
      );

      // Successful updateFragment clears the lock on the responder. Do not
      // issue an additional unlock and do not optimistically patch local state;
      // retained Fragment/Image topics remain authoritative.
      this.alertService.info(
        imageId === null
          ? `Image cleared from Fragment ${fragment.id}`
          : `Image ${imageId} selected for Fragment ${fragment.id}`
      );

    } catch (err: any) {
      console.warn('FragmentComponent.mutateImageReference failed', err);
      await this.fragmentLockService.unlockFragmentAfterFailedEdit(fragment.id);

      this.alertService.error(imageFragmentAuthoringErrorMessage(err, 'image-reference'));

    }
  }

  async onSetImageLinkClick(value: string): Promise<void> {
    try {
      requireSafeImageLinkUrl(value);
    } catch (error: any) {
      this.alertService.warning(error.message);
      return;
    }
    await this.mutateImageLink({ set: value });
  }

  async onClearImageLinkClick(): Promise<void> {
    await this.mutateImageLink({ clear: true });
  }

  async onShowOnSourcePageClick(): Promise<void> {
    const [fragment, page, diary, marquee] = await firstValueFrom(combineLatest([
      this.modelContext.selectedFragment$, this.modelContext.selectedPage$,
      this.modelContext.selectedDiary$, this.modelContext.selectedMarquee$
    ]).pipe(take(1)));
    if (!isImageFragment(fragment) || !hasAuthoritativePage(fragment) ||
        page?.id !== fragment.pageId || diary?.id !== page.diaryId) return;
    this.modelContext.setPageId(fragment.pageId);
    // Resolve the actual same-page relationship rather than trusting the
    // optional legacy marqueeId pointer on a retained IMAGE Fragment.
    this.modelContext.setMarqueeId(this.isConsistentMarquee(fragment, page, marquee) ? marquee!.id : null);
    await this.router.navigate(['/diary', diary.id, fragment.pageId, fragment.id]);
  }

  private async mutateImageLink(intent: { set: string } | { clear: true }): Promise<void> {
    if (!this.imageFragmentActionState.tryBeginImageMutation()) return;
    let fragmentId: number | null = null;
    let locked = false;
    try {
      const fragment = await firstValueFrom(this.modelContext.selectedFragment$.pipe(take(1)));
      if (!isImageFragment(fragment) || !hasAuthoritativePage(fragment)) {
        this.alertService.warning('Select an IMAGE Fragment before editing its link');
        return;
      }
      fragmentId = fragment.id;
      if ('set' in intent && fragment.imageLinkUrl === intent.set) return;
      if ('clear' in intent && !fragment.imageLinkUrl) return;
      locked = await this.fragmentLockService.lockFragmentForEdit(fragment.id);
      if (!locked) return;
      const previousTimestamp = fragment.lock?.lockTimeStamp ?? null;
      const latest = await firstValueFrom(this.modelContext.getLiveFragment$(fragment.id).pipe(
        filter(candidate => isImageFragment(candidate) && candidate.id === fragment.id &&
          candidate.lock?.lockTimeStamp != null && candidate.lock.lockTimeStamp !== previousTimestamp),
        take(1), timeout({ first: 5000 })
      ));
      const selected = await firstValueFrom(this.modelContext.selectedFragment$.pipe(take(1)));
      if (!isImageFragment(latest) || !isImageFragment(selected) || selected.id !== fragment.id ||
          !hasAuthoritativePage(latest) || latest.pageId !== fragment.pageId) {
        this.alertService.warning('The selected IMAGE Fragment changed before the link edit');
        return;
      }
      await firstValueFrom(this.rpcService.updateImageLink$(latest, intent).pipe(take(1)));
      // The responder releases its own lock on successful mutation.
      locked = false;
      this.alertService.info('clear' in intent ? 'Image link cleared' : 'Image link saved');
    } catch (err: any) {
      // Avoid logging private URL contents from rejected requests.
      this.alertService.error(imageFragmentAuthoringErrorMessage(err, 'image-reference'));
    } finally {
      if (locked && fragmentId !== null) await this.fragmentLockService.unlockFragmentAfterFailedEdit(fragmentId);
      this.imageFragmentActionState.endImageMutation();
    }
  }

  openFilesDialog() {
    const path$ = new BehaviorSubject<string>('/');

    const ref: DialogRef<FileSelection, FilesListDialogComponent> =
      this.dialog.open(FilesListDialogComponent, {
        width: '80vw',
        height: '70vh',
        minWidth: 'min(560px, 96vw)',
        minHeight: 'min(380px, 92vh)',
        maxWidth: '96vw',
        maxHeight: '92vh',
        panelClass: 'files-dialog-panel',
        data: { path$, select: true }
      });

    ref.closed.pipe(take(1)).subscribe(res => {
      path$.complete();
      if (!res) return;
      const { url, name } = res;
      // …use the selected URL…
      console.log(`FragmentComponent.openFilesDialog: url: ${url}`);
    });
  }

  async onEditMarqueeClick(): Promise<void> {
    console.log(`FragmentComponent.onEditMarqueeClick`);

    const [fragment, page, marquee] = await firstValueFrom(combineLatest([
      this.modelContext.selectedFragment$,
      this.modelContext.selectedPage$,
      this.modelContext.selectedMarquee$
    ]).pipe(take(1)));

    if (!this.isConsistentMarquee(fragment, page, marquee)) {
      this.alertService.error('The selected fragment does not have an editable marquee on this page');
      return;
    }
    this.modelContext.toggleEditMarqueeMode();
  }

  async onCreateMarqueeClick(): Promise<void> {
    console.log(`FragmentComponent.onCreateMarqueeClick`);

    const [fragment, page, diary, marquee] = await firstValueFrom(
      combineLatest([
        this.modelContext.selectedFragment$,
        this.modelContext.selectedPage$,
        this.modelContext.selectedDiary$,
        this.modelContext.selectedMarquee$
      ]).pipe(take(1))
    );

    if (!diary) {
      this.alertService.error('No diary is currently selected');
      return;
    }

    if (!page) {
      this.alertService.error('No page is currently selected');
      return;
    }

    if (!fragment) {
      this.alertService.error('No fragment is currently selected');
      return;
    }

    if (!(isMarqueeFragment(fragment) || isImageFragment(fragment))) {
      this.alertService.error('Select a MARQUEE or IMAGE fragment before adding a marquee');
      return;
    }

    if (!hasAuthoritativePage(fragment) || fragment.pageId !== page.id) {
      this.alertService.error('The selected fragment does not belong to this source page');
      return;
    }

    if (this.isConsistentMarquee(fragment, page, marquee)) {
      this.modelContext.setMarqueeId(marquee!.id);
      this.router.navigate(['/diary', diary.id, page.id, fragment.id]);
      this.alertService.info('This fragment already has a marquee');
      return;
    }

    const rectangle = new Rectangle(
      page.width / 5,
      page.height / 5,
      (3 * page.width) / 5,
      (3 * page.height) / 5
    );

    const locked = await this.fragmentLockService.lockFragmentForEdit(fragment.id);
    if (!locked) return;

    let committed = false;
    try {
      // IMAGE attach requires the version from the post-lock retained state,
      // not the stale value captured before the asynchronous RPC.
      let version: number | undefined;
      if (isImageFragment(fragment)) {
        const latest = await this.lockedImageFragment(fragment);
        if (!latest || latest.pageId !== page.id) throw new Error('IMAGE Fragment changed before Marquee attach');
        version = latest.version;
      }
      const m = await firstValueFrom(this.rpcService.addMarquee$(page, fragment.id, rectangle, version).pipe(take(1)));
      committed = true;
      this.modelContext.setFragmentId(fragment.id);
      this.modelContext.setMarqueeId(m.id);
      await this.router.navigate(['/diary', diary.id, page.id, fragment.id]);
      this.alertService.info(`Marquee ${m.id} added`);
    } catch (err) {
      this.alertService.error(alertText(err, 'Could not add the marquee'));
    } finally {
      if (!committed) await this.fragmentLockService.unlockFragmentAfterFailedEdit(fragment.id);
    }
  }

  private async lockedImageFragment(fragment: Fragment): Promise<ImageFragment | null> {
    const previousLockTimestamp = fragment.lock?.lockTimeStamp ?? null;
    const latest = await firstValueFrom(this.modelContext.getLiveFragment$(fragment.id).pipe(
      filter(candidate => isImageFragment(candidate) && candidate.id === fragment.id &&
        candidate.lock?.lockTimeStamp != null && candidate.lock.lockTimeStamp !== previousLockTimestamp),
      take(1), timeout({ first: 5000 })
    ));
    const selected = await firstValueFrom(this.modelContext.selectedFragment$.pipe(take(1)));
    return isImageFragment(latest) && isImageFragment(selected) && selected.id === fragment.id &&
      hasAuthoritativePage(latest) && latest.pageId === fragment.pageId ? latest : null;
  }

  async onDeleteMarqueeClick(): Promise<void> {
    console.log(`FragmentComponent.onDeleteMarqueeClick`);

    const [fragment, page, diary, marquee] = await firstValueFrom(
      combineLatest([
        this.modelContext.selectedFragment$,
        this.modelContext.selectedPage$,
        this.modelContext.selectedDiary$,
        this.modelContext.selectedMarquee$
      ]).pipe(take(1))
    );

    if (!fragment) {
      this.alertService.error('No fragment is currently selected');
      return;
    }

    if (!page || !diary) {
      this.alertService.error('No page/diary is currently selected');
      return;
    }

    if (!(isMarqueeFragment(fragment) || isImageFragment(fragment))) {
      this.alertService.error('Select a MARQUEE or IMAGE fragment before deleting a marquee');
      return;
    }

    if (!this.isConsistentMarquee(fragment, page, marquee)) {
      this.alertService.info('The selected fragment does not have a marquee');
      return;
    }

    const marqueeId = marquee!.id;

    const locked = await this.fragmentLockService.lockFragmentForEdit(fragment.id);
    if (!locked) return;

    let committed = false;
    try {
      if (isImageFragment(fragment)) {
        const latest = await this.lockedImageFragment(fragment);
        if (!latest || latest.pageId !== page.id) throw new Error('IMAGE Fragment changed before Marquee deletion');
      }
      const id = await firstValueFrom(this.rpcService.deleteMarquee$(
        marqueeId, isImageFragment(fragment) ? marquee!.version : undefined
      ).pipe(take(1)));
      committed = true;
      this.modelContext.setMarqueeId(null);
      this.modelContext.setFragmentId(fragment.id);
      await this.router.navigate(['/diary', diary.id, page.id, fragment.id]);
      this.alertService.info(`Marquee ${id} deleted`);
    } catch (err) {
      this.alertService.error(alertText(err, 'Could not delete the marquee'));
    } finally {
      if (!committed) await this.fragmentLockService.unlockFragmentAfterFailedEdit(fragment.id);
    }
  }

  // ---------------------------------------------------------------------------
  // Footer navigation actions
  // ---------------------------------------------------------------------------

  onBackPressed() {
    const diaryId = +this.route.snapshot.paramMap.get('diaryId')!;
    const pageId = +this.route.snapshot.paramMap.get('pageId')!;
    const i = this.pages.findIndex(p => p.id === pageId);
    if (i >= 1) {
      const prev = this.pages[i - 1];
      console.log(`FragmentComponent.onBackPressed: diaryId: ${diaryId}, prev.id:/${prev.id}`);
      this.router.navigate(['/diary', diaryId, prev.id]);
    }
  }

  /** 0085-FEAT: ‹ — the previous fragment in date order, on whichever page and diary it is. */
  onPreviousFragmentPressed(): void {
    this.goToFragment(this.previousFragment);
  }

  /** 0085-FEAT: › — the next fragment in date order. */
  onNextFragmentPressed(): void {
    this.goToFragment(this.nextFragment);
  }

  private goToFragment(target: AdjacentFragment | null): void {
    if (!target) return;
    console.log(`FragmentComponent.goToFragment: diaryId: ${target.diaryId}, pageId: ${target.pageId}, fragmentId: ${target.id}`);
    void this.router.navigate(['/diary', target.diaryId, target.pageId, target.id]);
  }

  private adjacentFragment$(id: number, direction: 'previous' | 'next'): Observable<AdjacentFragment | null> {
    if (typeof this.rpcService?.getAdjacentFragment$ !== 'function') return of(null);
    return this.rpcService.getAdjacentFragment$(id, direction).pipe(
      take(1),
      catchError(err => {
        console.warn(`FragmentComponent: ${direction} fragment of ${id} unavailable`, err);
        return of(null);
      })
    );
  }

  onUpPressed() {
    const diaryId = +this.route.snapshot.paramMap.get('diaryId')!;
    console.log('FragmentComponent: Up pressed');
    this.router.navigate(['/diary', diaryId]);
  }

  onForwardPressed() {
    const diaryId = +this.route.snapshot.paramMap.get('diaryId')!;
    const pageId = +this.route.snapshot.paramMap.get('pageId')!;
    const i = this.pages.findIndex(p => p.id === pageId);
    if (i >= 0 && i < this.pages.length - 1) {
      const next = this.pages[i + 1];
      console.log(`FragmentComponent.onForwardPressed: diaryId: ${diaryId}, next.id:/${next.id}`);
      this.router.navigate(['/diary', diaryId, next.id]);
    }
  }

  // ---------------------------------------------------------------------------
  // Route/model helpers
  // ---------------------------------------------------------------------------

  // Number (or null) with safe parsing
  private idFromRoute$(key: string): Observable<number | null> {
    return this.route.paramMap.pipe(
      map(pm => pm.get(key)),
      map(v => (v !== null && /^\d+$/.test(v) ? parseInt(v, 10) : null)),
      distinctUntilChanged()
    );
  }

  private isConsistentMarquee(
    fragment: Fragment | null,
    page: Page | null,
    marquee: Marquee | null
  ): boolean {
    return (isMarqueeFragment(fragment) || isImageFragment(fragment)) &&
      hasAuthoritativePage(fragment) &&
      !!page &&
      !!marquee &&
      fragment.pageId === page.id &&
      marquee.pageId === fragment.pageId &&
      marquee.fragmentId === fragment.id;
  }

  // ---------------------------------------------------------------------------
  // GoldenLayout helpers
  // ---------------------------------------------------------------------------

  // Host a panel in a Golden Layout container. The panel is created once per type and
  // re-hosted when the arrangement is reloaded (0085-FEAT Step 3).
  private bindComponent<T>(container: any, component: any): void {
    const key = String(container.componentType);
    let componentRef = this.panels.get(key) as ComponentRef<T> | undefined;
    if (componentRef) {
      console.log(`GoldenLayout: re-hosting Angular component ${key}`);
    } else {
      // The element injector gives the panels this page's providers (FragmentActionsService,
      // ImageFragmentActionStateService), as if they were in its template.
      componentRef = createComponent<T>(component, {
        environmentInjector: this.environmentInjector,
        elementInjector: this.injector,
      });
      this.appRef.attachView(componentRef.hostView);
      this.panels.set(key, componentRef);
    }
    const ref = componentRef;

    // Store for later cleanup:
    container.componentRef = ref;
    container.element!.append(ref.location.nativeElement);

    container.on('destroy', () => {
      if (this.panels.get(key) !== ref) return;
      if (this.rearranging) {
        // The next arrangement hosts the same instance; only detach its element.
        (ref.location.nativeElement as HTMLElement).remove();
        return;
      }
      this.destroyPanel(key);
    });
  }

  private destroyPanel(key: string): void {
    const ref = this.panels.get(key);
    if (!ref) return;
    console.log(`GoldenLayout: destroying Angular component ${key}`);
    this.panels.delete(key);
    this.appRef.detachView(ref.hostView);
    ref.destroy();
  }
}
