import { BehaviorSubject, Observable, ReplaySubject } from 'rxjs';
import { Fragment } from './fragment';
import { CatalogueImage } from './image';
import { Marquee } from './marquee';
import { ModelContext, matchingMarqueeForFragment } from './model-context';

describe('ModelContext fragment marquee relationship', () => {
  const fragment = (overrides: Partial<Fragment> = {}): Fragment => ({
    id: 10,
    pageId: 20,
    marqueeId: 30,
    year: 1830,
    month: 1,
    day: 1,
    sequence: 1,
    version: 0,
    text: 'text',
    ...overrides
  });

  const marquee = (overrides: Partial<Marquee> = {}): Marquee => ({
    id: 30,
    version: 0,
    fragmentId: 10,
    pageId: 20,
    rectangle: { x: 1, y: 2, width: 3, height: 4 },
    ...overrides
  } as Marquee);

  it('matches by fragment and authoritative page ownership', () => {
    expect(matchingMarqueeForFragment(fragment(), [marquee()])?.id).toBe(30);
    expect(matchingMarqueeForFragment(fragment(), [marquee({ pageId: 21 })])).toBeNull();
    expect(matchingMarqueeForFragment(fragment(), [marquee({ fragmentId: 11 })])).toBeNull();
  });

  it('accepts a matching IMAGE marquee but rejects unresolved pages', () => {
    expect(matchingMarqueeForFragment(fragment({ marqueeId: null }), [marquee()])?.id).toBe(30);
    expect(matchingMarqueeForFragment(fragment({ pageId: null }), [marquee()])).toBeNull();
  });

  it('does not use the compatibility marqueeId as relationship authority', () => {
    expect(matchingMarqueeForFragment(fragment({ marqueeId: null }), [marquee()])?.id).toBe(30);
    expect(matchingMarqueeForFragment(fragment({ marqueeId: 31 }), [marquee()])?.id).toBe(30);
  });

  it('remains unresolved until an independently arriving valid marquee is present', () => {
    const wrongPage = marquee({ id: 31, pageId: 21 });

    expect(matchingMarqueeForFragment(fragment(), [])).toBeNull();
    expect(matchingMarqueeForFragment(fragment(), [wrongPage])).toBeNull();
    expect(matchingMarqueeForFragment(fragment(), [wrongPage, marquee()])?.id).toBe(30);
  });
});


class FakeLiveObjectListService {
  private readonly subjects = new Map<string, BehaviorSubject<unknown[]>>();

  subscribeToTopicTree$<T>(_client: unknown, topicFilters: string[]): Observable<T[]> {
    return this.subjectFor(topicFilters).asObservable() as Observable<T[]>;
  }

  unsubscribeTopicTree(_topicFilters: string[]): void {
    // Deliberately leave the test subject reusable. The lifecycle assertion is
    // about ModelContext keeping its relationship synchronizer alive after
    // transport cleanup.
  }

  emit<T>(topicFilters: string[], values: T[]): void {
    this.subjectFor(topicFilters).next(values);
  }

  private subjectFor(topicFilters: string[]): BehaviorSubject<unknown[]> {
    const key = topicFilters.join('|');
    let subject = this.subjects.get(key);
    if (!subject) {
      subject = new BehaviorSubject<unknown[]>([]);
      this.subjects.set(key, subject);
    }
    return subject;
  }
}

describe('ModelContext Fragment-to-Marquee synchronization lifecycle', () => {
  const marquee: Marquee = {
    id: 30,
    version: 0,
    fragmentId: 10,
    pageId: 20,
    rectangle: { x: 1, y: 2, width: 3, height: 4 }
  } as Marquee;

  const marqueeFragment: Fragment = {
    id: 10,
    pageId: 20,
    marqueeId: 30,
    year: 1830,
    month: 1,
    day: 1,
    sequence: 1,
    version: 0,
    text: 'marquee fragment'
  };

  const imageFragment: Fragment = {
    ...marqueeFragment,
    id: 11,
    imageId: 101,
    marqueeId: null,
    text: 'image fragment'
  };

  function createContext() {
    const liveObjectService = new FakeLiveObjectService();
    const liveObjectListService = new FakeLiveObjectListService();
    const mqtt = { getConnection: () => Promise.resolve({}) };
    const context = new ModelContext(
      mqtt as any,
      liveObjectListService as any,
      liveObjectService as any
    );
    return { context, liveObjectService, liveObjectListService };
  }

  async function settleSubscriptions(): Promise<void> {
    await Promise.resolve();
    await Promise.resolve();
  }

  it('still derives a MARQUEE selection after cleanupTopicTree()', async () => {
    const { context, liveObjectService, liveObjectListService } = createContext();
    const selectedMarqueeIds: Array<number | null> = [];
    const subscription = context.marqueeId$.subscribe(id => selectedMarqueeIds.push(id));

    context.cleanupTopicTree();
    context.setDiaryId(1);
    context.setPageId(20);
    context.setFragmentId(10);
    await settleSubscriptions();

    liveObjectListService.emit(['diaries/diaries/1/20/+'], [marquee]);
    liveObjectService.emit('diaries/fragments/10', marqueeFragment);

    expect(selectedMarqueeIds.at(-1)).toBe(30);
    subscription.unsubscribe();
  });

  it('still clears Marquee selection for an IMAGE Fragment after cleanupTopicTree()', async () => {
    const { context, liveObjectService, liveObjectListService } = createContext();
    let selectedMarqueeId: number | null = null;
    const subscription = context.marqueeId$.subscribe(id => selectedMarqueeId = id);

    context.setMarqueeId(30);
    context.cleanupTopicTree();
    context.setDiaryId(1);
    context.setPageId(20);
    context.setFragmentId(11);
    await settleSubscriptions();

    liveObjectListService.emit(['diaries/diaries/1/20/+'], [marquee]);
    liveObjectService.emit('diaries/fragments/11', imageFragment);

    expect(selectedMarqueeId).toBeNull();
    subscription.unsubscribe();
  });

  it('0102: gives the selected fragment its own marquee whatever marquee was selected first', async () => {
    const { context, liveObjectService, liveObjectListService } = createContext();
    const seen: Array<number | null> = [];
    const subscription = context.selectedFragmentMarquee$.subscribe(m => seen.push(m ? m.id : null));

    context.setDiaryId(1);
    context.setPageId(20);
    context.setMarqueeId(999); // e.g. a marquee click selects the marquee before the fragment
    context.setFragmentId(10);
    await settleSubscriptions();
    liveObjectListService.emit(['diaries/diaries/1/20/+'], [marquee]);
    liveObjectService.emit('diaries/fragments/10', marqueeFragment);
    expect(seen.at(-1)).toBe(30);

    context.setFragmentId(11);
    await settleSubscriptions();
    liveObjectService.emit('diaries/fragments/11', imageFragment);
    expect(seen.at(-1)).toBeNull();
    subscription.unsubscribe();
  });
});


// 0102-DEF: the source toolbar's drag mode (owner decisions 2026-12-25).
describe('ModelContext drag mode (0102)', () => {
  const context = () => new ModelContext(
    { getConnection: () => Promise.resolve({}) } as any,
    new FakeLiveObjectListService() as any,
    new FakeLiveObjectService() as any
  );

  it('starts in Image and cycles Image <-> Marquee in the wide layout (Marquee only when available)', () => {
    const c = context();
    expect(c.dragMode).toBe('image');
    c.cycleDragMode(true);
    expect(c.dragMode).toBe('marquee');
    c.cycleDragMode(true);
    expect(c.dragMode).toBe('image');
    c.cycleDragMode(false);
    expect(c.dragMode).toBe('image');
  });

  it('cycles from a chosen Marquee mode as from Image while the marquee cannot be edited (0104)', () => {
    const c = context();
    c.setSwipeAvailable(true);
    c.cycleDragMode(true); // Image
    c.cycleDragMode(true); // Marquee
    expect(c.dragMode).toBe('marquee');
    c.cycleDragMode(false); // shown as Image, so the next is Swipe
    expect(c.dragMode).toBe('swipe');
  });

  it('defaults to Swipe in the pager and follows the zoom until the user chooses a mode', () => {
    const c = context();
    c.setSwipeAvailable(true);
    expect(c.dragMode).toBe('swipe');
    c.followZoom(false);
    expect(c.dragMode).toBe('image');
    c.followZoom(true);
    expect(c.dragMode).toBe('swipe');

    c.cycleDragMode(true); // the user chooses Image
    expect(c.dragMode).toBe('image');
    c.followZoom(true);
    expect(c.dragMode).toBe('image');
  });

  it('cycles Swipe -> Image -> Marquee in the pager and drops Swipe on leaving it', () => {
    const c = context();
    c.setSwipeAvailable(true);
    c.cycleDragMode(true);
    expect(c.dragMode).toBe('image');
    c.cycleDragMode(true);
    expect(c.dragMode).toBe('marquee');
    c.cycleDragMode(true);
    expect(c.dragMode).toBe('swipe');
    c.setSwipeAvailable(false);
    expect(c.dragMode).toBe('image');
  });

  it('leaves Marquee mode (only) on a new selection', () => {
    const c = context();
    c.setFragmentId(10);
    c.cycleDragMode(true);
    expect(c.dragMode).toBe('marquee');
    c.setFragmentId(10);
    expect(c.dragMode).toBe('marquee');
    c.setFragmentId(11);
    expect(c.dragMode).toBe('image');

    c.setSwipeAvailable(true);
    c.cycleDragMode(true); // image -> marquee
    c.cycleDragMode(true); // marquee -> swipe
    c.setFragmentId(12);
    expect(c.dragMode).toBe('swipe');
  });

  it('keeps editMarqueeMode$ in step with the drag mode', () => {
    const c = context();
    const seen: boolean[] = [];
    const sub = c.editMarqueeMode$.subscribe(v => seen.push(v));
    c.setEditMarqueeMode(true);
    c.setEditMarqueeMode(false);
    expect(seen).toEqual([false, true, false]);
    sub.unsubscribe();
  });
});

class FakeLiveObjectService {
  readonly requestedTopics: string[] = [];
  private readonly subjects = new Map<string, ReplaySubject<unknown | null>>();

  getObjectById$<T>(topic: string, _deserialize: (buf: any) => T): Observable<T | null> {
    this.requestedTopics.push(topic);
    return this.subjectFor(topic).asObservable() as Observable<T | null>;
  }

  unsubscribeTopic(_topic: string): void {
    // ModelContext does not explicitly release Fragment/Image topics here.
  }

  emit<T>(topic: string, value: T | null): void {
    this.subjectFor(topic).next(value);
  }

  private subjectFor(topic: string): ReplaySubject<unknown | null> {
    let subject = this.subjects.get(topic);
    if (!subject) {
      subject = new ReplaySubject<unknown | null>(1);
      this.subjects.set(topic, subject);
    }
    return subject;
  }
}

describe('ModelContext retained Image relationship', () => {
  const image: CatalogueImage = {
    id: 101,
    version: 3,
    relativePath: 'diary-1830/images/image.png',
    mimeType: 'image/png',
    originalFilename: 'image.png',
    width: 1200,
    height: 800,
    checksum: 'a'.repeat(64),
    caption: 'Caption',
    altText: 'Alternative text'
  };

  const imageFragment = (overrides: Partial<Fragment> = {}): Fragment => ({
    id: 10,
    pageId: 20,
    imageId: 101,
    marqueeId: null,
    year: 1830,
    month: 1,
    day: 1,
    sequence: 1,
    version: 0,
    text: 'text',
    ...overrides
  });

  function createContext() {
    const liveObjectService = new FakeLiveObjectService();
    const mqtt = {
      getConnection: () => Promise.reject(new Error('Unexpected MQTT list subscription'))
    };
    const liveObjectListService = {
      subscribeToTopicTree$: () => { throw new Error('Unexpected topic-tree subscription'); },
      unsubscribeTopicTree: () => undefined
    };

    const context = new ModelContext(
      mqtt as any,
      liveObjectListService as any,
      liveObjectService as any
    );

    return { context, liveObjectService };
  }

  it('reactively resolves a selected IMAGE Fragment through diaries/images/<id>', () => {
    const { context, liveObjectService } = createContext();
    const values: Array<CatalogueImage | null> = [];
    const subscription = context.selectedImage$.subscribe(value => values.push(value));

    context.setFragmentId(10);
    liveObjectService.emit('diaries/fragments/10', imageFragment());
    liveObjectService.emit('diaries/images/101', image);

    expect(liveObjectService.requestedTopics).toContain('diaries/images/101');
    expect(values.at(-1)).toEqual(image);

    subscription.unsubscribe();
  });

  it('replays retained Image metadata that is already present when the Fragment reference arrives', () => {
    const { context, liveObjectService } = createContext();
    const values: Array<CatalogueImage | null> = [];
    const subscription = context.selectedImage$.subscribe(value => values.push(value));

    liveObjectService.emit('diaries/images/101', image);
    context.setFragmentId(10);
    liveObjectService.emit('diaries/fragments/10', imageFragment());

    expect(values.at(-1)).toEqual(image);

    subscription.unsubscribe();
  });

  it('propagates retained Image metadata updates for the selected imageId', () => {
    const { context, liveObjectService } = createContext();
    const values: Array<CatalogueImage | null> = [];
    const subscription = context.selectedImage$.subscribe(value => values.push(value));

    context.setFragmentId(10);
    liveObjectService.emit('diaries/fragments/10', imageFragment());
    liveObjectService.emit('diaries/images/101', image);

    const updated = { ...image, version: 4, caption: 'Updated caption' };
    liveObjectService.emit('diaries/images/101', updated);

    expect(values.at(-1)).toEqual(updated);

    subscription.unsubscribe();
  });

  it('emits null for MARQUEE and unattached IMAGE Fragments', () => {
    const { context, liveObjectService } = createContext();
    const values: Array<CatalogueImage | null> = [];
    const subscription = context.selectedImage$.subscribe(value => values.push(value));

    context.setFragmentId(10);
    liveObjectService.emit('diaries/fragments/10', imageFragment({ imageId: 101 }));
    expect(values.at(-1)).toBeNull();

    liveObjectService.emit('diaries/fragments/10', imageFragment({ imageId: null }));
    expect(values.at(-1)).toBeNull();

    subscription.unsubscribe();
  });

  it('turns a retained Image tombstone into null instead of leaving stale metadata', () => {
    const { context, liveObjectService } = createContext();
    const values: Array<CatalogueImage | null> = [];
    const subscription = context.selectedImage$.subscribe(value => values.push(value));

    context.setFragmentId(10);
    liveObjectService.emit('diaries/fragments/10', imageFragment());
    liveObjectService.emit('diaries/images/101', image);
    expect(values.at(-1)).toEqual(image);

    liveObjectService.emit('diaries/images/101', null);
    expect(values.at(-1)).toBeNull();

    subscription.unsubscribe();
  });

  it('switches retained Image subscriptions when the selected Fragment imageId changes', () => {
    const { context, liveObjectService } = createContext();
    const secondImage: CatalogueImage = {
      ...image,
      id: 102,
      relativePath: 'diary-1830/images/second.png',
      originalFilename: 'second.png'
    };
    const values: Array<CatalogueImage | null> = [];
    const subscription = context.selectedImage$.subscribe(value => values.push(value));

    context.setFragmentId(10);
    liveObjectService.emit('diaries/fragments/10', imageFragment());
    liveObjectService.emit('diaries/images/101', image);
    expect(values.at(-1)?.id).toBe(101);

    liveObjectService.emit('diaries/fragments/10', imageFragment({ imageId: 102, version: 1 }));
    expect(values.at(-1)).toBeNull();

    liveObjectService.emit('diaries/images/102', secondImage);
    expect(values.at(-1)?.id).toBe(102);

    subscription.unsubscribe();
  });
});
