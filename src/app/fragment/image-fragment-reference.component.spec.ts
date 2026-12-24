import { BehaviorSubject } from 'rxjs';

import { Fragment } from '../model/fragment';
import { CatalogueImage } from '../model/image';
import { ImageFragmentReferenceComponent } from './image-fragment-reference.component';

describe('ImageFragmentReferenceComponent', () => {
  const image: CatalogueImage = {
    id: 101,
    version: 2,
    relativePath: 'diary-1830/images/scan 1.jpg',
    mimeType: 'image/jpeg',
    originalFilename: 'scan 1.jpg',
    width: 1200,
    height: 1800,
    checksum: 'abc',
    caption: 'Map',
    altText: 'A map'
  };

  function createHarness(fragment: Fragment | null, selectedImage: CatalogueImage | null) {
    const selectedFragment$ = new BehaviorSubject<Fragment | null>(fragment);
    const selectedImage$ = new BehaviorSubject<CatalogueImage | null>(selectedImage);
    const selectedMarquee$ = new BehaviorSubject<any>(null);
    const canSelectOrReplaceImage$ = new BehaviorSubject<boolean>(!!fragment);
    const canClearImage$ = new BehaviorSubject<boolean>(
      !!fragment && Number.isInteger(fragment.imageId) && (fragment.imageId as number) > 0
    );
    const imageMutationInFlight$ = new BehaviorSubject<boolean>(false);
    const component = new ImageFragmentReferenceComponent(
      { selectedFragment$, selectedImage$, selectedMarquee$ } as any,
      { getConfig: () => Promise.resolve({ baseUrl: 'http://localhost:8081', files: 'files' }) } as any,
      { canSelectOrReplaceImage$, canClearImage$, imageMutationInFlight$ } as any
    );
    return {
      component, selectedFragment$, selectedImage$, selectedMarquee$,
      canSelectOrReplaceImage$, canClearImage$, imageMutationInFlight$
    };
  }

  it('is offered for a fragment with a Marquee and no Image (0093-CHG)', async () => {
    const h = createHarness({
      id: 1, pageId: 2, imageId: null, marqueeId: 3,
      year: 1830, month: 1, day: 1, sequence: 1000, version: 0, text: ''
    }, null);
    const value = await new Promise<any>(resolve => h.component.viewModel$.subscribe(v => v && resolve(v)));
    expect(value.hasImageReference).toBe(false);
  });

  it('is absent when no fragment is selected', async () => {
    const h = createHarness(null, null);
    const value = await new Promise<any>(resolve => h.component.viewModel$.subscribe(resolve));
    expect(value).toBeNull();
  });

  it('shows an unattached IMAGE Fragment without manufacturing a URL', async () => {
    const h = createHarness({
      id: 84, pageId: 22, imageId: null, marqueeId: null,
      year: 1830, month: 1, day: 1, sequence: 1000, version: 0, text: ''
    }, null);
    const value = await new Promise<any>(resolve => h.component.viewModel$.subscribe(v => v && resolve(v)));
    expect(value.hasImageReference).toBe(false);
    expect(value.imageUrl).toBeNull();
    expect(value.unresolved).toBe(false);
  });

  it('derives a static Files URL only from retained catalogue metadata', async () => {
    const h = createHarness({
      id: 84, pageId: 22, imageId: 101, marqueeId: null,
      year: 1830, month: 1, day: 1, sequence: 1000, version: 0, text: ''
    }, image);
    const value = await new Promise<any>(resolve => h.component.viewModel$.subscribe(v => v?.imageUrl && resolve(v)));
    expect(value.imageId).toBe(101);
    expect(value.image).toEqual(image);
    expect(value.imageUrl).toBe('http://localhost:8081/files/diary-1830/images/scan%201.jpg');
    expect(value.unresolved).toBe(false);
  });

  it('shows an unresolved state after retained Image metadata tombstones', async () => {
    const h = createHarness({
      id: 84, pageId: 22, imageId: 101, marqueeId: null,
      year: 1830, month: 1, day: 1, sequence: 1000, version: 0, text: ''
    }, image);
    const values: any[] = [];
    const sub = h.component.viewModel$.subscribe(v => values.push(v));
    await Promise.resolve();
    h.selectedImage$.next(null);
    await Promise.resolve();
    const latest = values[values.length - 1];
    expect(latest.imageId).toBe(101);
    expect(latest.image).toBeNull();
    expect(latest.imageUrl).toBeNull();
    expect(latest.unresolved).toBe(true);
    expect(latest.hasImageReference).toBe(true);
    sub.unsubscribe();
  });
  it('projects deterministic action availability and busy state into the view model', async () => {
    const h = createHarness({
      id: 84, pageId: 22, imageId: 101, marqueeId: null,
      year: 1830, month: 1, day: 1, sequence: 1000, version: 0, text: ''
    }, image);
    const values: any[] = [];
    const sub = h.component.viewModel$.subscribe(v => values.push(v));
    await Promise.resolve();

    expect(values[values.length - 1].canSelectOrReplace).toBe(true);
    expect(values[values.length - 1].canClear).toBe(true);
    expect(values[values.length - 1].mutationInFlight).toBe(false);

    h.imageMutationInFlight$.next(true);
    h.canSelectOrReplaceImage$.next(false);
    h.canClearImage$.next(false);
    await Promise.resolve();
    expect(values[values.length - 1].mutationInFlight).toBe(true);
    expect(values[values.length - 1].canSelectOrReplace).toBe(false);
    expect(values[values.length - 1].canClear).toBe(false);
    sub.unsubscribe();
  });

  it('tracks IMAGE links separately from same-page source Marquees', async () => {
    const h = createHarness({
      id: 84, pageId: 22, imageId: 101, marqueeId: null,
      imageLinkUrl: 'https://maps.example.test/zoom?x=1&y=2#source',
      year: 1830, month: 1, day: 1, sequence: 1, version: 2, text: ''
    }, image);
    const values: any[] = [];
    const sub = h.component.viewModel$.subscribe(v => v && values.push(v));
    await Promise.resolve();
    expect(values[values.length - 1].safeLinkUrl).toBe('https://maps.example.test/zoom?x=1&y=2#source');
    expect(values[values.length - 1].hasMarquee).toBe(false);
    // Legacy marqueeId is null, but the current-page retained relationship is valid.
    h.selectedMarquee$.next({ id: 46, fragmentId: 84, pageId: 22 });
    expect(values[values.length - 1].hasMarquee).toBe(true);
    h.selectedMarquee$.next({ id: 46, fragmentId: 84, pageId: 999 });
    expect(values[values.length - 1].hasMarquee).toBe(false);
    h.selectedFragment$.next({ ...h.selectedFragment$.value!, imageLinkUrl: null });
    expect(values[values.length - 1].safeLinkUrl).toBeNull();
    sub.unsubscribe();
  });

});
