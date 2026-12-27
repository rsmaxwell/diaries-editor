import { Injectable } from "@angular/core";
import { BehaviorSubject, combineLatest, distinctUntilChanged, filter, from, map, Observable, of, shareReplay, startWith, Subject, switchMap } from "rxjs";
import { LiveObjectListService } from "../mqtt/live.object.list.service";
import { Marquee } from "./marquee";
import { MqttService } from "../mqtt/mqtt.service";
import { Diary } from "./diary";
import { Page } from "./page";
import { Fragment, hasAuthoritativePage } from "./fragment";
import { LiveObjectService } from "../mqtt/live.object.service";
import { CatalogueImage } from "./image";

export function matchingMarqueeForFragment(
  fragment: Fragment | null,
  marquees: Marquee[]
): Marquee | null {
  if (!hasAuthoritativePage(fragment)) {
    return null;
  }

  return marquees.find(marquee =>
    marquee.fragmentId === fragment.id &&
    marquee.pageId === fragment.pageId
  ) ?? null;
}

/**
 * 0102-DEF: what a one-finger drag (or mouse drag) on the source image moves.
 * - image: pans the image;
 * - marquee: moves or resizes the selected fragment's marquee (changes data);
 * - swipe: changes panel in the narrow pager (offered only there).
 */
export type DragMode = 'image' | 'marquee' | 'swipe';

@Injectable({ providedIn: 'root' })
export class ModelContext {

  private activeTopicFilters = new Set<string>();

  // Context state   
  private dragModeSubject = new BehaviorSubject<DragMode>('image');
  private swipeAvailableSubject = new BehaviorSubject<boolean>(false);
  /** The user picked the mode with the mode button: automatic switching (zoom, layout) then stops. */
  private dragModeChosen = false;
  private hasSelectedMarqueeSubject = new BehaviorSubject<boolean>(false);
  private deleteButtonClickedSubject = new Subject<void>();
  private diaryIdSubject = new BehaviorSubject<number | null>(null);
  private pageIdSubject = new BehaviorSubject<number | null>(null);
  private fragmentIdSubject = new BehaviorSubject<number | null>(null);
  private marqueeIdSubject = new BehaviorSubject<number | null>(null);  // Can be null

  // Exposed observables for IDs
  readonly dragMode$ = this.dragModeSubject.pipe(distinctUntilChanged());
  readonly swipeAvailable$ = this.swipeAvailableSubject.pipe(distinctUntilChanged());
  readonly editMarqueeMode$ = this.dragMode$.pipe(map(mode => mode === 'marquee'), distinctUntilChanged());
  readonly deleteButtonClicked$ = this.deleteButtonClickedSubject.asObservable();
  readonly title$ = new BehaviorSubject<string>('Fragment');
  readonly diaryId$ = this.diaryIdSubject.asObservable();
  readonly pageId$ = this.pageIdSubject.asObservable();
  readonly fragmentId$ = this.fragmentIdSubject.asObservable();
  readonly marqueeId$ = this.marqueeIdSubject.asObservable();

  readonly hasSelectedPage$ = this.pageId$.pipe(
    map(id => Number.isFinite(id)),
    distinctUntilChanged()
  );

  readonly hasSelectedFragment$ = this.fragmentId$.pipe(
    map(id => Number.isFinite(id)),
    distinctUntilChanged()
  );

  readonly hasSelectedMarquee$ = this.marqueeId$.pipe(
    map(id => Number.isFinite(id)),
    distinctUntilChanged()
  );

  private livePages = new Map<number, Observable<Page>>();
  private liveDiaries = new Map<number, Observable<Diary>>();

  private pageCache = new Map<number, Page>();
  private marqueeCache = new Map<number, Marquee>(); // not a global mqrquee cache, but a current-page marquee cache

  selectedMarquee$: Observable<Marquee | null>;

  /**
   * 0102-DEF: the selected fragment's own marquee on the current page (or null), found in the page's
   * marquees by the root synchronizer below. Unlike selectedMarquee$ it does not depend on the order in
   * which the fragment and marquee selections arrive, so actions offered from it do not flicker.
   */
  private readonly selectedFragmentMarqueeSubject = new BehaviorSubject<Marquee | null>(null);
  readonly selectedFragmentMarquee$: Observable<Marquee | null> = this.selectedFragmentMarqueeSubject.pipe(
    distinctUntilChanged((a, b) => a === b || (!!a && !!b && a.id === b.id && a.version === b.version
      && a.fragmentId === b.fragmentId && a.pageId === b.pageId))
  );
  selectedFragment$: Observable<Fragment | null>;
  selectedImage$: Observable<CatalogueImage | null>;
  selectedPage$: Observable<Page>;
  selectedDiary$: Observable<Diary>;

  pages$: Observable<Page[]>;
  marquees$: Observable<Marquee[]>;
  fragments$: Observable<Fragment[]>;
  selectFragmentsForDate$: Observable<Fragment[]>;

  constructor(
    private mqtt: MqttService,
    private liveObjectListService: LiveObjectListService,
    private liveObjectService: LiveObjectService
  ) {

    this.selectedMarquee$ = this.marqueeId$.pipe(
      distinctUntilChanged(),
      switchMap(id =>
        Number.isFinite(id) ? this.getLiveMarquee$(id as number) : of(null)
      ),
      shareReplay({ bufferSize: 1, refCount: true })
    );

    this.selectedFragment$ = this.fragmentId$.pipe(
      distinctUntilChanged(),
      switchMap(id =>
        Number.isFinite(id) ? this.getLiveFragment$(id as number) : of(null)
      ),
      shareReplay({ bufferSize: 1, refCount: true })
    );

    this.selectedImage$ = this.selectedFragment$.pipe(
      map(fragment =>
        !!fragment &&
        Number.isInteger(fragment.imageId) &&
        (fragment.imageId as number) > 0
          ? fragment.imageId as number
          : null
      ),
      distinctUntilChanged(),
      switchMap(imageId =>
        imageId !== null
          ? this.getLiveImage$(imageId).pipe(startWith(null))
          : of(null)
      ),
      shareReplay({ bufferSize: 1, refCount: true })
    );

    this.selectedPage$ = this.pageId$.pipe(
      filter((id): id is number => Number.isFinite(id)),
      switchMap(id => this.getLivePage$(id))
    );

    this.selectedDiary$ = this.diaryId$.pipe(
      filter((id): id is number => Number.isFinite(id)),
      switchMap(id => this.getLiveDiary$(id))
    );

    this.pages$ = this.diaryId$.pipe(
      filter((id): id is number => Number.isFinite(id)),
      switchMap(id => {
        const topicFilters = [`diaries/diaries/${id}/+`];
        topicFilters.forEach(f => this.activeTopicFilters.add(f));

        return from(this.mqtt.getConnection()).pipe(
          switchMap(client =>
            this.liveObjectListService.subscribeToTopicTree$<Page>(
              client,
              topicFilters,
              buf => JSON.parse(buf.toString()) as Page
            )
          )
        );
      }),
      shareReplay({ bufferSize: 1, refCount: true })
    );

    this.marquees$ = combineLatest([this.diaryId$, this.pageId$]).pipe(
      filter(
        (ids): ids is [number, number] =>
          Number.isFinite(ids[0] as number) && Number.isFinite(ids[1] as number)
      ),
      switchMap(([diaryId, pageId]) => this.getMarqueesForPage$(diaryId, pageId))
    );


    // Root-service relationship synchronizer. cleanupTopicTree() only tears down
    // transport/topic-tree state; it must not permanently disable Fragment ->
    // Marquee selection for later route navigations in the same application.
    combineLatest([this.selectedFragment$, this.marquees$])
      .pipe(
        map(([fragment, marquees]) => {
          const m = hasAuthoritativePage(fragment) ? matchingMarqueeForFragment(fragment, marquees) : null;
          this.selectedFragmentMarqueeSubject.next(m);
          return m ? m.id : null;
        }),
        distinctUntilChanged()
      )
      .subscribe((marqueeId) => this.setMarqueeId(marqueeId));


    // Build the Dayview list for the selected date
    this.fragments$ = this.selectedFragment$.pipe(
      switchMap(selected => {
        if (!selected) return of([] as Fragment[]); // nothing selected → clear list

        const { year: y, month: m, day: d } = selected;
        const topicFilters = [`diaries/dates/${y}/${m}/${d}/+`];
        topicFilters.forEach(f => this.activeTopicFilters.add(f));

        return from(this.mqtt.getConnection()).pipe(
          switchMap(client =>
            this.liveObjectListService.subscribeToTopicTree$<Fragment>(
              client, topicFilters, buf => JSON.parse(buf.toString()) as Fragment
            )
          )
        );
      }),
      shareReplay({ bufferSize: 1, refCount: true })
    );


    this.selectFragmentsForDate$ = combineLatest([
      this.selectedFragment$,
      this.fragments$
    ]).pipe(
      map(([selected, all]) =>
        selected ? all.filter(f =>
          f.year === selected.year &&
          f.month === selected.month &&
          f.day === selected.day
        ) : []
      )
    );

    // Clear caches when context pivots
    this.diaryId$.subscribe(() => {
      this.pageCache.clear();
      this.marqueeCache.clear();
    });
    this.pageId$.subscribe(() => {
      this.marqueeCache.clear();
    });

    // Populate caches from your existing streams
    this.pages$.subscribe(pages => {
      for (const p of pages) this.pageCache.set(p.id, p);
    });

    this.marquees$.subscribe(marquees => {
      for (const m of marquees) this.marqueeCache.set(m.id, m);
    });
  }






  getLiveMarquee$(id: number): Observable<Marquee | null> {
    const topic = `diaries/marquees/${id}`;

    return this.liveObjectService
      .getObjectById$<Marquee>(
        topic,
        buf => JSON.parse(buf.toString()) as Marquee
      )
      .pipe(
        shareReplay({ bufferSize: 1, refCount: true })
      );
  }








  getLiveFragment$(id: number): Observable<Fragment | null> {
    const topic = `diaries/fragments/${id}`;

    return this.liveObjectService
      .getObjectById$<Fragment>(
        topic,
        buf => JSON.parse(buf.toString()) as Fragment
      )
      .pipe(
        shareReplay({ bufferSize: 1, refCount: true })
      );
  }









  getLiveImage$(id: number): Observable<CatalogueImage | null> {
    const topic = `diaries/images/${id}`;

    return this.liveObjectService
      .getObjectById$<CatalogueImage>(
        topic,
        buf => JSON.parse(buf.toString()) as CatalogueImage
      )
      .pipe(
        shareReplay({ bufferSize: 1, refCount: true })
      );
  }



  getLivePage$(id: number): Observable<Page> {
    const cached = this.livePages.get(id);
    if (cached) return cached;

    const topic = `diaries/pages/${id}`;

    const observable$ = this.liveObjectService
      .getObjectById$<Page>(topic, buf => JSON.parse(buf.toString()) as Page) // emits Page | null
      .pipe(
        // Narrow to Page (drops nulls) so the type becomes Observable<Page>
        filter((p): p is Page => p !== null),
        shareReplay({ bufferSize: 1, refCount: true })
      );

    this.livePages.set(id, observable$);   // ✅ types now match
    return observable$;
  }

  /*
   * When we know the id of a page we want to explicitly stop listening to.
   */
  unsubscribePage(id: number): void {
    const topic = `diaries/pages/${id}`;

    if (this.livePages.has(id)) {
      console.log(`ModelContext.unsubscribePage: unsubscribing from ${topic}`);
      this.livePages.delete(id);
      this.liveObjectService.unsubscribeTopic(topic);
    }
  }

  /* 
   * Unsubscribe from all active page topics and clear the entire livePages map.
   * To be when we know we're done with a particular page.
   */
  releaseLivePage(): void {
    this.livePages.forEach((_obs, id) => {
      const topic = `diaries/pages/${id}`;
      console.log(`ModelContext.releaseLivePage: unsubscribing from ${topic}`);
      this.liveObjectService.unsubscribeTopic(topic);
    });

    this.livePages.clear();
  }







  getLiveDiary$(id: number): Observable<Diary> {
    const cached = this.liveDiaries.get(id);
    if (cached) return cached;

    const topic = `diaries/diaries/${id}`;
    const observable$ = this.liveObjectService
      .getObjectById$<Diary>(topic, buf => JSON.parse(buf.toString()) as Diary)
      .pipe(
        filter((d): d is Diary => d !== null),
        shareReplay({ bufferSize: 1, refCount: true })
      );

    this.liveDiaries.set(id, observable$);
    return observable$;
  }

  /*
   * When we know the id of a diary we want to explicitly stop listening to.
   */
  unsubscribeDiary(id: number): void {
    const topic = `diaries/diaries/${id}`;

    if (this.liveDiaries.has(id)) {
      console.log(`ModelContext.unsubscribeDiary: unsubscribing from ${topic}`);
      this.liveDiaries.delete(id);
      this.liveObjectService.unsubscribeTopic(topic);
    }
  }

  /* 
   * Unsubscribe from all active diary topics and clear the entire liveDiaries map.
   * To be used when we know we're done with a particular diary.
   */
  releaseLiveDiary(): void {
    this.liveDiaries.forEach((_obs, id) => {
      const topic = `diaries/diaries/${id}`;
      console.log(`ModelContext.releaseLiveDiary: unsubscribing from ${topic}`);
      this.liveObjectService.unsubscribeTopic(topic);
    });

    this.liveDiaries.clear();
  }

  getDiaries$(): Observable<Diary[]> {
    const topicFilters = [`diaries/diaries/+`];
    topicFilters.forEach(filter => this.activeTopicFilters.add(filter));

    return from(this.mqtt.getConnection()).pipe(
      switchMap(client =>
        this.liveObjectListService.subscribeToTopicTree$<Diary>(client, topicFilters, (buf: Buffer) => {
          return JSON.parse(buf.toString()) as Diary;
        })
      )
    );
  }

  getMarqueesForPage$(diaryId: number, pageId: number) {
    const topicFilters = [`diaries/diaries/${diaryId}/${pageId}/+`];
    topicFilters.forEach(f => this.activeTopicFilters.add(f));

    return from(this.mqtt.getConnection()).pipe(
      switchMap(client =>
        new Observable<Marquee[]>(observer => {
          const sub = this.liveObjectListService
            .subscribeToTopicTree$<Marquee>(client, topicFilters, buf => JSON.parse(buf.toString()))
            .subscribe(observer);

          return () => {
            sub.unsubscribe();
            this.liveObjectListService.unsubscribeTopicTree(topicFilters);
          };
        })
      ),
      // *** HOT + cache it so teardown only happens when everyone really goes away ***
      shareReplay({ bufferSize: 1, refCount: true })
    );
  }

  cleanupTopicTree(): void {
    console.log(`ModelContext.cleanupTopicTree`);

    // This is transport cleanup, not ModelContext lifetime teardown. The
    // root-service Fragment -> Marquee synchronizer must remain active so
    // subsequent route/day-reader selections can derive marqueeId again.
    this.activeTopicFilters.forEach(filter => {
      this.liveObjectListService.unsubscribeTopicTree([filter]);
    });
    this.activeTopicFilters.clear();

    this.pageCache.clear();
    this.marqueeCache.clear();
  }

  // State setters
  setTitle(title: string) {
    this.title$.next(title);
  }

  setDiaryId(id: number | null) {
    if (id === null) { this.diaryIdSubject.next(null); return; }
    if (!Number.isFinite(id)) { console.warn('setDiaryId ignored non-finite value:', id); return; }
    this.diaryIdSubject.next(id);
  }

  setPageId(id: number | null) {
    if (id === null) { this.pageIdSubject.next(null); return; }
    if (!Number.isFinite(id)) { console.warn('setPageId ignored non-finite value:', id); return; }
    this.pageIdSubject.next(id);
  }

  setFragmentId(id: number | null) {
    if (id !== null && !Number.isFinite(id)) { console.warn('setFragmentId ignored non-finite value:', id); return; }
    // 0102-DEF: a new selection leaves Marquee mode (owner 2026-12-25); other modes stay as left.
    if (id !== this.fragmentIdSubject.value) this.leaveMarqueeMode();
    this.fragmentIdSubject.next(id);
  }

  setMarqueeId(id: number | null) {
    if (id === null) {
      this.marqueeIdSubject.next(null);
      this.setEditMarqueeMode(false);
      return;
    }
    if (!Number.isFinite(id)) { console.warn('setMarqueeId ignored non-finite value:', id); return; }
    this.marqueeIdSubject.next(id);
  }

  fireDeleteButtonClick(): void {
    this.deleteButtonClickedSubject.next();
  }

  // ---------------------------------------------------------------------------
  // 0102-DEF: drag mode
  // ---------------------------------------------------------------------------

  get dragMode(): DragMode {
    return this.dragModeSubject.value;
  }

  /**
   * The narrow pager makes Swipe available. It becomes the mode there unless the user has chosen one;
   * leaving the pager drops Swipe for Image.
   */
  setSwipeAvailable(available: boolean): void {
    if (available === this.swipeAvailableSubject.value) return;
    this.swipeAvailableSubject.next(available);
    const mode = this.dragModeSubject.value;
    if (!available && mode === 'swipe') this.dragModeSubject.next('image');
    if (available && mode === 'image' && !this.dragModeChosen) this.dragModeSubject.next('swipe');
  }

  /** The mode button: Swipe (where available) -> Image -> Marquee (where available) -> ... */
  cycleDragMode(marqueeAvailable: boolean): void {
    const order: DragMode[] = [];
    if (this.swipeAvailableSubject.value) order.push('swipe');
    order.push('image');
    if (marqueeAvailable) order.push('marquee');
    // 0104-CHG: a chosen Marquee mode shows as Image while the marquee cannot be edited; cycle from there.
    const current = !marqueeAvailable && this.dragModeSubject.value === 'marquee' ? 'image' : this.dragModeSubject.value;
    const index = order.indexOf(current);
    this.dragModeChosen = true;
    this.dragModeSubject.next(order[(index + 1) % order.length]);
  }

  /**
   * The image was zoomed or fitted. Until the user chooses a mode, the pager swipes at Fit page and
   * pans once zoomed in (the 0085 behaviour, now visible on the mode button).
   */
  followZoom(atFitPage: boolean): void {
    if (this.dragModeChosen || !this.swipeAvailableSubject.value) return;
    const mode = this.dragModeSubject.value;
    if (mode === 'marquee') return;
    const next: DragMode = atFitPage ? 'swipe' : 'image';
    if (mode !== next) this.dragModeSubject.next(next);
  }

  leaveMarqueeMode(): void {
    if (this.dragModeSubject.value === 'marquee') this.dragModeSubject.next('image');
  }

  toggleEditMarqueeMode(): void {
    this.setEditMarqueeMode(this.dragModeSubject.value !== 'marquee');
  }

  setEditMarqueeMode(value: boolean): void {
    if (value) {
      this.dragModeChosen = true;
      this.dragModeSubject.next('marquee');
    } else {
      this.leaveMarqueeMode();
    }
  }

  getEditMarqueeMode(): boolean {
    return this.dragModeSubject.value === 'marquee';
  }

  setHasSelectedMarquee(value: boolean): void {
    this.hasSelectedMarqueeSubject.next(value);

    // Optional: if no marquee is selected, force edit mode off.
    if (!value) {
      this.setEditMarqueeMode(false);
    }
  }

  // PUBLIC SYNC GETTERS (used by DayviewComponent.goToFragment)
  getPageById(id: number): Page | undefined {
    return this.pageCache.get(id);
  }

  getMarqueeById(id: number): Marquee | undefined {
    return this.marqueeCache.get(id);
  }

}

