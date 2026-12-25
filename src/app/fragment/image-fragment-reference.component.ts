import { CommonModule } from '@angular/common';
import { Component, EventEmitter, Output, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { catchError, combineLatest, distinctUntilChanged, from, map, Observable, of, shareReplay, startWith } from 'rxjs';

import { ConfigService } from '../config/config.service';
import { CatalogueImage } from '../model/image';
import { Fragment, hasAuthoritativePage, safeImageLinkUrl } from '../model/fragment';
import { ModelContext } from '../model/model-context';
import { Marquee } from '../model/marquee';
import { buildCatalogueImageUrl } from '../utilities/catalogue-image-url';
import { ImageFragmentActionStateService } from './image-fragment-action-state.service';

export interface ImageFragmentReferenceViewModel {
  fragmentId: number;
  imageId: number | null;
  image: CatalogueImage | null;
  imageUrl: string | null;
  unresolved: boolean;
  hasImageReference: boolean;
  canSelectOrReplace: boolean;
  canClear: boolean;
  mutationInFlight: boolean;
  savedLinkUrl: string | null;
  safeLinkUrl: string | null;
  hasMarquee: boolean;
  /** 0102-DEF: Show on source page would select the fragment's own marquee, which is not selected now. */
  canShowOnSourcePage: boolean;
}

@Component({
  selector: 'app-image-fragment-reference',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './image-fragment-reference.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrls: ['./image-fragment-reference.component.scss']
})
export class ImageFragmentReferenceComponent {
  @Output() readonly selectImage = new EventEmitter<void>();
  @Output() readonly clearImage = new EventEmitter<void>();
  @Output() readonly setImageLink = new EventEmitter<string>();
  @Output() readonly clearImageLink = new EventEmitter<void>();
  @Output() readonly showOnSourcePage = new EventEmitter<void>();

  draftImageLinkUrl = '';
  private draftFragmentId: number | null = null;
  private lastSavedLinkUrl: string | null = null;
  private draftTouched = false;

  onLinkInput(value: string): void {
    this.draftImageLinkUrl = value;
    this.draftTouched = true;
  }

  get linkDraftValid(): boolean {
    return safeImageLinkUrl(this.draftImageLinkUrl) !== null;
  }

  get linkDraftChanged(): boolean {
    return this.draftImageLinkUrl !== (this.lastSavedLinkUrl ?? '');
  }

  saveLink(): void {
    if (this.linkDraftValid && this.linkDraftChanged) this.setImageLink.emit(this.draftImageLinkUrl);
  }

  readonly viewModel$: Observable<ImageFragmentReferenceViewModel | null>;

  constructor(
    modelContext: ModelContext,
    configService: ConfigService,
    actionState: ImageFragmentActionStateService
  ) {
    const runtimeConfig$ = from(configService.getConfig()).pipe(
      startWith(null),
      catchError(err => {
        console.warn('ImageFragmentReferenceComponent: could not resolve runtime Files configuration', err);
        return of(null);
      }),
      shareReplay({ bufferSize: 1, refCount: true })
    );

    this.viewModel$ = combineLatest([
      modelContext.selectedFragment$.pipe(startWith(null)),
      modelContext.selectedImage$.pipe(startWith(null)),
      modelContext.selectedMarquee$.pipe(startWith(null)),
      (modelContext.selectedFragmentMarquee$ ?? of(null)).pipe(startWith(null)),
      runtimeConfig$,
      actionState.canSelectOrReplaceImage$.pipe(startWith(false)),
      actionState.canClearImage$.pipe(startWith(false)),
      actionState.imageMutationInFlight$.pipe(startWith(false))
    ]).pipe(
      map(([fragment, image, marquee, fragmentMarquee, config, canSelectOrReplace, canClear, mutationInFlight]) =>
        this.toViewModel(fragment, image, marquee, fragmentMarquee, config, canSelectOrReplace, canClear, mutationInFlight)
      ),
      distinctUntilChanged((a, b) => JSON.stringify(a) === JSON.stringify(b)),
      shareReplay({ bufferSize: 1, refCount: true })
    );
  }

  private toViewModel(
    fragment: Fragment | null,
    image: CatalogueImage | null,
    marquee: Marquee | null,
    fragmentMarquee: Marquee | null,
    config: Awaited<ReturnType<ConfigService['getConfig']>> | null,
    canSelectOrReplace: boolean,
    canClear: boolean,
    mutationInFlight: boolean
  ): ImageFragmentReferenceViewModel | null {
    // 0093-CHG: one fragment kind; every page fragment may have an Image and a link.
    if (!hasAuthoritativePage(fragment)) {
      return null;
    }

    const savedLinkUrl = fragment.imageLinkUrl ?? null;
    // Keep a user's unsaved draft while retained lock publications arrive.
    // Reset on Fragment selection or after an actual committed URL change.
    if (this.draftFragmentId !== fragment.id ||
        (this.lastSavedLinkUrl !== savedLinkUrl && !this.draftTouched)) {
      this.draftFragmentId = fragment.id;
      this.draftImageLinkUrl = savedLinkUrl ?? '';
      this.draftTouched = false;
    }
    if (this.lastSavedLinkUrl !== savedLinkUrl && this.draftTouched &&
        this.draftImageLinkUrl === savedLinkUrl) this.draftTouched = false;
    this.lastSavedLinkUrl = savedLinkUrl;

    const imageId = Number.isInteger(fragment.imageId) && (fragment.imageId as number) > 0
      ? fragment.imageId as number
      : null;
    const resolvedImage = imageId !== null && image?.id === imageId ? image : null;
    const imageUrl = resolvedImage && config
      ? buildCatalogueImageUrl(config.baseUrl, config.files, resolvedImage.relativePath)
      : null;

    return {
      fragmentId: fragment.id,
      imageId,
      image: resolvedImage,
      imageUrl,
      unresolved: imageId !== null && resolvedImage === null,
      hasImageReference: imageId !== null,
      canSelectOrReplace,
      canClear,
      mutationInFlight,
      savedLinkUrl,
      safeLinkUrl: safeImageLinkUrl(savedLinkUrl),
      hasMarquee: marquee != null && marquee.fragmentId === fragment.id &&
        marquee.pageId === fragment.pageId,
      canShowOnSourcePage: fragmentMarquee != null && fragmentMarquee.fragmentId === fragment.id &&
        fragmentMarquee.pageId === fragment.pageId && marquee?.id !== fragmentMarquee.id
    };
  }
}
