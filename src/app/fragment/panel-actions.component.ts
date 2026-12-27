import { AsyncPipe } from '@angular/common';
import {
  Component, EventEmitter, HostListener, Input, Optional, Output, ChangeDetectionStrategy
} from '@angular/core';
import { MatIconModule, MatIconRegistry } from '@angular/material/icon';
import { DomSanitizer } from '@angular/platform-browser';
import { asapScheduler, combineLatest, distinctUntilChanged, map, Observable, observeOn, startWith } from 'rxjs';

import { DragMode, ModelContext } from '../model/model-context';
import { FragmentActionsService, FragmentCommand } from './fragment-actions.service';
import { ImageFragmentActionStateService } from './image-fragment-action-state.service';
import { ImageFragmentReferenceComponent } from './image-fragment-reference.component';
import { canAddMarquee, canRemoveMarquee, isMarqueeModifierKey, SourceSelection } from './source-action-rules';
import { AccessTokenService } from '../user/token/accessTokenService';

/*
 * 0085-FEAT E5 (owner 2026-12-22): the page actions live on the panel they act on, so in the narrow
 * pager they travel with that panel. 0102-DEF (owner 2026-12-25): an action that cannot apply to the
 * selection is hidden; an action is disabled only while it is briefly unavailable (DESIGN.md R1, R2).
 */

const ICONS: ReadonlyArray<[string, string]> = [
  ['add-fragment', 'assets/icons/plus.svg'],
  ['delete', 'assets/icons/trash.svg'],
  ['create-marquee', 'assets/icons/create-marquee.svg'],
  ['remove-marquee', 'assets/icons/trash-marquee.svg'],
  ['mode-marquee', 'assets/icons/edit-marquee.svg'],
  ['mode-image', 'assets/icons/hand-move.svg'],
  ['mode-swipe', 'assets/icons/swipe.svg'],
  ['fit-page', 'assets/icons/fit-page.svg'],
  ['fit-selection', 'assets/icons/fit-selection.svg'],
  ['all-marquees', 'assets/icons/all-marquees.svg'],
];

function registerIcons(registry: MatIconRegistry, sanitizer: DomSanitizer): void {
  for (const [name, url] of ICONS) {
    registry.addSvgIcon(name, sanitizer.bypassSecurityTrustResourceUrl(url));
  }
}

const MODE_LABEL: Record<DragMode, string> = { image: 'Image', marquee: 'Marquee', swipe: 'Swipe' };
const MODE_HELP: Record<DragMode, string> = {
  image: 'Drag pans the image',
  marquee: 'Drag moves or resizes the marquee',
  swipe: 'Swipe changes panel'
};

/*
 * 0096-CHG: each component below prefixes its inline styles with a comment naming its selector.
 * @angular/build 21.2.14 and later keys inline component styles by file name and content hash; two components
 * in this file with identical inline styles share a key, and `ng build` then never exits (a lingering esbuild
 * service process; angular/angular-cli#33497). The label makes the content, and so the key, distinct.
 */

/*
 * 0102-DEF: the source toolbar (DESIGN.md). The host is `display: contents`, so its two groups take part in
 * the source heading's grid (ImageViewerComponent): one row with icon and text where it fits, icons only
 * when narrower, and on the narrowest the view group beside the title with the edit group on a second row.
 * The widths are container queries on the heading.
 */
/** 0102-DEF: the outlined toolbar button, shared by the Source and Entry panels. */
const TOOLBAR_BUTTON_STYLES = `
  button.tb {
    display: inline-flex; align-items: center; justify-content: center; gap: 0.35rem;
    min-width: 2.5rem; min-height: 2.25rem; padding: 0.3rem 0.6rem;
    border: 1px solid var(--diaries-accent-dark, #2f4a73); border-radius: 0.25rem;
    background: var(--diaries-surface, #fff); color: var(--diaries-ink, #222);
    font: 700 0.8rem/1.2 var(--diaries-font-ui, sans-serif); white-space: nowrap; cursor: pointer;
  }
  button.tb:hover:not(:disabled) { background: var(--diaries-selected, #e8eef7); }
  button.tb:disabled { opacity: 0.55; cursor: progress; }
  button.tb:focus-visible { outline: 2px solid var(--diaries-focus, #1a73e8); outline-offset: 2px; }
  button.tb[aria-pressed='true'], button.tb.mode {
    background: var(--diaries-selected, #e8eef7); box-shadow: inset 0 -3px var(--diaries-accent, #3b5b8c);
  }
  button.tb.mode-marquee {
    background: var(--diaries-warning-bg, #fdf0d5); box-shadow: inset 0 -3px var(--diaries-warning, #b06d00);
  }
  mat-icon { width: 1.15rem; height: 1.15rem; flex: 0 0 auto; }
  @media (pointer: coarse) { button.tb { min-width: 44px; min-height: 44px; } }
`;

const SOURCE_TOOLBAR_STYLES = `/* app-source-actions */
  :host { display: contents; }
  .group { display: inline-flex; align-items: center; gap: 0.35rem; min-width: 0; }
  .edit-group { grid-area: edit; }
  .view-group { grid-area: view; }
  .slot { display: inline-flex; gap: 0.35rem; }
  ${TOOLBAR_BUTTON_STYLES}
  .label { display: none; }
  @container source-heading (min-width: 56rem) {
    .label { display: inline; }
    .slot { min-width: 9.5rem; }
  }
  @container source-heading (max-width: 30rem) {
    .edit-group { justify-self: end; }
  }
`;

/** Source page panel toolbar: six slots (0102-DEF). */
@Component({
  selector: 'app-source-actions',
  standalone: true,
  imports: [AsyncPipe, MatIconModule],
  styles: [SOURCE_TOOLBAR_STYLES],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <span class="group edit-group" role="group" aria-label="Fragment and marquee actions">
      @if (hasSelectedPage$ | async) {
        <button type="button" class="tb" aria-label="Add fragment"
          [title]="(addInFlight$ | async) ? 'Adding fragment…' : 'Add a fragment with a default marquee'"
          [attr.aria-busy]="(addInFlight$ | async) ? 'true' : null"
          [disabled]="addInFlight$ | async"
          (click)="run({ kind: 'add' })">
          <mat-icon svgIcon="add-fragment" aria-hidden="true"></mat-icon><span class="label">Add fragment</span>
        </button>
      }
      <span class="slot">
        @if (canCreateMarquee$ | async) {
          <button type="button" class="tb" aria-label="Add marquee" title="Add a marquee to the selected fragment"
            (click)="run({ kind: 'createMarquee' })">
            <mat-icon svgIcon="create-marquee" aria-hidden="true"></mat-icon><span class="label">Add marquee</span>
          </button>
        }
        @if (canEditMarquee$ | async) {
          <button type="button" class="tb" aria-label="Remove marquee" title="Remove the marquee from the selected fragment"
            (click)="run({ kind: 'deleteMarquee' })">
            <mat-icon svgIcon="remove-marquee" aria-hidden="true"></mat-icon><span class="label">Remove marquee</span>
          </button>
        }
      </span>
      @if (hasImage) {
        @let marqueeAvailable = (canEditMarquee$ | async) ?? false;
        @let mode = displayedMode((dragMode$ | async) ?? 'image', marqueeAvailable, modifierHeld);
        <button type="button" class="tb mode" [class.mode-marquee]="mode === 'marquee'"
          [attr.aria-label]="'Drag mode: ' + modeLabel(mode) + '. Change drag mode'"
          [title]="modeHelp(mode) + ' (click to change)'"
          (click)="cycleMode(marqueeAvailable)">
          <mat-icon [svgIcon]="'mode-' + mode" aria-hidden="true"></mat-icon><span>{{ modeLabel(mode) }}</span>
        </button>
      }
    </span>
    <span class="group view-group" role="group" aria-label="Source image view controls">
      @if (hasImage) {
        <button type="button" class="tb" aria-label="Fit page" title="Show the whole page" (click)="fitPage.emit()">
          <mat-icon svgIcon="fit-page" aria-hidden="true"></mat-icon><span class="label">Fit page</span>
        </button>
      }
      @if (canFitSelection) {
        <button type="button" class="tb" aria-label="Fit selection" title="Zoom to the selected marquee"
          (click)="fitSelection.emit()">
          <mat-icon svgIcon="fit-selection" aria-hidden="true"></mat-icon><span class="label">Fit selection</span>
        </button>
      }
      @if (canToggleMarquees) {
        <button type="button" class="tb" aria-label="All marquees" [attr.aria-pressed]="allMarquees ? 'true' : 'false'"
          [title]="allMarquees ? 'Showing all marquees on this page (click for the selected one only)' : 'Show all marquees on this page'"
          (click)="toggleMarquees.emit()">
          <mat-icon svgIcon="all-marquees" aria-hidden="true"></mat-icon><span class="label">All marquees</span>
        </button>
      }
    </span>
  `
})
export class SourceActionsComponent {
  /** The page has a scanned image (Fit page, drag mode). */
  @Input() hasImage = false;
  /** A matching marquee is displayed on the scan (Fit selection). */
  @Input() canFitSelection = false;
  /** The scan shows a selected marquee and there are marquees to show or hide (All marquees). */
  @Input() canToggleMarquees = false;
  /** All marquees are shown (the toggle is pressed). */
  @Input() allMarquees = false;
  @Output() readonly fitPage = new EventEmitter<void>();
  @Output() readonly fitSelection = new EventEmitter<void>();
  @Output() readonly toggleMarquees = new EventEmitter<void>();

  readonly hasSelectedPage$: Observable<boolean>;
  readonly addInFlight$: Observable<boolean>;
  readonly canCreateMarquee$: Observable<boolean>;
  readonly canEditMarquee$: Observable<boolean>;
  readonly dragMode$: Observable<DragMode>;
  /** Ctrl (Option on a Mac) is held: a drag then moves the marquee, while held. */
  modifierHeld = false;

  constructor(
    private readonly modelContext: ModelContext,
    actionState: ImageFragmentActionStateService,
    accessTokens: AccessTokenService,
    registry: MatIconRegistry,
    sanitizer: DomSanitizer,
    @Optional() private readonly actions: FragmentActionsService | null
  ) {
    registerIcons(registry, sanitizer);

    this.hasSelectedPage$ = modelContext.hasSelectedPage$.pipe(startWith(false), observeOn(asapScheduler));
    this.addInFlight$ = actionState.addInFlight$.pipe(startWith(false), observeOn(asapScheduler));
    this.dragMode$ = modelContext.dragMode$.pipe(startWith(modelContext.dragMode), observeOn(asapScheduler));

    // 0102-DEF: the same rules as the click handlers, from the selected fragment's own marquee.
    // 0104-CHG: and the fragment's lock, which the marquee handlers need.
    const selection$: Observable<SourceSelection> = combineLatest([
      modelContext.selectedFragment$.pipe(startWith(null)),
      modelContext.selectedPage$.pipe(startWith(null)),
      modelContext.selectedFragmentMarquee$.pipe(startWith(null)),
      accessTokens.userId$.pipe(startWith(accessTokens.userId)),
      accessTokens.mySessionId$.pipe(startWith(accessTokens.sessionId))
    ]).pipe(map(([fragment, page, fragmentMarquee, userId, sessionId]) =>
      ({ fragment, page, fragmentMarquee, me: { userId, sessionId } })));

    this.canCreateMarquee$ = selection$.pipe(
      map(canAddMarquee), distinctUntilChanged(), startWith(false), observeOn(asapScheduler)
    );
    this.canEditMarquee$ = selection$.pipe(
      map(canRemoveMarquee), distinctUntilChanged(), startWith(false), observeOn(asapScheduler)
    );
  }

  @HostListener('window:keydown', ['$event'])
  @HostListener('window:keyup', ['$event'])
  onModifierKey(event: KeyboardEvent): void {
    if (isMarqueeModifierKey(event.key)) this.modifierHeld = event.type === 'keydown';
  }

  @HostListener('window:blur')
  onWindowBlur(): void {
    this.modifierHeld = false;
  }

  /**
   * The mode shown: Marquee while the modifier is held (and the marquee can be edited), else the chosen
   * mode. 0104-CHG: a chosen Marquee mode shows (and acts) as Image while the marquee cannot be edited,
   * for example while another session holds the fragment's lock, and returns when it can.
   */
  displayedMode(mode: DragMode, marqueeAvailable: boolean, modifierHeld: boolean): DragMode {
    if (!marqueeAvailable) return mode === 'marquee' ? 'image' : mode;
    return modifierHeld ? 'marquee' : mode;
  }

  modeLabel(mode: DragMode): string {
    return MODE_LABEL[mode];
  }

  modeHelp(mode: DragMode): string {
    return MODE_HELP[mode];
  }

  cycleMode(marqueeAvailable: boolean): void {
    this.modelContext.cycleDragMode(marqueeAvailable);
  }

  run(command: FragmentCommand): void {
    this.actions?.run(command);
  }
}

const PANEL_ACTION_STYLES = `/* app-fragment-actions */
  :host { display: inline-flex; align-items: center; gap: 0.35rem; flex: 0 0 auto; }
  ${TOOLBAR_BUTTON_STYLES}
`;

/** Transcription panel: delete this fragment (0102-DEF: Add fragment merged into the source toolbar). */
@Component({
  selector: 'app-fragment-actions',
  standalone: true,
  imports: [AsyncPipe, MatIconModule],
  styles: [PANEL_ACTION_STYLES],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <span class="panel-actions" role="group" aria-label="Fragment actions">
      @if (hasSelectedFragment$ | async) {
        <button type="button" class="tb"
          title="Delete selected fragment" aria-label="Delete selected fragment"
          (click)="run({ kind: 'delete' })">
          <mat-icon svgIcon="delete" aria-hidden="true"></mat-icon>
        </button>
      }
    </span>
  `
})
export class FragmentActionsComponent {
  readonly hasSelectedFragment$: Observable<boolean>;

  constructor(
    modelContext: ModelContext,
    registry: MatIconRegistry,
    sanitizer: DomSanitizer,
    @Optional() private readonly actions: FragmentActionsService | null
  ) {
    registerIcons(registry, sanitizer);
    this.hasSelectedFragment$ = modelContext.hasSelectedFragment$.pipe(startWith(false), observeOn(asapScheduler));
  }

  run(command: FragmentCommand): void {
    this.actions?.run(command);
  }
}

/** Transcription panel: the Image reference of the selected fragment. */
@Component({
  selector: 'app-fragment-image-reference',
  standalone: true,
  imports: [ImageFragmentReferenceComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <app-image-fragment-reference
      (selectImage)="run({ kind: 'selectImage' })"
      (clearImage)="run({ kind: 'clearImage' })"
      (setImageLink)="run({ kind: 'setImageLink', url: $event })"
      (clearImageLink)="run({ kind: 'clearImageLink' })"
      (showOnSourcePage)="run({ kind: 'showOnSourcePage' })">
    </app-image-fragment-reference>
  `
})
export class FragmentImageReferenceComponent {
  constructor(@Optional() private readonly actions: FragmentActionsService | null) {}

  run(command: FragmentCommand): void {
    this.actions?.run(command);
  }
}
