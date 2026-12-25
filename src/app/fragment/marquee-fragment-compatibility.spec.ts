import { BehaviorSubject, of } from 'rxjs';

import { AddFragmentRequest, Fragment } from '../model/fragment';
import { Marquee } from '../model/marquee';
import { Rectangle } from '../utilities/rectangle';
import { FragmentComponent } from './fragment.component';
import { ImageViewerComponent } from './image-viewer/image-viewer.component';

describe('MARQUEE Fragment compatibility after Fragment authoring', () => {
  const fragment: Fragment = {
    id: 33,
    pageId: 22,
    imageId: null,
    marqueeId: 44,
    year: 1830,
    month: 2,
    day: 3,
    sequence: 1000,
    version: 4,
    text: 'Marquee transcription'
  };

  const marquee = new Marquee(44, 2, 33, 22, new Rectangle(100, 120, 500, 400));

  it('keeps existing MARQUEE creation on addFragment with no Image identity fields', async () => {
    const created: Fragment = {
      ...fragment,
      id: 34,
      marqueeId: 45,
      sequence: 2000,
      version: 0,
      text: ''
    };
    const rpcService = {
      addFragment$: vi.fn().mockName('addFragment$').mockReturnValue(of(created))
    };
    const modelContext = {
      selectedFragment$: new BehaviorSubject<Fragment | null>(fragment),
      fragments$: new BehaviorSubject<Fragment[]>([fragment]),
      setFragmentId: vi.fn().mockName('setFragmentId'),
      setMarqueeId: vi.fn().mockName('setMarqueeId')
    };
    const router = { navigate: vi.fn().mockName('navigate'), url: '/diary/11/22/33' };
    const alertService = { info: vi.fn().mockName('info'), error: vi.fn().mockName('error') };

    const component = new ImageViewerComponent(
      router as any,
      rpcService as any,
      alertService as any,
      {} as any,
      modelContext as any,
      {} as any,
      {} as any
    );
    (component as any).diary = { id: 11 };
    (component as any).page = { id: 22, width: 1000, height: 1500 };

    (component as any).onAddButtonClick();
    await Promise.resolve();
    await Promise.resolve();

    expect(rpcService.addFragment$).toHaveBeenCalledTimes(1);
    const request = vi.mocked(rpcService.addFragment$).mock.lastCall![0] as AddFragmentRequest;
    expect(request.pageId).toBe(22);
    expect(request.year).toBe(1830);
    expect(request.month).toBe(2);
    expect(request.day).toBe(3);
    expect(request.sequence).toBe(2000);
    expect(Object.hasOwn(request, 'imageId')).toBe(false);
    expect(Object.hasOwn(request, 'type')).toBe(false);
    expect(modelContext.setFragmentId).toHaveBeenCalledExactlyOnceWith(34);
    expect(modelContext.setMarqueeId).toHaveBeenCalledExactlyOnceWith(45);
  });

  it('keeps existing MARQUEE edit selection on marquee mode and never invokes Image-reference mutation', async () => {
    const selectedFragment$ = new BehaviorSubject<Fragment | null>(fragment);
    const selectedPage$ = new BehaviorSubject<any>({ id: 22, diaryId: 11 });
    const selectedMarquee$ = new BehaviorSubject<Marquee | null>(marquee);
    const modelContext = {
      selectedFragment$,
      selectedPage$,
      selectedMarquee$,
      selectedFragmentMarquee$: selectedMarquee$,
      toggleEditMarqueeMode: vi.fn().mockName('toggleEditMarqueeMode')
    };
    const rpcService = { updateImageReference$: vi.fn().mockName('updateImageReference$') };

    const component = new FragmentComponent(
      { snapshot: { paramMap: { get: () => null } } } as any,
      { navigate: vi.fn().mockName('navigate') } as any,
      {} as any,
      {} as any,
      modelContext as any,
      {} as any,
      rpcService as any,
      { error: vi.fn().mockName('error') } as any,
      {} as any,
      {} as any
    );

    await component.onEditMarqueeClick();

    expect(modelContext.toggleEditMarqueeMode).toHaveBeenCalledTimes(1);
    expect(rpcService.updateImageReference$).not.toHaveBeenCalled();
  });

  it('keeps existing MARQUEE Fragment deletion on deleteFragment and never cascades to deleteImage', async () => {
    const selectedFragment$ = new BehaviorSubject<Fragment | null>(fragment);
    const rpcService = {
      deleteFragment$: vi.fn().mockName('deleteFragment$').mockReturnValue(of(33)),
      deleteImage$: vi.fn().mockName('deleteImage$')
    };
    const modelContext = {
      selectedFragment$,
      setFragmentId: vi.fn().mockName('setFragmentId'),
      setMarqueeId: vi.fn().mockName('setMarqueeId')
    };
    const router = { navigate: vi.fn().mockName('navigate'), url: '/diary/11/22/33' };
    const alertService = { info: vi.fn().mockName('info'), error: vi.fn().mockName('error') };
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

    await (component as any).deleteSelectedFragment();

    expect(fragmentLockService.lockFragmentForEdit).toHaveBeenCalledTimes(1);

    expect(fragmentLockService.lockFragmentForEdit).toHaveBeenCalledWith(33);
    expect(rpcService.deleteFragment$).toHaveBeenCalledExactlyOnceWith(33);
    expect(rpcService.deleteImage$).not.toHaveBeenCalled();
    expect(alertService.info).not.toHaveBeenCalledWith(expect.stringMatching(/Catalogued Image/));
    expect(modelContext.setMarqueeId).toHaveBeenCalledExactlyOnceWith(null);
    expect(modelContext.setFragmentId).toHaveBeenCalledExactlyOnceWith(null);
  });
});
