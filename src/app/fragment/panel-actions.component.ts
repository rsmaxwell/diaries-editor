import { AsyncPipe } from '@angular/common';
import { Component, Optional, ChangeDetectionStrategy } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule, MatIconRegistry } from '@angular/material/icon';
import { DomSanitizer } from '@angular/platform-browser';
import { asapScheduler, combineLatest, distinctUntilChanged, map, Observable, observeOn, startWith } from 'rxjs';

import { Fragment, hasAuthoritativePage } from '../model/fragment';
import { Marquee } from '../model/marquee';
import { ModelContext } from '../model/model-context';
import { FragmentActionsService, FragmentCommand } from './fragment-actions.service';
import { ImageFragmentActionStateService } from './image-fragment-action-state.service';
import { ImageFragmentReferenceComponent } from './image-fragment-reference.component';

/*
 * 0085-FEAT E5 (owner 2026-12-22): the page actions live on the panel they act on, so in the narrow
 * pager they travel with that panel. Actions that cannot apply to the selection are hidden; actions
 * that are only briefly unavailable are disabled.
 */

const ICONS: ReadonlyArray<[string, string]> = [
  ['cross', 'assets/icons/plus.svg'],
  ['delete', 'assets/icons/trash.svg'],
  ['create-marquee', 'assets/icons/create-marquee.svg'],
  ['edit-marquee', 'assets/icons/edit-marquee.svg'],
  ['delete-marquee', 'assets/icons/trash-marquee.svg'],
];

function registerIcons(registry: MatIconRegistry, sanitizer: DomSanitizer): void {
  for (const [name, url] of ICONS) {
    registry.addSvgIcon(name, sanitizer.bypassSecurityTrustResourceUrl(url));
  }
}

function hasConsistentMarquee(fragment: Fragment | null, marquee: Marquee | null): boolean {
  return hasAuthoritativePage(fragment) &&
    !!marquee &&
    marquee.fragmentId === fragment.id &&
    marquee.pageId === fragment.pageId;
}

const PANEL_ACTION_STYLES = `
  :host { display: inline-flex; align-items: center; gap: 0.1rem; flex: 0 0 auto; }
  button.active { background: var(--diaries-selected, #e8eef7); box-shadow: inset 0 -3px var(--diaries-accent, #3b5b8c); }
  @media (pointer: coarse) { button { min-width: 44px; min-height: 44px; } }
`;

/*
 * 0096-CHG: each component below prefixes the shared styles with a comment naming its selector.
 * @angular/build 21.2.14 and later keys inline component styles by file name and content hash; two components
 * in this file with identical inline styles share a key, and `ng build` then never exits (a lingering esbuild
 * service process; angular/angular-cli#33497). The label makes the content, and so the key, distinct.
 * The CSS is otherwise identical.
 */

/** Source page panel: add a fragment (with a default marquee) and the marquee actions. */
@Component({
  selector: 'app-source-actions',
  standalone: true,
  imports: [AsyncPipe, MatButtonModule, MatIconModule],
  styles: [`/* app-source-actions */${PANEL_ACTION_STYLES}`],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <span class="panel-actions" role="group" aria-label="Source page actions">
      <button mat-icon-button type="button"
        title="Add fragment with default marquee" aria-label="Add fragment with default marquee"
        [disabled]="!(hasSelectedPage$ | async)"
        (click)="run({ kind: 'add' })">
        <mat-icon svgIcon="cross"></mat-icon>
      </button>
      @if (canCreateMarquee$ | async) {
        <button mat-icon-button type="button"
          title="Add marquee to selected fragment" aria-label="Add marquee to selected fragment"
          (click)="run({ kind: 'createMarquee' })">
          <mat-icon svgIcon="create-marquee"></mat-icon>
        </button>
      }
      @if (canEditMarquee$ | async) {
        <button mat-icon-button type="button"
          title="Move or resize selected marquee" aria-label="Move or resize selected marquee"
          [class.active]="editMarqueeMode$ | async"
          [attr.aria-pressed]="(editMarqueeMode$ | async) ? 'true' : 'false'"
          (click)="run({ kind: 'editMarquee' })">
          <mat-icon svgIcon="edit-marquee"></mat-icon>
        </button>
        <button mat-icon-button type="button"
          title="Delete marquee from selected fragment" aria-label="Delete marquee from selected fragment"
          (click)="run({ kind: 'deleteMarquee' })">
          <mat-icon svgIcon="delete-marquee"></mat-icon>
        </button>
      }
    </span>
  `
})
export class SourceActionsComponent {
  readonly hasSelectedPage$: Observable<boolean>;
  readonly canCreateMarquee$: Observable<boolean>;
  readonly canEditMarquee$: Observable<boolean>;
  readonly editMarqueeMode$: Observable<boolean>;

  constructor(
    modelContext: ModelContext,
    registry: MatIconRegistry,
    sanitizer: DomSanitizer,
    @Optional() private readonly actions: FragmentActionsService | null
  ) {
    registerIcons(registry, sanitizer);

    this.hasSelectedPage$ = modelContext.hasSelectedPage$.pipe(startWith(false), observeOn(asapScheduler));
    this.editMarqueeMode$ = modelContext.editMarqueeMode$.pipe(startWith(false), observeOn(asapScheduler));

    const relationship$ = combineLatest([
      modelContext.selectedFragment$.pipe(startWith(null)),
      modelContext.selectedPage$.pipe(startWith(null)),
      modelContext.selectedMarquee$.pipe(startWith(null))
    ]).pipe(
      map(([fragment, page, marquee]) => {
        const applies = hasAuthoritativePage(fragment) && page?.id === fragment.pageId;
        return { applies, consistent: hasConsistentMarquee(fragment, marquee) };
      })
    );

    this.canCreateMarquee$ = relationship$.pipe(
      map(({ applies, consistent }) => applies && !consistent),
      distinctUntilChanged(), startWith(false), observeOn(asapScheduler)
    );
    this.canEditMarquee$ = relationship$.pipe(
      map(({ applies, consistent }) => applies && consistent),
      distinctUntilChanged(), startWith(false), observeOn(asapScheduler)
    );
  }

  run(command: FragmentCommand): void {
    this.actions?.run(command);
  }
}

/** Transcription panel: delete this fragment, add a fragment (no Marquee) after it. */
@Component({
  selector: 'app-fragment-actions',
  standalone: true,
  imports: [AsyncPipe, MatButtonModule, MatIconModule],
  styles: [`/* app-fragment-actions */${PANEL_ACTION_STYLES}`],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <span class="panel-actions" role="group" aria-label="Fragment actions">
      <button mat-icon-button type="button"
        [title]="(addInFlight$ | async) ? 'Adding fragment…' : 'Add fragment'"
        aria-label="Add fragment"
        [attr.aria-busy]="(addInFlight$ | async) ? 'true' : null"
        [disabled]="!(canAddImageFragment$ | async)"
        (click)="run({ kind: 'addFragment' })">
        <mat-icon>note_add</mat-icon>
      </button>
      <button mat-icon-button type="button"
        title="Delete selected fragment" aria-label="Delete selected fragment"
        [disabled]="!(hasSelectedFragment$ | async)"
        (click)="run({ kind: 'delete' })">
        <mat-icon svgIcon="delete"></mat-icon>
      </button>
    </span>
  `
})
export class FragmentActionsComponent {
  readonly hasSelectedFragment$: Observable<boolean>;
  readonly canAddImageFragment$: Observable<boolean>;
  readonly addInFlight$: Observable<boolean>;

  constructor(
    modelContext: ModelContext,
    actionState: ImageFragmentActionStateService,
    registry: MatIconRegistry,
    sanitizer: DomSanitizer,
    @Optional() private readonly actions: FragmentActionsService | null
  ) {
    registerIcons(registry, sanitizer);
    this.hasSelectedFragment$ = modelContext.hasSelectedFragment$.pipe(startWith(false), observeOn(asapScheduler));
    this.canAddImageFragment$ = actionState.canAddImageFragment$.pipe(startWith(false), observeOn(asapScheduler));
    this.addInFlight$ = actionState.addInFlight$.pipe(startWith(false), observeOn(asapScheduler));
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
