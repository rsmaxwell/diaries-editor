import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { BehaviorSubject } from 'rxjs';

import { ModelContext } from '../model/model-context';
import { FragmentActionsService, FragmentCommand } from './fragment-actions.service';
import { ImageFragmentActionStateService } from './image-fragment-action-state.service';
import { FragmentActionsComponent, SourceActionsComponent } from './panel-actions.component';

// 0085-FEAT E5: the page actions moved from the page header onto the panels.
describe('Panel actions (0085 E5)', () => {
  const marqueeFragment = {
    id: 33, pageId: 22, marqueeId: 44,
    year: 1830, month: 2, day: 3, sequence: 1000
  };
  const selectedFragment$ = new BehaviorSubject<any>(marqueeFragment);
  const selectedPage$ = new BehaviorSubject<any>({ id: 22, diaryId: 11 });
  const selectedMarquee$ = new BehaviorSubject<any>({ id: 44, fragmentId: 33, pageId: 22 });
  const modelContext = {
    hasSelectedPage$: new BehaviorSubject(true),
    hasSelectedFragment$: new BehaviorSubject(true),
    selectedDiary$: new BehaviorSubject<any>({ id: 11, version: 0, sequence: 1, name: 'diary-1830' }),
    selectedPage$,
    selectedFragment$,
    selectedMarquee$,
    selectedFragmentMarquee$: selectedMarquee$,
    editMarqueeMode$: new BehaviorSubject(false)
  };
  let commands: FragmentCommand[];

  beforeEach(async () => {
    selectedFragment$.next({ ...marqueeFragment });
    selectedPage$.next({ id: 22, diaryId: 11 });
    selectedMarquee$.next({ id: 44, fragmentId: 33, pageId: 22 });
    commands = [];

    await TestBed.configureTestingModule({
      imports: [SourceActionsComponent, FragmentActionsComponent],
      providers: [
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        { provide: ModelContext, useValue: modelContext },
        FragmentActionsService
      ]
    }).compileComponents();
    TestBed.inject(FragmentActionsService).command$.subscribe(c => commands.push(c));
  });

  async function render<T>(type: new (...args: any[]) => T): Promise<ComponentFixture<T>> {
    const fixture = TestBed.createComponent(type);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  function button(fixture: ComponentFixture<unknown>, label: string): HTMLButtonElement | null {
    return fixture.nativeElement.querySelector(`[aria-label="${label}"]`);
  }

  describe('Source page actions', () => {
    it('shows add fragment and, for a fragment with a marquee, move/resize and delete marquee only', async () => {
      const fixture = await render(SourceActionsComponent);
      expect(button(fixture, 'Add fragment with default marquee')?.disabled).toBe(false);
      expect(button(fixture, 'Add marquee to selected fragment')).toBeNull();
      expect(button(fixture, 'Move or resize selected marquee')).not.toBeNull();
      expect(button(fixture, 'Delete marquee from selected fragment')).not.toBeNull();
    });

    it('0102: keeps Move/Delete when another marquee is selected but the fragment has its own', async () => {
      // A marquee click selects the marquee before the fragment; the buttons follow the fragment's own marquee.
      const ctx = modelContext as any;
      const original = ctx.selectedMarquee$;
      ctx.selectedMarquee$ = new BehaviorSubject<any>({ id: 99, fragmentId: 98, pageId: 22 });
      try {
        const fixture = await render(SourceActionsComponent);
        expect(button(fixture, 'Add marquee to selected fragment')).toBeNull();
        expect(button(fixture, 'Delete marquee from selected fragment')).not.toBeNull();
      } finally {
        ctx.selectedMarquee$ = original;
      }
    });

    it('shows only add marquee for an IMAGE fragment without a linked region', async () => {
      selectedFragment$.next({ ...marqueeFragment, marqueeId: null });
      selectedMarquee$.next(null);
      const fixture = await render(SourceActionsComponent);
      expect(button(fixture, 'Add marquee to selected fragment')).not.toBeNull();
      expect(button(fixture, 'Move or resize selected marquee')).toBeNull();
      expect(button(fixture, 'Delete marquee from selected fragment')).toBeNull();
    });

    it('hides the marquee actions when no fragment is selected', async () => {
      selectedFragment$.next(null);
      selectedMarquee$.next(null);
      const fixture = await render(SourceActionsComponent);
      expect(button(fixture, 'Add marquee to selected fragment')).toBeNull();
      expect(button(fixture, 'Move or resize selected marquee')).toBeNull();
      expect(button(fixture, 'Add fragment with default marquee')).not.toBeNull();
    });

    it('sends each action to the fragment page', async () => {
      const fixture = await render(SourceActionsComponent);
      button(fixture, 'Add fragment with default marquee')!.click();
      button(fixture, 'Move or resize selected marquee')!.click();
      button(fixture, 'Delete marquee from selected fragment')!.click();
      expect(commands.map(c => c.kind)).toEqual(['add', 'editMarquee', 'deleteMarquee']);
    });

    it('gives every action an accessible name and title', async () => {
      const fixture = await render(SourceActionsComponent);
      const buttons = Array.from(fixture.nativeElement.querySelectorAll('button')) as HTMLButtonElement[];
      expect(buttons.length).toBe(3);
      expect(buttons.every(b => !!b.getAttribute('aria-label') && !!b.getAttribute('title'))).toBe(true);
    });
  });

  describe('Fragment actions', () => {
    it('enables Add fragment only when diary/page/day context is authoritative', async () => {
      const fixture = await render(FragmentActionsComponent);
      const add = button(fixture, 'Add fragment')!;
      expect(add.disabled).toBe(false);

      selectedPage$.next({ id: 23, diaryId: 11 });
      await fixture.whenStable();
      fixture.detectChanges();
      expect(add.disabled).toBe(true);
    });

    it('marks Add fragment busy and disables it while its workflow is active', async () => {
      const fixture = await render(FragmentActionsComponent);
      const actionState = TestBed.inject(ImageFragmentActionStateService);
      const add = button(fixture, 'Add fragment')!;

      expect(actionState.tryBeginAddImageFragment()).toBe(true);
      await fixture.whenStable();
      fixture.detectChanges();
      expect(add.disabled).toBe(true);
      expect(add.getAttribute('aria-busy')).toBe('true');
      expect(add.title).toContain('Adding fragment');

      actionState.endAddImageFragment();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(add.getAttribute('aria-busy')).toBeNull();
    });

    it('sends delete and Add fragment to the fragment page', async () => {
      const fixture = await render(FragmentActionsComponent);
      button(fixture, 'Add fragment')!.click();
      button(fixture, 'Delete selected fragment')!.click();
      expect(commands.map(c => c.kind)).toEqual(['addFragment', 'delete']);
    });
  });
});
