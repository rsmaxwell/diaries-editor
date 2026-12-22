import { Subject, BehaviorSubject, of, throwError } from 'rxjs';
import { ApplicationRef, Component, ElementRef, EnvironmentInjector, OnDestroy } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ImageViewerComponent } from './image-viewer/image-viewer.component';
import { TextPanelComponent } from './text-panel/text-panel.component';
import { DayviewComponent } from '../dayview/dayview.component';

import { FragmentComponent } from './fragment.component';
import { AddImageFragmentRequest, Fragment, ImageFragment } from '../model/fragment';
import { RpcError } from '../mqtt/rpc.service';
import { ImageFragmentActionStateService } from './image-fragment-action-state.service';

describe('FragmentComponent responsive layout', () => {
  function createComponent(): FragmentComponent {
    return new FragmentComponent(
      { snapshot: { paramMap: { get: () => null } } } as any,
      { navigate: jasmine.createSpy('navigate') } as any,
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
    expect(config.settings.reorderEnabled).toBeFalse();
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
@Component({ selector: 'app-panel-stub', standalone: true, template: '<p>stub</p>' })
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
  let query: { matches: boolean; listeners: Array<() => void> };
  let heightQuery: { matches: boolean; listeners: Array<() => void> };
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
    const fake = (q: { matches: boolean; listeners: Array<() => void> }, media: string) => ({
      get matches() { return q.matches; },
      media,
      addEventListener: (_: string, listener: () => void) => q.listeners.push(listener),
      removeEventListener: (_: string, listener: () => void) => {
        q.listeners = q.listeners.filter(l => l !== listener);
      }
    } as unknown as MediaQueryList);
    spyOn(window, 'matchMedia').and.callFake((media: string) =>
      media.includes('max-height') ? fake(heightQuery, media) : fake(query, media));

    component = new FragmentComponent(
      { snapshot: { paramMap: { get: () => null } } } as any,
      { navigate: jasmine.createSpy('navigate') } as any,
      TestBed.inject(ApplicationRef),
      TestBed.inject(EnvironmentInjector),
      {} as any, {} as any, {} as any, {} as any, {} as any, {} as any
    );
    component.layoutContainer = new ElementRef(host);

    const bind = (component as any).bindComponent.bind(component);
    spyOn(component as any, 'bindComponent').and.callFake((container: any, type: unknown) => {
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

    expect(PanelStubComponent.created.length).withContext('no panel re-created').toBe(3);
    expect(PanelStubComponent.created.some(p => p.destroyed)).withContext('no panel destroyed').toBeFalse();
    expect(live('TextPanel')).toEqual([wideText]);
    expect(wideText.draft).toBe('<p>unsaved</p>');
    expect(host.querySelectorAll('app-panel-stub').length).withContext('all panels hosted in the narrow arrangement').toBe(3);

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
    expect(activePanel()).withContext('no wrap past the last panel').toBe('Dayview');
    swipe(120);
    expect(activePanel()).toBe('TextPanel');
    swipe(-20);
    expect(activePanel()).withContext('short movement is a tap').toBe('TextPanel');
    swipe(-80, 120);
    expect(activePanel()).withContext('mostly vertical movement is ignored').toBe('TextPanel');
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
    expect(tabBarShown()).withContext('no tab bar').toBeFalse();
    expect(PanelStubComponent.created.length).withContext('same panels re-hosted').toBe(3);
    expect(activePanel()).toBe('ImageViewer');

    const visibleStub = () => Array.from(host.querySelectorAll('app-panel-stub p'))
      .find(p => (p as HTMLElement).offsetParent !== null) ?? host.querySelector('app-panel-stub p')!;
    swipeOn(visibleStub(), -120);
    expect(activePanel()).toBe('TextPanel');
    expect(component.narrowPanelIndex).toBe(1);

    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    visibleStub().appendChild(svg);
    swipeOn(svg, -120);
    expect(activePanel()).withContext('a swipe on the image is not a panel change').toBe('TextPanel');

    shorten(false);
    expect(component.layoutMode).toBe('narrow');
    expect(tabBarShown()).withContext('tab bar back').toBeTrue();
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
    expect(activePanel()).withContext('swipe on the panel body').toBe('TextPanel');

    // A scrolling panel (the Day reader) must not hand a sideways swipe to the browser: the
    // container is marked as the pager, which the component styles turn into touch-action: pan-y
    // on everything in the panels. (The component is built without its styles here, so the
    // class is checked, not the computed style.)
    expect(host.classList.contains('in-pager')).withContext('pager class').toBeTrue();
    expect(host.classList.contains('is-compact')).toBeFalse();

    const button = document.createElement('button');
    stubBody().appendChild(button);
    touch(button, -120);
    expect(activePanel()).withContext('a drag that starts on a button is not a swipe').toBe('TextPanel');

    const text = document.createElement('div');
    text.className = 'ql-editor';
    stubBody().appendChild(text);
    touch(text, -120);
    expect(activePanel()).withContext('a finger may swipe across the text').toBe('Dayview');
    text.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 300, clientY: 100, pointerId: 1, pointerType: 'mouse' }));
    text.dispatchEvent(new PointerEvent('pointerup', { bubbles: true, clientX: 420, clientY: 100, pointerId: 1, pointerType: 'mouse' }));
    expect(activePanel()).withContext('a mouse drag on text selects; it is not a swipe').toBe('Dayview');
  });

  it('changes panel with a swipe on the source image only while it is at Fit page (0085)', () => {
    component.ngAfterViewInit();
    cross(true);
    const viewer = document.createElement('app-image-viewer');
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    viewer.appendChild(svg);
    (host.querySelector('app-panel-stub p') as HTMLElement).appendChild(viewer);

    swipeOn(svg, -120);
    expect(activePanel()).withContext('zoomed or panned image: a drag pans').toBe('ImageViewer');

    viewer.setAttribute('data-at-fit', 'true');
    swipeOn(svg, -120);
    expect(activePanel()).withContext('image at Fit page: a swipe changes panel').toBe('TextPanel');
  });

  it('uses no tab bar in the compact layout configuration (0085)', () => {
    const config = (component as any).createLayoutConfig(true, true);
    expect(config.root.type).toBe('stack');
    expect(config.settings.hasHeaders).toBeFalse();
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
    expect(PanelStubComponent.created.every(p => p.destroyed)).toBeTrue();
  });

  it('keeps the panels when a change event does not cross the breakpoint', () => {
    component.ngAfterViewInit();
    const text = live('TextPanel')[0];

    cross(false);

    expect(text.destroyed).toBeFalse();
    expect(PanelStubComponent.created.length).toBe(3);
  });
});

describe('FragmentComponent panel actions (0085 E5)', () => {
  it('performs each command sent from the panels', async () => {
    const component = new FragmentComponent(
      { snapshot: { paramMap: { get: () => null } } } as any,
      { navigate: jasmine.createSpy('navigate') } as any,
      {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any, {} as any
    );
    const methods = [
      'onAddButtonClick', 'onDeleteButtonClick', 'onAddImageFragmentClick', 'onCreateMarqueeClick',
      'onEditMarqueeClick', 'onDeleteMarqueeClick', 'onSelectImageForFragmentClick',
      'onClearImageForFragmentClick', 'onSetImageLinkClick', 'onClearImageLinkClick', 'onShowOnSourcePageClick'
    ];
    const spies = Object.fromEntries(methods.map(m => [m, spyOn(component as any, m).and.resolveTo()]));
    const run = (command: any) => (component as any).runCommand(command);

    await run({ kind: 'add' });
    await run({ kind: 'delete' });
    await run({ kind: 'addImageFragment' });
    await run({ kind: 'createMarquee' });
    await run({ kind: 'editMarquee' });
    await run({ kind: 'deleteMarquee' });
    await run({ kind: 'selectImage' });
    await run({ kind: 'clearImage' });
    await run({ kind: 'setImageLink', url: 'https://example.test/' });
    await run({ kind: 'clearImageLink' });
    await run({ kind: 'showOnSourcePage' });

    for (const m of methods) expect(spies[m]).withContext(m).toHaveBeenCalledTimes(1);
    expect(spies['onSetImageLinkClick']).toHaveBeenCalledWith('https://example.test/');
  });
});

describe('FragmentComponent previous/next fragment and page (0085)', () => {
  it('asks the Responder for the neighbouring fragments and goes to them, on their own page and diary', () => {
    const selected = new BehaviorSubject<any>({ id: 7, pageId: 3, year: 1830, month: 2, day: 1, sequence: 1 });
    const params = new BehaviorSubject<any>({ get: (k: string) => ({ diaryId: '1', pageId: '3', fragmentId: '7' } as any)[k] ?? null });
    const router = { navigate: jasmine.createSpy('navigate').and.resolveTo(true) };
    const rpc = {
      getAdjacentFragment$: jasmine.createSpy('getAdjacentFragment$').and.callFake((_id: number, direction: string) =>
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
    expect(component.hasPreviousPage).withContext('first page').toBeFalse();
    expect(component.hasNextPage).toBeTrue();

    component.onNextFragmentPressed();
    expect(router.navigate).toHaveBeenCalledWith(['/diary', 1, 4, 9]);

    component.onPreviousFragmentPressed();
    expect(router.navigate).toHaveBeenCalledTimes(1);
    component.ngOnDestroy();
  });
});

describe('FragmentComponent Add Image Fragment workflow', () => {
  const sourceFragment: Fragment = {
    id: 33,
    pageId: 22,
    type: 'MARQUEE',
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
    type: 'IMAGE',
    imageId: 102,
    marqueeId: null,
    sequence: 2000
  };

  const createdFragment: ImageFragment = {
    id: 84,
    pageId: 22,
    type: 'IMAGE',
    imageId: 101,
    marqueeId: null,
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
      setPageId: jasmine.createSpy('setPageId'),
      setFragmentId: jasmine.createSpy('setFragmentId'),
      setMarqueeId: jasmine.createSpy('setMarqueeId')
    };
    const dialog = {
      open: jasmine.createSpy('open').and.returnValue({ closed: closed$.asObservable() })
    };
    const rpcService = {
      addImageFragment$: jasmine.createSpy('addImageFragment$').and.returnValue(of({ ...createdFragment }))
    };
    const alertService = {
      info: jasmine.createSpy('info'),
      warning: jasmine.createSpy('warning'),
      error: jasmine.createSpy('error')
    };
    const router = {
      navigate: jasmine.createSpy('navigate').and.returnValue(Promise.resolve(true))
    };
    const fragmentLockService = {
      lockFragmentForEdit: jasmine.createSpy('lockFragmentForEdit'),
      unlockFragmentAfterFailedEdit: jasmine.createSpy('unlockFragmentAfterFailedEdit')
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

  async function waitForDialogOpen(harness: ReturnType<typeof createHarness>): Promise<void> {
    for (let i = 0; i < 4 && !harness.dialog.open.calls.any(); i++) {
      await Promise.resolve();
    }
    expect(harness.dialog.open).toHaveBeenCalledTimes(1);
  }

  it('selects a catalogued Image first, creates after the source Fragment and navigates to the reply', async () => {
    const h = createHarness();
    const action = h.component.onAddImageFragmentClick();
    await waitForDialogOpen(h);

    const [, options] = h.dialog.open.calls.mostRecent().args;
    expect(options.data.path$.value).toBe('/diary-1830/images');
    expect(options.data.select).toBeTrue();
    expect(options.data.selectionMode).toBe('catalogue-image');
    expect(options.ariaLabel).toContain('Choose a catalogued Image');
    expect(options.autoFocus).toBe('first-tabbable');
    expect(options.restoreFocus).toBeTrue();
    expect(h.fragmentLockService.lockFragmentForEdit).not.toHaveBeenCalled();
    expect(h.rpcService.addImageFragment$).not.toHaveBeenCalled();

    h.closed$.next({
      url: 'http://localhost/files/diary-1830/images/image.png',
      name: 'image.png',
      imageId: 101
    });
    h.closed$.complete();
    await action;

    expect(h.rpcService.addImageFragment$).toHaveBeenCalledTimes(1);
    const request = h.rpcService.addImageFragment$.calls.mostRecent().args[0] as AddImageFragmentRequest;
    expect(request).toEqual(new AddImageFragmentRequest(22, 1830, 2, 3, 1500, '', 101));
    expect(h.fragmentLockService.lockFragmentForEdit).not.toHaveBeenCalled();
    expect(h.modelContext.setPageId).toHaveBeenCalledOnceWith(22);
    expect(h.modelContext.setFragmentId).toHaveBeenCalledOnceWith(84);
    expect(h.modelContext.setMarqueeId).toHaveBeenCalledOnceWith(null);
    expect(h.router.navigate).toHaveBeenCalledOnceWith(['/diary', 11, 22, 84]);
    expect(h.alertService.info).toHaveBeenCalledWith('Image Fragment 84 added');
  });

  it('sends no RPC and changes no selection when the chooser is cancelled', async () => {
    const h = createHarness();
    const action = h.component.onAddImageFragmentClick();
    await waitForDialogOpen(h);

    h.closed$.next(undefined);
    h.closed$.complete();
    await action;

    expect(h.rpcService.addImageFragment$).not.toHaveBeenCalled();
    expect(h.modelContext.setPageId).not.toHaveBeenCalled();
    expect(h.modelContext.setFragmentId).not.toHaveBeenCalled();
    expect(h.modelContext.setMarqueeId).not.toHaveBeenCalled();
  });

  it('suppresses duplicate Add Image Fragment clicks while the chooser/RPC workflow is active', async () => {
    const h = createHarness();
    const first = h.component.onAddImageFragmentClick();
    await waitForDialogOpen(h);

    await h.component.onAddImageFragmentClick();
    expect(h.dialog.open).toHaveBeenCalledTimes(1);
    expect(h.rpcService.addImageFragment$).not.toHaveBeenCalled();

    h.closed$.next(undefined);
    h.closed$.complete();
    await first;
  });

  it('distinguishes authentication failure from a disabled authoring gate', async () => {
    const h = createHarness();
    h.rpcService.addImageFragment$.and.returnValue(
      throwError(() => new RpcError(401, 'Unauthorized'))
    );
    const action = h.component.onAddImageFragmentClick();
    await waitForDialogOpen(h);

    h.closed$.next({ url: '/files/image.png', name: 'image.png', imageId: 101 });
    h.closed$.complete();
    await action;

    expect(h.alertService.error).toHaveBeenCalledWith(
      'Your sign-in is no longer valid. Sign in again before adding an Image Fragment.'
    );
    expect(h.alertService.error).not.toHaveBeenCalledWith(
      'ImageFragment authoring is disabled in this environment.'
    );
  });

  it('aborts if the active Fragment changes while the chooser is open', async () => {
    const h = createHarness();
    const action = h.component.onAddImageFragmentClick();
    await waitForDialogOpen(h);

    h.selectedFragment$.next({ ...sourceFragment, id: 99 });
    h.closed$.next({ url: '/files/image.png', name: 'image.png', imageId: 101 });
    h.closed$.complete();
    await action;

    expect(h.rpcService.addImageFragment$).not.toHaveBeenCalled();
    expect(h.alertService.warning).toHaveBeenCalledWith(
      'The active fragment or page changed while choosing the image. No Image Fragment was created.'
    );
  });

  it('surfaces a specific authoring-disabled message for responder 403 without retrying', async () => {
    const h = createHarness();
    h.rpcService.addImageFragment$.and.returnValue(
      throwError(() => new RpcError(403, 'ImageFragment writes disabled'))
    );
    const action = h.component.onAddImageFragmentClick();
    await waitForDialogOpen(h);

    h.closed$.next({ url: '/files/image.png', name: 'image.png', imageId: 101 });
    h.closed$.complete();
    await action;

    expect(h.rpcService.addImageFragment$).toHaveBeenCalledTimes(1);
    expect(h.alertService.error).toHaveBeenCalledWith(
      'ImageFragment authoring is disabled in this environment.'
    );
  });

  it('does not automatically retry an ambiguous creation failure', async () => {
    const h = createHarness();
    h.rpcService.addImageFragment$.and.returnValue(
      throwError(() => new RpcError(500, 'Synthetic publication failure'))
    );
    const action = h.component.onAddImageFragmentClick();
    await waitForDialogOpen(h);

    h.closed$.next({ url: '/files/image.png', name: 'image.png', imageId: 101 });
    h.closed$.complete();
    await action;

    expect(h.rpcService.addImageFragment$).toHaveBeenCalledTimes(1);
    expect(h.alertService.error).toHaveBeenCalledWith(
      'Could not confirm whether the Image Fragment was created. Refresh before retrying.'
    );
  });
});

describe('FragmentComponent Image reference editing workflow', () => {
  const imageFragment: ImageFragment = {
    id: 84,
    pageId: 22,
    type: 'IMAGE',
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
      getLiveFragment$: jasmine.createSpy('getLiveFragment$').and.callFake(() => liveFragment$.asObservable()),
      setPageId: jasmine.createSpy('setPageId'),
      setFragmentId: jasmine.createSpy('setFragmentId'),
      setMarqueeId: jasmine.createSpy('setMarqueeId')
    };
    const dialog = {
      open: jasmine.createSpy('open').and.returnValue({ closed: closed$.asObservable() })
    };
    const rpcService = {
      addImageFragment$: jasmine.createSpy('addImageFragment$'),
      updateImageFragment$: jasmine.createSpy('updateImageFragment$').and.returnValue(of(84))
    };
    const alertService = {
      info: jasmine.createSpy('info'),
      warning: jasmine.createSpy('warning'),
      error: jasmine.createSpy('error')
    };
    const fragmentLockService = {
      lockFragmentForEdit: jasmine.createSpy('lockFragmentForEdit').and.returnValue(Promise.resolve(true)),
      unlockFragment: jasmine.createSpy('unlockFragment').and.returnValue(Promise.resolve(true)),
      unlockFragmentAfterFailedEdit: jasmine.createSpy('unlockFragmentAfterFailedEdit').and.returnValue(Promise.resolve())
    };
    const router = { navigate: jasmine.createSpy('navigate').and.returnValue(Promise.resolve(true)) };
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
    for (let i = 0; i < 4 && !h.dialog.open.calls.any(); i++) {
      await Promise.resolve();
    }
    expect(h.dialog.open).toHaveBeenCalledTimes(1);
  }

  it('opens the catalogue before locking, then replaces using the latest retained Fragment and no extra unlock', async () => {
    const h = createEditHarness();
    const action = h.component.onSelectImageForFragmentClick();
    await waitForDialogOpen(h);

    const [, options] = h.dialog.open.calls.mostRecent().args;
    expect(options.data.path$.value).toBe('/diary-1830/images');
    expect(options.data.selectionMode).toBe('catalogue-image');
    expect(options.ariaLabel).toContain('Choose a catalogued Image');
    expect(options.autoFocus).toBe('first-tabbable');
    expect(options.restoreFocus).toBeTrue();
    expect(h.fragmentLockService.lockFragmentForEdit).not.toHaveBeenCalled();

    h.closed$.next({ url: '/files/new.png', name: 'new.png', imageId: 202 });
    h.closed$.complete();
    await action;

    expect(h.fragmentLockService.lockFragmentForEdit).toHaveBeenCalledOnceWith(84);
    expect(h.modelContext.getLiveFragment$).toHaveBeenCalledOnceWith(84);
    const [updatedFragment, newImageId] = h.rpcService.updateImageFragment$.calls.mostRecent().args;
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
    expect(h.rpcService.updateImageFragment$).not.toHaveBeenCalled();
  });

  it('does not lock or send an RPC when Image selection is cancelled', async () => {
    const h = createEditHarness();
    const action = h.component.onSelectImageForFragmentClick();
    await waitForDialogOpen(h);

    h.closed$.next(undefined);
    h.closed$.complete();
    await action;

    expect(h.fragmentLockService.lockFragmentForEdit).not.toHaveBeenCalled();
    expect(h.rpcService.updateImageFragment$).not.toHaveBeenCalled();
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
    expect(h.rpcService.updateImageFragment$).not.toHaveBeenCalled();
  });

  it('uses failed-edit unlock fallback when responder rejects the Image mutation', async () => {
    const h = createEditHarness();
    h.rpcService.updateImageFragment$.and.returnValue(
      throwError(() => new RpcError(400, 'Stale update'))
    );
    const action = h.component.onSelectImageForFragmentClick();
    await waitForDialogOpen(h);

    h.closed$.next({ url: '/files/new.png', name: 'new.png', imageId: 202 });
    h.closed$.complete();
    await action;

    expect(h.fragmentLockService.unlockFragmentAfterFailedEdit).toHaveBeenCalledOnceWith(84);
    expect(h.alertService.error).toHaveBeenCalledWith(
      'The Image reference was not changed because the Fragment or Image state is stale or invalid. Refresh and try again.'
    );
  });

  it('surfaces an unconfirmed mutation failure without optimistically changing the retained Image reference', async () => {
    const h = createEditHarness();
    h.rpcService.updateImageFragment$.and.returnValue(
      throwError(() => new RpcError(500, 'Synthetic internal failure'))
    );
    const action = h.component.onSelectImageForFragmentClick();
    await waitForDialogOpen(h);

    h.closed$.next({ url: '/files/new.png', name: 'new.png', imageId: 202 });
    h.closed$.complete();
    await action;

    expect(h.selectedFragment$.value?.imageId).toBe(101);
    expect(h.fragmentLockService.unlockFragmentAfterFailedEdit).toHaveBeenCalledOnceWith(84);
    expect(h.alertService.error).toHaveBeenCalledWith(
      'Could not confirm whether the Image reference was changed. Refresh the Fragment before retrying.'
    );
  });

  it('confirms Clear Image before locking and sends explicit null without a redundant unlock', async () => {
    const h = createEditHarness();
    const action = h.component.onClearImageForFragmentClick();
    await waitForDialogOpen(h);

    expect(h.fragmentLockService.lockFragmentForEdit).not.toHaveBeenCalled();
    const [, options] = h.dialog.open.calls.mostRecent().args;
    expect(options.data).toEqual({ fragmentId: 84, imageId: 101 });
    expect(options.autoFocus).toBe('first-tabbable');
    expect(options.restoreFocus).toBeTrue();

    h.closed$.next(true);
    h.closed$.complete();
    await action;

    expect(h.fragmentLockService.lockFragmentForEdit).toHaveBeenCalledOnceWith(84);
    const [, newImageId] = h.rpcService.updateImageFragment$.calls.mostRecent().args;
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
    expect(h.rpcService.updateImageFragment$).not.toHaveBeenCalled();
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
    expect(h.rpcService.updateImageFragment$).not.toHaveBeenCalled();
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
    expect(h.fragmentLockService.lockFragmentForEdit).toHaveBeenCalledOnceWith(84);
    expect(h.rpcService.updateImageFragment$).not.toHaveBeenCalled();
    expect(h.fragmentLockService.unlockFragment).toHaveBeenCalledOnceWith(84, 'Image reference already current');
  });
});
