import { Subject, BehaviorSubject, of, throwError } from 'rxjs';
import { ApplicationRef, Component, ElementRef, EnvironmentInjector, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ImageViewerComponent } from './image-viewer/image-viewer.component';
import { TextPanelComponent } from './text-panel/text-panel.component';
import { DayviewComponent } from '../dayview/dayview.component';

import { FragmentComponent } from './fragment.component';
import { AddFragmentRequest, Fragment } from '../model/fragment';
import { RpcError } from '../mqtt/rpc.service';
import { ImageFragmentActionStateService } from './image-fragment-action-state.service';

describe('FragmentComponent responsive layout', () => {
  function createComponent(): FragmentComponent {
    return new FragmentComponent(
      { snapshot: { paramMap: { get: () => null } } } as any,
      { navigate: vi.fn().mockName('navigate') } as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      {} as any
    );
  }

  it('uses a side-by-side editor on wide viewports', () => {
    const config = (createComponent() as any).createLayoutConfig(false);

    expect(config.root.type).toBe('row');
    expect(config.root.content[0].componentType).toBe('ImageViewer');
    expect(config.root.content[1].type).toBe('stack');
  });

  it('shows one panel at a time with a touch-sized tab bar on narrow viewports (0085 E1)', () => {
    const config = (createComponent() as any).createLayoutConfig(true);

    expect(config.root.type).toBe('stack');
    expect(config.root.content.map((c: any) => c.componentType)).toEqual(['ImageViewer', 'TextPanel', 'Dayview']);
    expect(config.root.content.map((c: any) => c.title)).toEqual(['Source', 'Entry', 'Day']);
    expect(config.root.activeItemIndex).toBe(0);
    expect(config.dimensions.headerHeight).toBe(44);
    expect(config.settings.reorderEnabled).toBe(false);
  });
});

/**
 * 0085-FEAT: crossing the 56rem breakpoint while editing.
 * The real panels are replaced by stubs (they need the MQTT model); the stub stands in for
 * the panel instance that owns the unsaved Quill text, the lock and its refresh timer.
 * Step 1 baseline (2026-12-22, Editor 37f95df): crossing destroyed every panel, so a
 * TextPanel's ngOnDestroy ran (stops the lock refresh, releases the lock) and its draft was
 * lost. Step 3: the same instances are re-hosted, and destroyed only with the page.
 */
@Component({ selector: 'app-panel-stub', standalone: true, changeDetection: ChangeDetectionStrategy.Eager,
 template: '<p>stub</p>' })
class PanelStubComponent implements OnDestroy {
  static created: PanelStubComponent[] = [];
  kind = '';
  draft: string | null = null;
  destroyed = false;
  constructor() { PanelStubComponent.created.push(this); }
  ngOnDestroy(): void { this.destroyed = true; }
}

describe('FragmentComponent crossing the editor breakpoint (0085)', () => {
  let host: HTMLDivElement;
  let query: { matches: boolean; listeners: Array<() => void> ; };
  let heightQuery: { matches: boolean; listeners: Array<() => void> ; };
  let component: FragmentComponent;

  const kindOf = (type: unknown): string =>
    type === ImageViewerComponent ? 'ImageViewer'
      : type === TextPanelComponent ? 'TextPanel'
        : type === DayviewComponent ? 'Dayview' : 'unknown';

  const live = (kind: string) => PanelStubComponent.created.filter(p => p.kind === kind && !p.destroyed);

  function cross(toNarrow: boolean): void {
    query.matches = toNarrow;
    query.listeners.forEach(listener => listener());
  }

  beforeEach(() => {
    PanelStubComponent.created = [];
    host = document.createElement('div');
    host.style.width = '800px';
    host.style.height = '600px';
    document.body.appendChild(host);

    query = { matches: false, listeners: [] };
    heightQuery = { matches: false, listeners: [] };
    const fake = (q: { matches: boolean; listeners: Array<() => void> ; }, media: string) => ({
      get matches() { return q.matches; },
      media,
      addEventListener: (_: string, listener: () => void) => q.listeners.push(listener),
      removeEventListener: (_: string, listener: () => void) => {
        q.listeners = q.listeners.filter(l => l !== listener);
      }
    } as unknown as MediaQueryList);
    vi.spyOn(window, 'matchMedia').mockImplementation((media: string) =>
      media.includes('max-height') ? fake(heightQuery, media) : fake(query, media));

    component = new FragmentComponent(
      { snapshot: { paramMap: { get: () => null } } } as any,
      { navigate: vi.fn().mockName('navigate') } as any,
      TestBed.inject(ApplicationRef),
      TestBed.inject(EnvironmentInjector),
      { setSwipeAvailable: vi.fn().mockName('setSwipeAvailable') } as any, {} as any, {} as any, {} as any, {} as any, {} as any
    );
    component.layoutContainer = new ElementRef(host);

    const bind = (component as any).bindComponent.bind(component);
    vi.spyOn(component as any, 'bindComponent').mockImplementation((container: any, type: unknown) => {
      const before = PanelStubComponent.created.length;
      bind(container, PanelStubComponent);
      if (PanelStubComponent.created.length > before) {
        PanelStubComponent.created[PanelStubComponent.created.length - 1].kind = kindOf(type);
      }
    });
  });

  afterEach(() => {
    if (!destroyed) component.ngOnDestroy();
    host.remove();
  });

  let destroyed = false;
  beforeEach(() => { destroyed = false; });

  it('creates one of each panel in the wide arrangement', () => {
    component.ngAfterViewInit();

    expect(live('ImageViewer').length).toBe(1);
    expect(live('TextPanel').length).toBe(1);
    expect(live('Dayview').length).toBe(1);
    expect(PanelStubComponent.created.length).toBe(3);
  });

  it('keeps every panel, and the unsaved draft, when the width crosses to narrow and back', () => {
    component.ngAfterViewInit();
    const wideText = live('TextPanel')[0];
    wideText.draft = '<p>unsaved</p>';

    cross(true);

    expect(PanelStubComponent.created.length, 'no panel re-created').toBe(3);
    expect(PanelStubComponent.created.some(p => p.destroyed), 'no panel destroyed').toBe(false);
    expect(live('TextPanel')).toEqual([wideText]);
    expect(wideText.draft).toBe('<p>unsaved</p>');
    expect(host.querySelectorAll('app-panel-stub').length, 'all panels hosted in the narrow arrangement').toBe(3);

    cross(false);

    expect(PanelStubComponent.created.length).toBe(3);
    expect(live('TextPanel')).toEqual([wideText]);
    expect(wideText.draft).toBe('<p>unsaved</p>');
    expect(host.querySelectorAll('app-panel-stub').length).toBe(3);
  });

  function activePanel(): string {
    return String((component as any).layout.rootItem.getActiveComponentItem().componentType);
  }

  function swipe(dx: number, dy = 0): void {
    const header = host.querySelector('.lm_header') as HTMLElement;
    const opts = (x: number, y: number) => ({ bubbles: true, clientX: x, clientY: y, pointerId: 1 });
    header.dispatchEvent(new PointerEvent('pointerdown', opts(300, 20)));
    header.dispatchEvent(new PointerEvent('pointerup', opts(300 + dx, 20 + dy)));
  }

  it('changes panel with a horizontal swipe on the tab bar in the narrow pager (0085 D3)', () => {
    component.ngAfterViewInit();
    cross(true);
    expect(activePanel()).toBe('ImageViewer');

    swipe(-120);
    expect(activePanel()).toBe('TextPanel');
    swipe(-120);
    expect(activePanel()).toBe('Dayview');
    swipe(-120);
    expect(activePanel(), 'no wrap past the last panel').toBe('Dayview');
    swipe(120);
    expect(activePanel()).toBe('TextPanel');
    swipe(-20);
    expect(activePanel(), 'short movement is a tap').toBe('TextPanel');
    swipe(-80, 120);
    expect(activePanel(), 'mostly vertical movement is ignored').toBe('TextPanel');
  });

  function shorten(short: boolean): void {
    heightQuery.matches = short;
    heightQuery.listeners.forEach(listener => listener());
  }

  function swipeOn(element: Element, dx: number, dy = 0): void {
    const opts = (x: number, y: number) => ({ bubbles: true, clientX: x, clientY: y, pointerId: 1 });
    element.dispatchEvent(new PointerEvent('pointerdown', opts(300, 100)));
    element.dispatchEvent(new PointerEvent('pointerup', opts(300 + dx, 100 + dy)));
  }

  it('on a short narrow screen hides the tab bar, shows dots and changes panel by swiping on it (0085)', () => {
    component.ngAfterViewInit();
    cross(true);
    shorten(true);

    expect(component.layoutMode).toBe('compact');
    const tabBarShown = () => {
      const header = host.querySelector('.lm_header') as HTMLElement | null;
      return !!header && header.style.display !== 'none';
    };
    expect(tabBarShown(), 'no tab bar').toBe(false);
    expect(PanelStubComponent.created.length, 'same panels re-hosted').toBe(3);
    expect(activePanel()).toBe('ImageViewer');

    const visibleStub = () => Array.from(host.querySelectorAll('app-panel-stub p'))
      .find(p => (p as HTMLElement).offsetParent !== null) ?? host.querySelector('app-panel-stub p')!;
    swipeOn(visibleStub(), -120);
    expect(activePanel()).toBe('TextPanel');
    expect(component.narrowPanelIndex).toBe(1);

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    visibleStub().appendChild(svg);
    swipeOn(svg, -120);
    expect(activePanel(), 'a swipe on the image is not a panel change').toBe('TextPanel');

    shorten(false);
    expect(component.layoutMode).toBe('narrow');
    expect(tabBarShown(), 'tab bar back').toBe(true);
    expect(activePanel()).toBe('TextPanel');
  });

  it('changes panel with a swipe on the panel itself in the narrow pager, but not on controls (0085)', () => {
    component.ngAfterViewInit();
    cross(true);
    const stubBody = () => host.querySelector('app-panel-stub p') as HTMLElement;
    const touch = (element: Element, dx: number) => {
      const opts = (x: number) => ({ bubbles: true, clientX: x, clientY: 100, pointerId: 7, pointerType: 'touch' });
      element.dispatchEvent(new PointerEvent('pointerdown', opts(300)));
      element.dispatchEvent(new PointerEvent('pointerup', opts(300 + dx)));
    };

    touch(stubBody(), -120);
    expect(activePanel(), 'swipe on the panel body').toBe('TextPanel');

    // A scrolling panel (the Day reader) must not hand a sideways swipe to the browser: the
    // container is marked as the pager, which the component styles turn into touch-action: pan-y
    // on everything in the panels. (The component is built without its styles here, so the
    // class is checked, not the computed style.)
    expect(host.classList.contains('in-pager'), 'pager class').toBe(true);
    expect(host.classList.contains('is-compact')).toBe(false);

    const button = document.createElement('button');
    stubBody().appendChild(button);
    touch(button, -120);
    expect(activePanel(), 'a drag that starts on a button is not a swipe').toBe('TextPanel');

    const text = document.createElement('div');
    text.className = 'ql-editor';
    stubBody().appendChild(text);
    touch(text, -120);
    expect(activePanel(), 'a finger may swipe across the text').toBe('Dayview');
    text.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 300, clientY: 100, pointerId: 1, pointerType: 'mouse' }));
    text.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 420, clientY: 100, pointerId: 1, pointerType: 'mouse' }));
    expect(activePanel(), 'a mouse drag on text selects; it is not a swipe').toBe('Dayview');
  });

  it('changes panel with a swipe on the source image only in Swipe mode (0085, 0102)', () => {
    component.ngAfterViewInit();
    cross(true);
    const viewer = document.createElement('app-image-viewer');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    viewer.appendChild(svg);
    (host.querySelector('app-panel-stub p') as HTMLElement).appendChild(viewer);

    swipeOn(svg, -120);
    expect(activePanel(), 'Image or Marquee mode: a drag does not change panel').toBe('ImageViewer');

    viewer.setAttribute('data-swipe', 'true');
    swipeOn(svg, -120);
    expect(activePanel(), 'Swipe mode: a swipe changes panel').toBe('TextPanel');
  });

  it('uses no tab bar in the compact layout configuration (0085)', () => {
    const config = (component as any).createLayoutConfig(true, true);
    expect(config.root.type).toBe('stack');
    expect(config.settings.hasHeaders).toBe(false);
    expect(config.dimensions.headerHeight).toBe(0);
  });

  it('returns to the same panel after going wide and narrow again (0085 E1)', () => {
    component.ngAfterViewInit();
    cross(true);
    swipe(-120);
    expect(activePanel()).toBe('TextPanel');

    cross(false);
    cross(true);
    expect(activePanel()).toBe('TextPanel');
    expect(PanelStubComponent.created.length).toBe(3);
  });

  it('destroys each panel once when the page is destroyed after crossing', () => {
    component.ngAfterViewInit();
    cross(true);

    component.ngOnDestroy();
    destroyed = true;

    expect(PanelStubComponent.created.length).toBe(3);
    expect(PanelStubComponent.created.every(p => p.destroyed)).toBe(true);
  });

  it('keeps the panels when a change event does not cross the breakpoint', () => {
    component.ngAfterViewInit();
    const text = live('TextPanel')[0];

    cross(false);

    expect(text.destroyed).toBe(false);
    expect(PanelStubComponent.created.length).toBe(3);
  });
});

describe('FragmentComponent panel actions (0085 E5)', () => {
  it('performs each command sent from the panels', async () => {
    const component = new FragmentComponent(
      { snapshot: { paramMap: { get: () => null } } } as any,
      { navigate: vi.fn().mockName('navigate') } as any,
      {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any
    );
    const methods = [
      'onDeleteButtonClick', 'onAddFragmentClick', 'onCreateMarqueeClick',
      'onDeleteMarqueeClick', 'onSelectImageForFragmentClick',
      'onClearImageForFragmentClick', 'onSetImageLinkClick', 'onClearImageLinkClick', 'onShowOnSourcePageClick'
    ];
    const spies = Object.fromEntries(methods.map(m => [m, vi.spyOn(component as any, m).mockResolvedValue(undefined)]));
    const run = (command: any) => (component as any).runCommand(command);

    await run({ kind: 'add' });
    await run({ kind: 'delete' });
    await run({ kind: 'createMarquee' });
    await run({ kind: 'deleteMarquee' });
    await run({ kind: 'selectImage' });
    await run({ kind: 'clearImage' });
    await run({ kind: 'setImageLink', url: 'https://example.test/' });
    await run({ kind: 'clearImageLink' });
    await run({ kind: 'showOnSourcePage' });

    for (const m of methods) expect(spies[m], m).toHaveBeenCalledTimes(1);
    expect(spies['onSetImageLinkClick']).toHaveBeenCalledWith('https://example.test/');
  });
});

describe('FragmentComponent previous/next fragment and page (0085)', () => {
  it('asks the Responder for the neighbouring fragments and goes to them, on their own page and diary', () => {
    const selected = new BehaviorSubject<any>({ id: 7, pageId: 3, year: 1830, month: 2, day: 1, sequence: 1 });
    const params = new BehaviorSubject<any>({ get: (k: string) => ({ diaryId: '1', pageId: '3', fragmentId: '7' } as any)[k] ?? null });
    const router = { navigate: vi.fn().mockName('navigate').mockResolvedValue(true) };
    const rpc = {
      getAdjacentFragment$: vi.fn().mockName('getAdjacentFragment$').mockImplementation((_id: number, direction: string) =>
        of(direction === 'next'
          ? { id: 9, pageId: 4, diaryId: 1, year: 1830, month: 2, day: 2 }
          : null))
    };
    const modelContext = {
      selectedFragment$: selected,
      pages$: of([{ id: 3, sequence: 1 }, { id: 4, sequence: 2 }]),
      setDiaryId: () => {}, setPageId: () => {}, setFragmentId: () => {}, setMarqueeId: () => {},
      getLivePage$: () => of(null)
    };
    const component = new FragmentComponent(
      { paramMap: params, snapshot: { paramMap: { get: () => null } } } as any,
      router as any,
      {} as any, {} as any, modelContext as any, {} as any, rpc as any, {} as any, {} as any, {} as any
    );

    component.ngOnInit();

    expect(rpc.getAdjacentFragment$).toHaveBeenCalledWith(7, 'previous');
    expect(rpc.getAdjacentFragment$).toHaveBeenCalledWith(7, 'next');
    expect(component.previousFragment).toBeNull();
    expect(component.nextFragment?.id).toBe(9);
    expect(component.hasPreviousPage, 'first page').toBe(false);
    expect(component.hasNextPage).toBe(true);

    component.onNextFragmentPressed();
    expect(router.navigate).toHaveBeenCalledWith(['/diary', 1, 4, 9]);

    component.onPreviousFragmentPressed();
    expect(router.navigate).toHaveBeenCalledTimes(1);
    component.ngOnDestroy();
  });
});

describe('FragmentComponent Add fragment workflow (0093-CHG, merged in 0102-DEF)', () => {
  const sourceFragment: Fragment = {
    id: 33,
    pageId: 22,
    imageId: null,
    marqueeId: 44,
    year: 1830,
    month: 2,
    day: 3,
    sequence: 1000,
    version: 7,
    text: 'Source'
  };

  const followingFragment: Fragment = {
    ...sourceFragment,
    id: 34,
    imageId: 102,
    marqueeId: null,
    sequence: 2000
  };

  const createdFragment: Fragment = {
    id: 84,
    pageId: 22,
    imageId: null,
    marqueeId: 45,
    year: 1830,
    month: 2,
    day: 3,
    sequence: 1500,
    version: 0,
    text: ''
  };

  function createHarness() {
    const selectedFragment$ = new BehaviorSubject<Fragment | null>({ ...sourceFragment });
    const selectedPage$ = new BehaviorSubject<any>({
      id: 22, diaryId: 11, name: 'page-1', extension: '.jpg', width: 1000, height: 1500, sequence: 1, version: 0
    });
    const selectedDiary$ = new BehaviorSubject<any>({ id: 11, version: 0, sequence: 1, name: 'diary-1830' });
    const fragments$ = new BehaviorSubject<Fragment[]>([{ ...sourceFragment }, { ...followingFragment }]);
    const closed$ = new Subject<any>();

    const modelContext = {
      selectedFragment$,
      selectedPage$,
      selectedDiary$,
      fragments$,
      setPageId: vi.fn().mockName('setPageId'),
      setFragmentId: vi.fn().mockName('setFragmentId'),
      setMarqueeId: vi.fn().mockName('setMarqueeId')
    };
    const dialog = {
      open: vi.fn().mockName('open').mockReturnValue({ closed: closed$.asObservable() })
    };
    const rpcService = {
      addFragment$: vi.fn().mockName('addFragment$').mockReturnValue(of({ ...createdFragment }))
    };
    const alertService = {
      info: vi.fn().mockName('info'),
      warning: vi.fn().mockName('warning'),
      error: vi.fn().mockName('error')
    };
    const router = {
      navigate: vi.fn().mockName('navigate').mockResolvedValue(true)
    };
    const fragmentLockService = {
      lockFragmentForEdit: vi.fn().mockName('lockFragmentForEdit'),
      unlockFragmentAfterFailedEdit: vi.fn().mockName('unlockFragmentAfterFailedEdit')
    };
    const imageFragmentActionState = new ImageFragmentActionStateService(modelContext as any);

    const component = new FragmentComponent(
      { snapshot: { paramMap: { get: () => null } } } as any,
      router as any,
      {} as any,
      {} as any,
      modelContext as any,
      dialog as any,
      rpcService as any,
      alertService as any,
      fragmentLockService as any,
      imageFragmentActionState
    );

    return {
      component,
      selectedFragment$,
      selectedPage$,
      selectedDiary$,
      fragments$,
      closed$,
      modelContext,
      dialog,
      rpcService,
      alertService,
      router,
      fragmentLockService,
      imageFragmentActionState
    };
  }

  it('creates a fragment with a default Marquee after the selected fragment and navigates to the reply', async () => {
    const h = createHarness();
    await h.component.onAddFragmentClick();

    expect(h.dialog.open).not.toHaveBeenCalled();
    expect(h.rpcService.addFragment$).toHaveBeenCalledTimes(1);
    const request = vi.mocked(h.rpcService.addFragment$).mock.lastCall![0] as AddFragmentRequest;
    expect(JSON.parse(JSON.stringify(request))).toEqual({
      pageId: 22, year: 1830, month: 2, day: 3, sequence: 1500, text: '',
      x: 200, y: 300, width: 600, height: 900
    });
    expect(h.fragmentLockService.lockFragmentForEdit).not.toHaveBeenCalled();
    expect(h.modelContext.setPageId).toHaveBeenCalledExactlyOnceWith(22);
    expect(h.modelContext.setFragmentId).toHaveBeenCalledExactlyOnceWith(84);
    expect(h.modelContext.setMarqueeId).toHaveBeenCalledExactlyOnceWith(45);
    expect(h.router.navigate).toHaveBeenCalledExactlyOnceWith(['/diary', 11, 22, 84]);
    expect(h.alertService.info).toHaveBeenCalledWith('Fragment 84 added');
  });

  it('without a selected fragment, creates it dated 0/0/0 (the date field then shows it as invalid)', async () => {
    const h = createHarness();
    h.selectedFragment$.next(null);
    h.fragments$.next([]);
    await h.component.onAddFragmentClick();
    const request = vi.mocked(h.rpcService.addFragment$).mock.lastCall![0] as AddFragmentRequest;
    expect(JSON.parse(JSON.stringify(request))).toEqual({
      pageId: 22, year: 0, month: 0, day: 0, sequence: 1000, text: '',
      x: 200, y: 300, width: 600, height: 900
    });
  });

  it('reports an incomplete reply (no marquee) without selecting anything', async () => {
    const h = createHarness();
    h.rpcService.addFragment$.mockReturnValue(of({ ...createdFragment, marqueeId: null }));
    await h.component.onAddFragmentClick();
    expect(h.alertService.error).toHaveBeenCalledWith(
      'The fragment may have been created, but the reply was incomplete. Refresh before attempting another creation.'
    );
    expect(h.modelContext.setFragmentId).not.toHaveBeenCalled();
  });

  it('suppresses a duplicate Add fragment click while the RPC is in flight', async () => {
    const h = createHarness();
    const reply$ = new Subject<Fragment>();
    h.rpcService.addFragment$.mockReturnValue(reply$.asObservable());
    const first = h.component.onAddFragmentClick();
    for (let i = 0; i < 4 && !(vi.mocked(h.rpcService.addFragment$).mock.calls.length > 0); i++) await Promise.resolve();
    await h.component.onAddFragmentClick();
    expect(h.rpcService.addFragment$).toHaveBeenCalledTimes(1);
    reply$.next({ ...createdFragment });
    reply$.complete();
    await first;
  });

  it('warns and sends nothing without a valid page', async () => {
    const h = createHarness();
    h.selectedPage$.next(null);
    await h.component.onAddFragmentClick();
    expect(h.rpcService.addFragment$).not.toHaveBeenCalled();
    expect(h.alertService.warning).toHaveBeenCalledWith('Select a page before adding a fragment.');
  });

  it('distinguishes authentication failure from a disabled authoring gate', async () => {
    const h = createHarness();
    h.rpcService.addFragment$.mockReturnValue(throwError(() => new RpcError(401, 'Unauthorized')));
    await h.component.onAddFragmentClick();
    expect(h.alertService.error).toHaveBeenCalledWith(
      'Your sign-in is no longer valid. Sign in again before adding a fragment.'
    );
  });

  it('surfaces a specific authoring-disabled message for responder 403 without retrying', async () => {
    const h = createHarness();
    h.rpcService.addFragment$.mockReturnValue(throwError(() => new RpcError(403, 'Fragment writes disabled')));
    await h.component.onAddFragmentClick();
    expect(h.rpcService.addFragment$).toHaveBeenCalledTimes(1);
    expect(h.alertService.error).toHaveBeenCalledWith('Fragment authoring is disabled in this environment.');
  });

  it('does not automatically retry an ambiguous creation failure', async () => {
    const h = createHarness();
    h.rpcService.addFragment$.mockReturnValue(throwError(() => new RpcError(500, 'Synthetic publication failure')));
    await h.component.onAddFragmentClick();
    expect(h.rpcService.addFragment$).toHaveBeenCalledTimes(1);
    expect(h.alertService.error).toHaveBeenCalledWith(
      'Could not confirm whether the fragment was created. Refresh before retrying.'
    );
  });
});

describe('FragmentComponent Remove marquee (0102-DEF)', () => {
  function harness(answer: boolean) {
    const fragment = { id: 33, pageId: 22, marqueeId: 44, year: 1830, month: 2, day: 3, sequence: 1000, version: 1 };
    const modelContext = {
      selectedFragment$: new BehaviorSubject<any>(fragment),
      selectedPage$: new BehaviorSubject<any>({ id: 22, diaryId: 11 }),
      selectedDiary$: new BehaviorSubject<any>({ id: 11 }),
      selectedFragmentMarquee$: new BehaviorSubject<any>({ id: 44, fragmentId: 33, pageId: 22, version: 2 })
    };
    const dialog = { open: vi.fn().mockName('open').mockReturnValue({ closed: of(answer) }) };
    const fragmentLockService = {
      lockFragmentForEdit: vi.fn().mockName('lockFragmentForEdit').mockResolvedValue(false),
      unlockFragmentAfterFailedEdit: vi.fn().mockName('unlockFragmentAfterFailedEdit')
    };
    const component = new FragmentComponent(
      { snapshot: { paramMap: { get: () => null } } } as any,
      { navigate: vi.fn().mockName('navigate') } as any,
      {} as any, {} as any,
      modelContext as any,
      dialog as any,
      { deleteMarquee$: vi.fn().mockName('deleteMarquee$') } as any,
      { info: vi.fn(), error: vi.fn(), warning: vi.fn() } as any,
      fragmentLockService as any,
      {} as any
    );
    return { component, dialog, fragmentLockService };
  }

  it('asks first and does nothing when cancelled', async () => {
    const h = harness(false);
    await h.component.onDeleteMarqueeClick();
    expect(h.dialog.open).toHaveBeenCalledTimes(1);
    // 0061-FEAT: the shared confirmation dialog.
    const data = h.dialog.open.mock.lastCall![1].data;
    expect(data.message).toContain('Remove marquee 44 from fragment 33?');
    expect(data.choices.map((c: any) => [c.value, c.label, c.kind]))
      .toEqual([[false, 'Cancel', 'cancel'], [true, 'Remove marquee', 'danger']]);
    expect(h.fragmentLockService.lockFragmentForEdit).not.toHaveBeenCalled();
  });

  it('goes on to lock the fragment when confirmed', async () => {
    const h = harness(true);
    await h.component.onDeleteMarqueeClick();
    expect(h.fragmentLockService.lockFragmentForEdit).toHaveBeenCalledExactlyOnceWith(33);
  });
});

describe('FragmentComponent Image reference editing workflow', () => {
  const imageFragment: Fragment = {
    id: 84,
    pageId: 22,
    imageId: 101,
    marqueeId: null,
    year: 1830,
    month: 2,
    day: 3,
    sequence: 1500,
    version: 7,
    text: 'Image transcription'
  };

  function createEditHarness() {
    const selectedFragment$ = new BehaviorSubject<Fragment | null>({ ...imageFragment });
    const selectedPage$ = new BehaviorSubject<any>({ id: 22, diaryId: 11, name: 'page-1' });
    const selectedDiary$ = new BehaviorSubject<any>({ id: 11, name: 'diary-1830' });
    const liveFragment$ = new BehaviorSubject<Fragment | null>({
      ...imageFragment,
      version: 8,
      lock: {
        lockUserId: 1,
        lockUserName: 'editor',
        lockKnownAs: 'Editor',
        lockTimeStamp: 123456,
        lockSessionId: 'session-1'
      }
    });
    const closed$ = new Subject<any>();

    const modelContext = {
      selectedFragment$,
      selectedPage$,
      selectedDiary$,
      fragments$: new BehaviorSubject<Fragment[]>([{ ...imageFragment }]),
      getLiveFragment$: vi.fn().mockName('getLiveFragment$').mockImplementation(() => liveFragment$.asObservable()),
      setPageId: vi.fn().mockName('setPageId'),
      setFragmentId: vi.fn().mockName('setFragmentId'),
      setMarqueeId: vi.fn().mockName('setMarqueeId')
    };
    const dialog = {
      open: vi.fn().mockName('open').mockReturnValue({ closed: closed$.asObservable() })
    };
    const rpcService = {
      addFragment$: vi.fn().mockName('addFragment$'),
      updateImageReference$: vi.fn().mockName('updateImageReference$').mockReturnValue(of(84))
    };
    const alertService = {
      info: vi.fn().mockName('info'),
      warning: vi.fn().mockName('warning'),
      error: vi.fn().mockName('error')
    };
    const fragmentLockService = {
      lockFragmentForEdit: vi.fn().mockName('lockFragmentForEdit').mockResolvedValue(true),
      unlockFragment: vi.fn().mockName('unlockFragment').mockResolvedValue(true),
      unlockFragmentAfterFailedEdit: vi.fn().mockName('unlockFragmentAfterFailedEdit').mockResolvedValue(undefined)
    };
    const router = { navigate: vi.fn().mockName('navigate').mockResolvedValue(true) };
    const imageFragmentActionState = new ImageFragmentActionStateService(modelContext as any);

    const component = new FragmentComponent(
      { snapshot: { paramMap: { get: () => null } } } as any,
      router as any,
      {} as any,
      {} as any,
      modelContext as any,
      dialog as any,
      rpcService as any,
      alertService as any,
      fragmentLockService as any,
      imageFragmentActionState
    );

    return {
      component,
      selectedFragment$,
      selectedPage$,
      selectedDiary$,
      liveFragment$,
      closed$,
      modelContext,
      dialog,
      rpcService,
      alertService,
      fragmentLockService,
      imageFragmentActionState
    };
  }

  async function waitForDialogOpen(h: ReturnType<typeof createEditHarness>): Promise<void> {
    for (let i = 0; i < 4 && !(vi.mocked(h.dialog.open).mock.calls.length > 0); i++) {
      await Promise.resolve();
    }
    expect(h.dialog.open).toHaveBeenCalledTimes(1);
  }

  it('opens the catalogue before locking, then replaces using the latest retained Fragment and no extra unlock', async () => {
    const h = createEditHarness();
    const action = h.component.onSelectImageForFragmentClick();
    await waitForDialogOpen(h);

    const [, options] = vi.mocked(h.dialog.open).mock.lastCall!;
    expect(options.data.path$.value).toBe('/diary-1830/images');
    expect(options.data.selectionMode).toBe('catalogue-image');
    expect(options.ariaLabel).toContain('Choose a catalogued Image');
    expect(options.autoFocus).toBe('first-tabbable');
    expect(options.restoreFocus).toBe(true);
    expect(h.fragmentLockService.lockFragmentForEdit).not.toHaveBeenCalled();

    h.closed$.next({ url: '/files/new.png', name: 'new.png', imageId: 202 });
    h.closed$.complete();
    await action;

    expect(h.fragmentLockService.lockFragmentForEdit).toHaveBeenCalledTimes(1);

    expect(h.fragmentLockService.lockFragmentForEdit).toHaveBeenCalledWith(84);
    expect(h.modelContext.getLiveFragment$).toHaveBeenCalledExactlyOnceWith(84);
    const [updatedFragment, newImageId] = vi.mocked(h.rpcService.updateImageReference$).mock.lastCall!;
    expect(updatedFragment.version).toBe(8);
    expect(updatedFragment.id).toBe(84);
    expect(newImageId).toBe(202);
    expect(h.fragmentLockService.unlockFragmentAfterFailedEdit).not.toHaveBeenCalled();
    expect(h.fragmentLockService.unlockFragment).not.toHaveBeenCalled();
  });

  it('suppresses duplicate Image-reference actions while the chooser workflow is active', async () => {
    const h = createEditHarness();
    const first = h.component.onSelectImageForFragmentClick();
    await waitForDialogOpen(h);

    await h.component.onClearImageForFragmentClick();
    expect(h.dialog.open).toHaveBeenCalledTimes(1);
    expect(h.fragmentLockService.lockFragmentForEdit).not.toHaveBeenCalled();

    h.closed$.next(undefined);
    h.closed$.complete();
    await first;
  });

  it('does not lock or send an RPC when the selected Image is unchanged', async () => {
    const h = createEditHarness();
    const action = h.component.onSelectImageForFragmentClick();
    await waitForDialogOpen(h);

    h.closed$.next({ url: '/files/current.png', name: 'current.png', imageId: 101 });
    h.closed$.complete();
    await action;

    expect(h.fragmentLockService.lockFragmentForEdit).not.toHaveBeenCalled();
    expect(h.rpcService.updateImageReference$).not.toHaveBeenCalled();
  });

  it('does not lock or send an RPC when Image selection is cancelled', async () => {
    const h = createEditHarness();
    const action = h.component.onSelectImageForFragmentClick();
    await waitForDialogOpen(h);

    h.closed$.next(undefined);
    h.closed$.complete();
    await action;

    expect(h.fragmentLockService.lockFragmentForEdit).not.toHaveBeenCalled();
    expect(h.rpcService.updateImageReference$).not.toHaveBeenCalled();
  });

  it('aborts without locking if selection changed while the chooser was open', async () => {
    const h = createEditHarness();
    const action = h.component.onSelectImageForFragmentClick();
    await waitForDialogOpen(h);

    h.selectedFragment$.next({ ...imageFragment, id: 85 });
    h.closed$.next({ url: '/files/new.png', name: 'new.png', imageId: 202 });
    h.closed$.complete();
    await action;

    expect(h.fragmentLockService.lockFragmentForEdit).not.toHaveBeenCalled();
    expect(h.rpcService.updateImageReference$).not.toHaveBeenCalled();
  });

  it('uses failed-edit unlock fallback when responder rejects the Image mutation', async () => {
    const h = createEditHarness();
    h.rpcService.updateImageReference$.mockReturnValue(
      throwError(() => new RpcError(400, 'Stale update'))
    );
    const action = h.component.onSelectImageForFragmentClick();
    await waitForDialogOpen(h);

    h.closed$.next({ url: '/files/new.png', name: 'new.png', imageId: 202 });
    h.closed$.complete();
    await action;

    expect(h.fragmentLockService.unlockFragmentAfterFailedEdit).toHaveBeenCalledTimes(1);

    expect(h.fragmentLockService.unlockFragmentAfterFailedEdit).toHaveBeenCalledWith(84);
    expect(h.alertService.error).toHaveBeenCalledWith(
      'The Image reference was not changed because the Fragment or Image state is stale or invalid. Refresh and try again.'
    );
  });

  it('surfaces an unconfirmed mutation failure without optimistically changing the retained Image reference', async () => {
    const h = createEditHarness();
    h.rpcService.updateImageReference$.mockReturnValue(
      throwError(() => new RpcError(500, 'Synthetic internal failure'))
    );
    const action = h.component.onSelectImageForFragmentClick();
    await waitForDialogOpen(h);

    h.closed$.next({ url: '/files/new.png', name: 'new.png', imageId: 202 });
    h.closed$.complete();
    await action;

    expect(h.selectedFragment$.value?.imageId).toBe(101);
    expect(h.fragmentLockService.unlockFragmentAfterFailedEdit).toHaveBeenCalledExactlyOnceWith(84);
    expect(h.alertService.error).toHaveBeenCalledWith(
      'Could not confirm whether the Image reference was changed. Refresh the Fragment before retrying.'
    );
  });

  it('confirms Clear Image before locking and sends explicit null without a redundant unlock', async () => {
    const h = createEditHarness();
    const action = h.component.onClearImageForFragmentClick();
    await waitForDialogOpen(h);

    expect(h.fragmentLockService.lockFragmentForEdit).not.toHaveBeenCalled();
    const [, options] = vi.mocked(h.dialog.open).mock.lastCall!;
    // 0061-FEAT: the shared confirmation dialog; no link, so no link paragraph.
    expect(options.data.title).toBe('Clear Image?');
    expect(options.data.message).toEqual(['Remove Image 101 from fragment 84? '
      + 'The fragment will remain and the reusable Image will stay in the catalogue.']);
    expect(options.data.choices.at(-1)).toEqual({ value: true, label: 'Clear Image', kind: 'primary' });
    expect(options.autoFocus).toBe('first-tabbable');
    expect(options.restoreFocus).toBe(true);

    h.closed$.next(true);
    h.closed$.complete();
    await action;

    expect(h.fragmentLockService.lockFragmentForEdit).toHaveBeenCalledTimes(1);

    expect(h.fragmentLockService.lockFragmentForEdit).toHaveBeenCalledWith(84);
    const [, newImageId] = vi.mocked(h.rpcService.updateImageReference$).mock.lastCall!;
    expect(newImageId).toBeNull();
    expect(h.fragmentLockService.unlockFragmentAfterFailedEdit).not.toHaveBeenCalled();
    expect(h.fragmentLockService.unlockFragment).not.toHaveBeenCalled();
  });

  it('does nothing when Clear Image confirmation is cancelled', async () => {
    const h = createEditHarness();
    const action = h.component.onClearImageForFragmentClick();
    await waitForDialogOpen(h);

    h.closed$.next(false);
    h.closed$.complete();
    await action;

    expect(h.fragmentLockService.lockFragmentForEdit).not.toHaveBeenCalled();
    expect(h.rpcService.updateImageReference$).not.toHaveBeenCalled();
  });

  it('aborts Clear Image if the reference changes during confirmation', async () => {
    const h = createEditHarness();
    const action = h.component.onClearImageForFragmentClick();
    await waitForDialogOpen(h);

    h.selectedFragment$.next({ ...imageFragment, imageId: 202 });
    h.closed$.next(true);
    h.closed$.complete();
    await action;

    expect(h.fragmentLockService.lockFragmentForEdit).not.toHaveBeenCalled();
    expect(h.rpcService.updateImageReference$).not.toHaveBeenCalled();
  });

  it('releases an acquired lock if retained state already has the requested Image', async () => {
    const h = createEditHarness();
    h.liveFragment$.next({ ...h.liveFragment$.value!, imageId: 202, version: 8 });
    const action = h.component.onSelectImageForFragmentClick();
    await waitForDialogOpen(h);

    h.closed$.next({ url: '/files/new.png', name: 'new.png', imageId: 202 });
    h.closed$.complete();
    await action;

    // The pre-lock selected Fragment still had 101, so a lock was acquired. The
    // post-lock retained value already had 202, so no update is sent.
    expect(h.fragmentLockService.lockFragmentForEdit).toHaveBeenCalledTimes(1);

    // The pre-lock selected Fragment still had 101, so a lock was acquired. The
    // post-lock retained value already had 202, so no update is sent.
    expect(h.fragmentLockService.lockFragmentForEdit).toHaveBeenCalledWith(84);
    expect(h.rpcService.updateImageReference$).not.toHaveBeenCalled();
    expect(h.fragmentLockService.unlockFragment).toHaveBeenCalledExactlyOnceWith(84, 'Image reference already current');
  });
});
