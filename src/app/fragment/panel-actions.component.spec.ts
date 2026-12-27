import { ChangeDetectionStrategy, Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient, withXhr } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { BehaviorSubject } from 'rxjs';

import { DragMode, ModelContext } from '../model/model-context';
import { FragmentActionsService, FragmentCommand } from './fragment-actions.service';
import { ImageFragmentActionStateService } from './image-fragment-action-state.service';
import { FragmentActionsComponent, SourceActionsComponent } from './panel-actions.component';
import { AccessTokenService } from '../user/token/accessTokenService';

// 0085-FEAT E5: the page actions moved from the page header onto the panels.
// 0102-DEF: the source toolbar's six slots; actions that cannot apply are hidden.
describe('Panel actions (0085 E5, 0102)', () => {
  const marqueeFragment = {
    id: 33, pageId: 22, marqueeId: 44,
    year: 1830, month: 2, day: 3, sequence: 1000
  };
  const selectedFragment$ = new BehaviorSubject<any>(marqueeFragment);
  const selectedPage$ = new BehaviorSubject<any>({ id: 22, diaryId: 11 });
  const selectedMarquee$ = new BehaviorSubject<any>({ id: 44, fragmentId: 33, pageId: 22 });
  const selectedFragmentMarquee$ = new BehaviorSubject<any>({ id: 44, fragmentId: 33, pageId: 22 });
  const hasSelectedFragment$ = new BehaviorSubject(true);
  const dragMode$ = new BehaviorSubject<DragMode>('image');
  const modelContext = {
    hasSelectedPage$: new BehaviorSubject(true),
    hasSelectedFragment$,
    selectedDiary$: new BehaviorSubject<any>({ id: 11, version: 0, sequence: 1, name: 'diary-1830' }),
    selectedPage$,
    selectedFragment$,
    selectedMarquee$,
    selectedFragmentMarquee$,
    dragMode$,
    get dragMode() { return dragMode$.value; },
    cycleDragMode: vi.fn().mockName('cycleDragMode')
  };
  // 0104-CHG: the signed-in identity, for the fragment's lock.
  const accessTokens = {
    userId$: new BehaviorSubject<number | null>(7),
    mySessionId$: new BehaviorSubject<string | null>('session-mine'),
    get userId() { return this.userId$.value; },
    get sessionId() { return this.mySessionId$.value; }
  };
  const lock = (userId: number, sessionId: string) =>
    ({ lockUserId: userId, lockUserName: 'u', lockKnownAs: 'U', lockTimeStamp: 1, lockSessionId: sessionId });
  let commands: FragmentCommand[];

  beforeEach(async () => {
    selectedFragment$.next({ ...marqueeFragment });
    selectedPage$.next({ id: 22, diaryId: 11 });
    selectedMarquee$.next({ id: 44, fragmentId: 33, pageId: 22 });
    selectedFragmentMarquee$.next({ id: 44, fragmentId: 33, pageId: 22 });
    hasSelectedFragment$.next(true);
    dragMode$.next('image');
    modelContext.cycleDragMode.mockClear();
    commands = [];

    await TestBed.configureTestingModule({
      imports: [SourceActionsComponent, FragmentActionsComponent, SourceHostComponent],
      providers: [
        provideHttpClient(withXhr()),
        provideHttpClientTesting(),
        { provide: ModelContext, useValue: modelContext },
        { provide: AccessTokenService, useValue: accessTokens },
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

  async function refresh(fixture: ComponentFixture<unknown>): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function button(fixture: ComponentFixture<unknown>, label: string): HTMLButtonElement | null {
    return fixture.nativeElement.querySelector(`[aria-label="${label}"]`);
  }

  function modeButton(fixture: ComponentFixture<unknown>): HTMLButtonElement | null {
    return fixture.nativeElement.querySelector('button.mode');
  }

  describe('Source toolbar', () => {
    it('shows Add fragment, Remove marquee, the mode and the view buttons for a fragment with a marquee', async () => {
      const fixture = await render(SourceHostComponent);
      expect(button(fixture, 'Add fragment')?.disabled).toBe(false);
      expect(button(fixture, 'Add marquee')).toBeNull();
      expect(button(fixture, 'Remove marquee')).not.toBeNull();
      expect(modeButton(fixture)?.textContent).toContain('Image');
      expect(button(fixture, 'Fit page')).not.toBeNull();
      expect(button(fixture, 'Fit selection')).not.toBeNull();
      expect(button(fixture, 'All marquees')?.getAttribute('aria-pressed')).toBe('false');
    });

    it('shows Add marquee in the same slot for a fragment without one', async () => {
      selectedFragmentMarquee$.next(null);
      const fixture = await render(SourceHostComponent);
      expect(button(fixture, 'Add marquee')).not.toBeNull();
      expect(button(fixture, 'Remove marquee')).toBeNull();
      const slot = fixture.nativeElement.querySelector('.slot') as HTMLElement;
      expect(slot.contains(button(fixture, 'Add marquee'))).toBe(true);
    });

    it('keeps Remove marquee when another marquee is selected but the fragment has its own (0102)', async () => {
      selectedMarquee$.next({ id: 99, fragmentId: 98, pageId: 22 });
      const fixture = await render(SourceHostComponent);
      expect(button(fixture, 'Add marquee')).toBeNull();
      expect(button(fixture, 'Remove marquee')).not.toBeNull();
    });

    it('hides the marquee actions without a selected fragment', async () => {
      selectedFragment$.next(null);
      selectedFragmentMarquee$.next(null);
      const fixture = await render(SourceHostComponent);
      expect(button(fixture, 'Add marquee')).toBeNull();
      expect(button(fixture, 'Remove marquee')).toBeNull();
      expect(button(fixture, 'Add fragment')).not.toBeNull();
    });

    it('hides the image-dependent buttons without a scan, and Fit selection / All marquees when not applicable', async () => {
      const fixture = await render(SourceHostComponent);
      fixture.componentInstance.hasImage = false;
      fixture.componentInstance.canFitSelection = false;
      fixture.componentInstance.canToggleMarquees = false;
      await refresh(fixture);
      expect(modeButton(fixture)).toBeNull();
      expect(button(fixture, 'Fit page')).toBeNull();
      expect(button(fixture, 'Fit selection')).toBeNull();
      expect(button(fixture, 'All marquees')).toBeNull();
    });

    it('disables Add fragment and marks it busy only while an add is in flight', async () => {
      const fixture = await render(SourceHostComponent);
      const actionState = TestBed.inject(ImageFragmentActionStateService);
      expect(actionState.tryBeginAddImageFragment()).toBe(true);
      await refresh(fixture);
      const add = button(fixture, 'Add fragment')!;
      expect(add.disabled).toBe(true);
      expect(add.getAttribute('aria-busy')).toBe('true');
      actionState.endAddImageFragment();
      await refresh(fixture);
      expect(button(fixture, 'Add fragment')!.disabled).toBe(false);
    });

    it('shows the current drag mode and cycles it, offering Marquee only with a marquee', async () => {
      const fixture = await render(SourceHostComponent);
      expect(modeButton(fixture)?.getAttribute('aria-label')).toBe('Drag mode: Image. Change drag mode');
      modeButton(fixture)!.click();
      expect(modelContext.cycleDragMode).toHaveBeenCalledExactlyOnceWith(true);

      dragMode$.next('marquee');
      await refresh(fixture);
      expect(modeButton(fixture)?.classList.contains('mode-marquee')).toBe(true);

      selectedFragmentMarquee$.next(null);
      dragMode$.next('swipe');
      await refresh(fixture);
      expect(modeButton(fixture)?.textContent).toContain('Swipe');
      modeButton(fixture)!.click();
      expect(modelContext.cycleDragMode).toHaveBeenLastCalledWith(false);
    });

    it('shows Marquee while the modifier key is held, if the fragment has a marquee', async () => {
      const fixture = await render(SourceHostComponent);
      const actions = fixture.debugElement.children[0].children
        .map(c => c.componentInstance).find(c => c instanceof SourceActionsComponent) as SourceActionsComponent;
      actions.modifierHeld = true;
      await refresh(fixture);
      expect(modeButton(fixture)?.textContent).toContain('Marquee');
      actions.modifierHeld = false;
      await refresh(fixture);
      expect(modeButton(fixture)?.textContent).toContain('Image');
    });

    it('hides the marquee actions while another session holds the fragment lock (0104)', async () => {
      selectedFragment$.next({ ...marqueeFragment, lock: lock(8, 'session-other') });
      const fixture = await render(SourceHostComponent);
      expect(button(fixture, 'Remove marquee')).toBeNull();
      expect(button(fixture, 'Add fragment')).not.toBeNull();

      // Another window of the same user is another session.
      selectedFragment$.next({ ...marqueeFragment, lock: lock(7, 'session-other-window') });
      await refresh(fixture);
      expect(button(fixture, 'Remove marquee')).toBeNull();

      selectedFragmentMarquee$.next(null);
      await refresh(fixture);
      expect(button(fixture, 'Add marquee')).toBeNull();

      // Free again (the Responder publishes the fragment unlocked): offered again.
      selectedFragment$.next({ ...marqueeFragment, lock: null });
      await refresh(fixture);
      expect(button(fixture, 'Add marquee')).not.toBeNull();
    });

    it('offers the marquee actions when this session holds the lock (0104)', async () => {
      selectedFragment$.next({ ...marqueeFragment, lock: lock(7, 'session-mine') });
      const fixture = await render(SourceHostComponent);
      expect(button(fixture, 'Remove marquee')).not.toBeNull();
    });

    it('shows a chosen Marquee mode as Image while another session holds the lock (0104)', async () => {
      dragMode$.next('marquee');
      selectedFragment$.next({ ...marqueeFragment, lock: lock(8, 'session-other') });
      const fixture = await render(SourceHostComponent);
      expect(modeButton(fixture)?.textContent).toContain('Image');
      modeButton(fixture)!.click();
      expect(modelContext.cycleDragMode).toHaveBeenLastCalledWith(false);

      selectedFragment$.next({ ...marqueeFragment, lock: null });
      await refresh(fixture);
      expect(modeButton(fixture)?.textContent).toContain('Marquee');
    });

    it('sends the actions and view events', async () => {
      const fixture = await render(SourceHostComponent);
      button(fixture, 'Add fragment')!.click();
      button(fixture, 'Remove marquee')!.click();
      button(fixture, 'Fit page')!.click();
      button(fixture, 'Fit selection')!.click();
      button(fixture, 'All marquees')!.click();
      expect(commands.map(c => c.kind)).toEqual(['add', 'deleteMarquee']);
      expect(fixture.componentInstance.events).toEqual(['fitPage', 'fitSelection', 'toggleMarquees']);
    });

    it('gives every button an accessible name and a title', async () => {
      const fixture = await render(SourceHostComponent);
      const buttons = Array.from(fixture.nativeElement.querySelectorAll('button')) as HTMLButtonElement[];
      expect(buttons.length).toBe(6);
      expect(buttons.every(b => !!b.getAttribute('aria-label') && !!b.getAttribute('title'))).toBe(true);
    });
  });

  describe('Fragment actions', () => {
    it('shows Delete only with a selected fragment, and no Add fragment (merged into the source toolbar)', async () => {
      const fixture = await render(FragmentActionsComponent);
      expect(button(fixture, 'Add fragment')).toBeNull();
      expect(button(fixture, 'Delete selected fragment')).not.toBeNull();

      hasSelectedFragment$.next(false);
      await refresh(fixture);
      expect(button(fixture, 'Delete selected fragment')).toBeNull();
    });

    it('sends delete to the fragment page', async () => {
      const fixture = await render(FragmentActionsComponent);
      button(fixture, 'Delete selected fragment')!.click();
      expect(commands.map(c => c.kind)).toEqual(['delete']);
    });
  });
});

// Eager, like the Editor's components (0096 kept the pre-v22 default): in an OnPush host a property change on the
// toolbar would not be re-rendered by fixture.detectChanges().
@Component({
  standalone: true,
  imports: [SourceActionsComponent],
  changeDetection: ChangeDetectionStrategy.Eager,
  template: `
    <div>
      <app-source-actions [hasImage]="hasImage" [canFitSelection]="canFitSelection"
        [canToggleMarquees]="canToggleMarquees" [allMarquees]="false"
        (fitPage)="events.push('fitPage')" (fitSelection)="events.push('fitSelection')"
        (toggleMarquees)="events.push('toggleMarquees')"></app-source-actions>
    </div>
  `
})
class SourceHostComponent {
  hasImage = true;
  canFitSelection = true;
  canToggleMarquees = true;
  events: string[] = [];
}
