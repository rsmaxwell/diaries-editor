import { ComponentFixture, TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';

import { ConfigService } from '../config/config.service';
import { Fragment } from '../model/fragment';
import { CatalogueImage } from '../model/image';
import { ModelContext } from '../model/model-context';
import { ImageFragmentActionStateService } from './image-fragment-action-state.service';
import { ImageFragmentReferenceComponent } from './image-fragment-reference.component';

describe('ImageFragmentReferenceComponent accessibility/action state', () => {
  let fixture: ComponentFixture<ImageFragmentReferenceComponent>;
  const fragment: Fragment = {
    id: 84, pageId: 22, imageId: 101, marqueeId: null,
    year: 1830, month: 1, day: 1, sequence: 1000, version: 0, text: ''
  };
  const image: CatalogueImage = {
    id: 101,
    version: 0,
    relativePath: 'diary/images/scan.jpg',
    mimeType: 'image/jpeg',
    originalFilename: 'scan.jpg',
    width: 1600,
    height: 1200,
    checksum: 'ab'.repeat(32),
    caption: '',
    altText: ''
  };
  const selectedFragment$ = new BehaviorSubject<Fragment | null>(fragment);
  const selectedImage$ = new BehaviorSubject<CatalogueImage | null>(image);
  const selectedMarquee$ = new BehaviorSubject<any>(null);
  const selectedFragmentMarquee$ = new BehaviorSubject<any>(null);
  const canSelectOrReplaceImage$ = new BehaviorSubject(true);
  const canClearImage$ = new BehaviorSubject(true);
  const imageMutationInFlight$ = new BehaviorSubject(false);

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ImageFragmentReferenceComponent],
      providers: [
        { provide: ModelContext, useValue: { selectedFragment$, selectedImage$, selectedMarquee$, selectedFragmentMarquee$ } },
        { provide: ConfigService, useValue: { getConfig: () => Promise.resolve({ baseUrl: 'http://localhost', files: 'files' }) } },
        {
          provide: ImageFragmentActionStateService,
          useValue: { canSelectOrReplaceImage$, canClearImage$, imageMutationInFlight$ }
        }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(ImageFragmentReferenceComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('gives both Image authoring actions accessible labels and explanatory titles', () => {
    const buttons = Array.from(fixture.nativeElement.querySelectorAll('button[aria-label]')) as HTMLButtonElement[];
    expect(buttons).toHaveLength(2);
    expect(buttons.every(button => Boolean(button.getAttribute('aria-label')))).toBe(true);
    expect(buttons.every(button => Boolean(button.getAttribute('title')))).toBe(true);
    expect(fixture.nativeElement.querySelector('label[for="image-fragment-link-url"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('input[type="url"]')).not.toBeNull();
  });

  async function refresh(): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it('0102: hides Clear Image without an Image, Clear link without a saved link, and Show on source page when it would do nothing', async () => {
    const text = () => fixture.nativeElement.textContent as string;
    expect(text()).not.toContain('Clear link');
    expect(text()).not.toContain('Show on source page');

    selectedFragment$.next({ ...fragment, imageLinkUrl: 'https://example.test/' });
    await refresh();
    expect(text()).toContain('Clear link');

    selectedFragmentMarquee$.next({ id: 46, fragmentId: 84, pageId: 22 });
    await refresh();
    expect(text(), 'own marquee not selected').toContain('Show on source page');
    selectedMarquee$.next({ id: 46, fragmentId: 84, pageId: 22 });
    await refresh();
    expect(text(), 'own marquee already selected').not.toContain('Show on source page');

    selectedFragment$.next({ ...fragment, imageId: null });
    selectedImage$.next(null);
    await refresh();
    expect(fixture.nativeElement.querySelector('[aria-label="Clear the Image from the selected fragment"]')).toBeNull();

    selectedFragment$.next(fragment);
    selectedImage$.next(image);
    selectedMarquee$.next(null);
    selectedFragmentMarquee$.next(null);
  });

  it('offers the link only when the fragment has an Image (0093-CHG)', async () => {
    selectedFragment$.next({ ...fragment, imageId: null });
    selectedImage$.next(null);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('input[type="url"]')).toBeNull();
    expect(fixture.nativeElement.textContent).not.toContain('Save link');
    expect(fixture.nativeElement.textContent).not.toContain('Clear link');
    selectedFragment$.next(fragment);
    selectedImage$.next(image);
  });

  it('disables both actions and exposes polite busy state during a mutation workflow', async () => {
    imageMutationInFlight$.next(true);
    canSelectOrReplaceImage$.next(false);
    canClearImage$.next(false);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const buttons = Array.from(fixture.nativeElement.querySelectorAll('button[aria-label]')) as HTMLButtonElement[];
    expect(buttons.every(button => button.disabled)).toBe(true);
    expect(buttons.every(button => button.getAttribute('aria-busy') === 'true')).toBe(true);
    expect((fixture.nativeElement.querySelector('input[type="url"]') as HTMLInputElement).disabled).toBe(true);
    expect(fixture.nativeElement.querySelector('[role="status"]')?.textContent).toContain('Image reference edit in progress');
  });
});
