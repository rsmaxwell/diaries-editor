import { BehaviorSubject, of } from 'rxjs';
import { Fragment } from '../../model/fragment';
import { Page } from '../../model/page';
import { Marquee } from '../../model/marquee';
import { Rectangle } from '../../utilities/rectangle';
import { ImageViewerComponent } from './image-viewer.component';

describe('ImageViewerComponent source heading', () => {
  let modelContext: { followZoom: ReturnType<typeof vi.fn> };
  function createComponent(): ImageViewerComponent {
    modelContext = { followZoom: vi.fn().mockName('followZoom') };
    return new ImageViewerComponent(
      {} as any,
      {} as any,
      {} as any,
      {} as any,
      modelContext as any,
      {} as any,
      {} as any
    );
  }

  it('uses the selected page name without the file extension', () => {
    const component = createComponent();
    (component as any).page = new Page(3, 1, 'img2357', '.jpg', 1200, 1800, 1000, 1);

    expect(component.sourceName).toBe('img2357');
  });

  it('provides a useful fallback before the page is available', () => {
    expect(createComponent().sourceName).toBe('Source page');
  });

  it('zooms around the centre of the source page and can restore the page fit', () => {
    const component = createComponent();
    (component as any).page = new Page(3, 1, 'img2357', '.jpg', 1200, 1800, 1000, 1);

    component.zoomIn();
    expect(component.transformStyle).toBe('translate(-120, -180) scale(1.2)');

    component.fitPage();
    expect(component.transformStyle).toBe('translate(0, 0) scale(1)');
  });

  it('fits the selected marquee centrally with some surrounding context', () => {
    const component = createComponent();
    (component as any).page = new Page(3, 1, 'img2357', '.jpg', 1200, 1800, 1000, 1);
    component.marquee = new Marquee(7, 1, 11, 3, new Rectangle(100, 200, 400, 300));

    component.fitSelection();

    expect(component.transformStyle).toBe('translate(-210, -45) scale(2.7)');
  });

  it('0102: fits the selection to the visible area when the panel is wider than the page (e.g. phone landscape)', () => {
    const component = createComponent();
    (component as any).page = new Page(3, 1, 'img2357', '.jpg', 1200, 1800, 1000, 1);
    component.marquee = new Marquee(7, 1, 11, 3, new Rectangle(100, 200, 400, 300));
    // A 900 x 300 px panel shows the 1200 x 1800 page at 1/6 px per unit: 5400 x 1800 units are visible.
    component.svgRef = { nativeElement: { getBoundingClientRect: () => ({ width: 900, height: 300 }) } } as any;

    component.fitSelection();

    // Limited by height: 1800 / 300 * 0.9 = 5.4 (was 2.7 when fitted to the page); still centred on the page.
    expect((component as any).scale).toBeCloseTo(5.4);
    expect((component as any).offsetX).toBeCloseTo(-1020);
    expect((component as any).offsetY).toBeCloseTo(-990);
  });

  it('0102: reports the zoom so the pager can follow it until the user chooses a drag mode', () => {
    const component = createComponent();
    (component as any).page = new Page(3, 1, 'img2357', '.jpg', 1200, 1800, 1000, 1);
    component.zoomIn();
    expect(modelContext.followZoom).toHaveBeenLastCalledWith(false);
    component.fitPage();
    expect(modelContext.followZoom).toHaveBeenLastCalledWith(true);
  });

  it('0102: marks Swipe mode on the host for the pager, and only in Swipe mode', () => {
    const component = createComponent();
    expect(component.swipeAttr).toBeNull();
    (component as any).dragMode = 'swipe';
    expect(component.swipeAttr).toBe('true');
  });

  it('0102: hides the view buttons that cannot apply', () => {
    const component = createComponent();
    (component as any).page = new Page(3, 1, 'img2357', '.jpg', 1200, 1800, 1000, 1);
    expect(component.hasImage).toBe(false);
    expect(component.canFitSelection).toBe(false);
    expect(component.canToggleMarquees).toBe(false);

    component.imageURL = '/page.jpg';
    expect(component.hasImage).toBe(true);
    const selected = new Marquee(7, 1, 11, 3, new Rectangle(100, 200, 100, 100));
    component.marquee = selected;
    (component as any).marquees = [selected];
    expect(component.canFitSelection).toBe(true);
    expect(component.canToggleMarquees, 'no other marquees to show').toBe(false);
    (component as any).marquees = [selected, new Marquee(8, 1, 12, 3, new Rectangle(300, 400, 100, 100))];
    expect(component.canToggleMarquees).toBe(true);
  });

  describe('marquee visibility', () => {
    const key = 'diaries-editor-show-all-marquees';
    let previous: string | null;
    beforeEach(() => { previous = sessionStorage.getItem(key); sessionStorage.removeItem(key); });
    afterEach(() => { if (previous === null) sessionStorage.removeItem(key); else sessionStorage.setItem(key, previous); });

    function setup() {
      const c = createComponent();
      (c as any).page = new Page(3, 1, 'img2357', '.jpg', 1200, 1800, 1000, 1);
      c.imageURL = '/page.jpg';
      const selected = new Marquee(7, 1, 11, 3, new Rectangle(100, 200, 100, 100));
      const other = new Marquee(8, 1, 12, 3, new Rectangle(300, 400, 100, 100));
      const stale = new Marquee(9, 1, 13, 4, new Rectangle(500, 600, 100, 100));
      c.marquee = selected;
      (c as any).marquees = [selected, other, stale];
      return { c, selected, other };
    }

    it('defaults to current, reveals same-page targets, persists mode and preserves selection', () => {
      const { c, selected, other } = setup();
      expect(c.marqueeDisplayMode).toBe('current');
      expect(c.visibleOtherMarquees).toEqual([]);
      expect((c as any).marqueeAtPointer(new DOMPoint(350, 450))).toBeUndefined();
      c.toggleMarqueeDisplayMode();
      expect(c.marqueeDisplayMode).toBe('all');
      expect(c.visibleOtherMarquees).toEqual([other]);
      expect((c as any).marqueeAtPointer(new DOMPoint(350, 450))).toBe(other);
      expect(c.marquee).toBe(selected);
      expect(createComponent().marqueeDisplayMode).toBe('all');
      c.toggleMarqueeDisplayMode();
      expect(c.marqueeDisplayMode).toBe('current');
    });

    it('shows all without selection, blocks toggling and restores the current preference on selection', () => {
      const { c, selected, other } = setup();
      c.marquee = null;
      expect(c.marqueeDisplayMode).toBe('current');
      expect(c.effectiveMarqueeDisplayMode).toBe('all');
      expect(c.visibleOtherMarquees).toEqual([selected, other]);
      expect(c.canToggleMarqueeDisplay).toBe(false);
      expect((c as any).marqueeAtPointer(new DOMPoint(350, 450))).toBe(other);
      const select = vi.spyOn(c, 'onSelectMarquee').mockResolvedValue(undefined);
      c.onOtherMarqueeKeyDown(new KeyboardEvent('keydown', { key: 'Enter' }), other);
      expect(select).toHaveBeenCalledExactlyOnceWith(other);
      c.toggleMarqueeDisplayMode();
      expect(c.marqueeDisplayMode).toBe('current');
      expect(sessionStorage.getItem(key)).toBeNull();
      c.marquee = other;
      expect(c.canToggleMarqueeDisplay).toBe(true);
      expect(c.effectiveMarqueeDisplayMode).toBe('current');
      expect(c.visibleOtherMarquees).toEqual([]);
      c.marquee = null;
      expect(c.visibleOtherMarquees).toEqual([selected, other]);
    });

    it('retains all preference across deselection and reselection', () => {
      const { c, selected, other } = setup();
      c.toggleMarqueeDisplayMode();
      c.marquee = null;
      expect(c.canToggleMarqueeDisplay).toBe(false);
      expect(c.visibleOtherMarquees).toEqual([selected, other]);
      c.toggleMarqueeDisplayMode();
      c.marquee = other;
      expect(c.marqueeDisplayMode).toBe('all');
      expect(c.visibleOtherMarquees).toEqual([selected]);
      expect(createComponent().marqueeDisplayMode).toBe('all');
    });

    it('ignores stale selection and geometry on page changes and handles no image or regions', () => {
      const { c } = setup();
      (c as any).page = new Page(4, 1, 'next', '.jpg', 1200, 1800, 1000, 1);
      expect(c.displayedMarquee).toBeNull();
      expect(c.effectiveMarqueeDisplayMode).toBe('all');
      expect(c.visibleOtherMarquees.map(m => m.id)).toEqual([9]);
      expect(c.canToggleMarqueeDisplay).toBe(false);
      (c as any).page = new Page(5, 1, 'new', '.jpg', 1200, 1800, 1000, 1);
      expect(c.visibleOtherMarquees).toEqual([]);
      c.imageURL = '';
      expect(c.visibleOtherMarquees).toEqual([]);
      expect(c.canToggleMarqueeDisplay).toBe(false);
    });

    it('selects visible targets by keyboard only in all mode', () => {
      const { c, other } = setup();
      const select = vi.spyOn(c, 'onSelectMarquee').mockResolvedValue(undefined);
      c.onOtherMarqueeKeyDown(new KeyboardEvent('keydown', { key: 'Enter' }), other);
      expect(select).not.toHaveBeenCalled();
      c.toggleMarqueeDisplayMode();
      c.onOtherMarqueeKeyDown(new KeyboardEvent('keydown', { key: ' ' }), other);
      expect(select).toHaveBeenCalledExactlyOnceWith(other);
    });
  });
});

// 0104-CHG: a marquee drag needs the fragment's lock; while another session holds it, the drag pans.
describe('ImageViewerComponent lock-aware marquee editing', () => {
  const lock = (lockUserId: number, lockSessionId: string) =>
    ({ lockUserId, lockUserName: null, lockKnownAs: null, lockTimeStamp: 1, lockSessionId });
  function viewer(fragmentLock: ReturnType<typeof lock> | null) {
    const accessTokens = { userId: 7, sessionId: 'mine' };
    const c = new ImageViewerComponent(
      {} as any, {} as any, {} as any, {} as any, {} as any, accessTokens as any, {} as any
    ) as any;
    c.selectedFragment = { id: 33, pageId: 22, lock: fragmentLock };
    return c;
  }
  const plain = { ctrlKey: false, altKey: false };

  it('applies Marquee mode when the fragment is free or locked by this session', () => {
    for (const l of [null, lock(7, 'mine')]) {
      const c = viewer(l);
      c.editMarqueeMode = true;
      expect(c.marqueeEditRequested(plain)).toBe(true);
    }
  });

  it('does not apply Marquee mode or the modifier while another session holds the lock', () => {
    const c = viewer(lock(8, 'theirs'));
    c.editMarqueeMode = true;
    expect(c.marqueeEditRequested(plain)).toBe(false);
    c.editMarqueeMode = false;
    expect(c.marqueeEditRequested({ ctrlKey: true, altKey: true })).toBe(false);
  });

  it('is not requested without Marquee mode or the modifier', () => {
    expect(viewer(null).marqueeEditRequested(plain)).toBe(false);
  });
});

describe('ImageViewerComponent mixed Fragment deletion', () => {
  const imageFragment: Fragment = {
    id: 84,
    pageId: 22,
    imageId: 101,
    marqueeId: null,
    year: 1830,
    month: 2,
    day: 3,
    sequence: 2,
    version: 7,
    text: 'Image transcription'
  };

  function createDeleteHarness(fragment: Fragment | null = imageFragment) {
    const selectedFragment$ = new BehaviorSubject<Fragment | null>(fragment);
    const router = { url: '/diary/11/22/84', navigate: vi.fn().mockName('navigate') };
    const rpcService = {
      deleteFragment$: vi.fn().mockName('deleteFragment$').mockReturnValue(of(84)),
      deleteImage$: vi.fn().mockName('deleteImage$')
    };
    const alertService = {
      info: vi.fn().mockName('info'),
      error: vi.fn().mockName('error')
    };
    const modelContext = {
      selectedFragment$,
      setFragmentId: vi.fn().mockName('setFragmentId'),
      setMarqueeId: vi.fn().mockName('setMarqueeId')
    };
    const fragmentLockService = {
      lockFragmentForEdit: vi.fn().mockName('lockFragmentForEdit').mockResolvedValue(true),
      unlockFragmentAfterFailedEdit: vi.fn().mockName('unlockFragmentAfterFailedEdit')
    };

    const component = new ImageViewerComponent(
      router as any,
      rpcService as any,
      alertService as any,
      {} as any,
      modelContext as any,
      {} as any,
      fragmentLockService as any
    );
    (component as any).diary = { id: 11 };
    (component as any).page = { id: 22 };

    return { component, router, rpcService, alertService, modelContext, fragmentLockService };
  }

  it('deletes an IMAGE Fragment through deleteFragment only and explicitly keeps its catalogued Image', async () => {
    const h = createDeleteHarness();

    await (h.component as any).deleteSelectedFragment();

    expect(h.fragmentLockService.lockFragmentForEdit).toHaveBeenCalledTimes(1);

    expect(h.fragmentLockService.lockFragmentForEdit).toHaveBeenCalledWith(84);
    expect(h.rpcService.deleteFragment$).toHaveBeenCalledExactlyOnceWith(84);
    expect(h.rpcService.deleteImage$).not.toHaveBeenCalled();
    expect(h.modelContext.setMarqueeId).toHaveBeenCalledExactlyOnceWith(null);
    expect(h.modelContext.setFragmentId).toHaveBeenCalledExactlyOnceWith(null);
    expect(h.router.navigate).toHaveBeenCalledExactlyOnceWith(['/diary', 11, 22]);
    expect(h.alertService.info).toHaveBeenCalledWith(
      'Fragment 84 deleted. Catalogued Image 101 and its file were kept.'
    );
  });

  it('allows the generic Ctrl+Delete Fragment shortcut when an IMAGE Fragment has no Marquee', () => {
    const h = createDeleteHarness();
    h.component.marquee = null;
    const deleteSelectedFragment = vi.spyOn(h.component as any, 'deleteSelectedFragment').mockReturnValue(undefined);
    const event = new KeyboardEvent('keydown', { key: 'Delete', ctrlKey: true, cancelable: true });

    h.component.onKeyDown(event);

    expect(event.defaultPrevented).toBe(true);
    expect(deleteSelectedFragment).toHaveBeenCalledTimes(1);
  });
});
