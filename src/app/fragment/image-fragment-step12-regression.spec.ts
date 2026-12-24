import { BehaviorSubject, of, Subject, throwError } from 'rxjs';

import { RpcError } from '../mqtt/rpc.service';
import { Fragment } from '../model/fragment';
import { FragmentComponent } from './fragment.component';
import { ImageFragmentActionStateService } from './image-fragment-action-state.service';

describe('Step 12 Fragment focused regression', () => {
  const marquee: Fragment = {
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

  const image: Fragment = {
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

  it('enables Select image for any page fragment and Clear image only when it has an Image (0093-CHG)', async () => {
    const selectedFragment$ = new BehaviorSubject<Fragment | null>(marquee);
    const selectedPage$ = new BehaviorSubject<any>({ id: 22, diaryId: 11 });
    const selectedDiary$ = new BehaviorSubject<any>({ id: 11, name: 'diary-1830' });
    const state = new ImageFragmentActionStateService({
      selectedFragment$,
      selectedPage$,
      selectedDiary$
    } as any);

    let canSelect = false;
    let canClear = false;
    const selectSub = state.canSelectOrReplaceImage$.subscribe(value => canSelect = value);
    const clearSub = state.canClearImage$.subscribe(value => canClear = value);

    // 0093-CHG: a fragment with a Marquee and no Image may select one.
    expect(canSelect).toBe(true);
    expect(canClear).toBe(false);

    selectedFragment$.next(image);
    expect(canSelect).toBe(true);
    expect(canClear).toBe(true);

    selectedFragment$.next({ ...image, imageId: null });
    expect(canSelect).toBe(true);
    expect(canClear).toBe(false);

    selectedFragment$.next(null);
    expect(canSelect).toBe(false);
    expect(canClear).toBe(false);

    selectSub.unsubscribe();
    clearSub.unsubscribe();
  });

  it('uses failed-edit unlock fallback when a confirmed Clear Image update fails', async () => {
    const selectedFragment$ = new BehaviorSubject<Fragment | null>({ ...image });
    const selectedPage$ = new BehaviorSubject<any>({ id: 22, diaryId: 11 });
    const selectedDiary$ = new BehaviorSubject<any>({ id: 11, name: 'diary-1830' });
    const liveFragment$ = new BehaviorSubject<Fragment | null>({
      ...image,
      version: 8,
      lock: {
        lockUserId: 1,
        lockUserName: 'editor',
        lockKnownAs: 'Editor',
        lockTimeStamp: 123456,
        lockSessionId: 'session-1'
      }
    });
    const closed$ = new Subject<boolean>();

    const modelContext = {
      selectedFragment$,
      selectedPage$,
      selectedDiary$,
      fragments$: new BehaviorSubject<Fragment[]>([{ ...image }]),
      getLiveFragment$: vi.fn().mockName('getLiveFragment$').mockReturnValue(liveFragment$.asObservable()),
      setPageId: vi.fn().mockName('setPageId'),
      setFragmentId: vi.fn().mockName('setFragmentId'),
      setMarqueeId: vi.fn().mockName('setMarqueeId')
    };
    const dialog = {
      open: vi.fn().mockName('open').mockReturnValue({ closed: closed$.asObservable() })
    };
    const rpcService = {
      updateImageReference$: vi.fn().mockName('updateImageReference$').mockReturnValue(
        throwError(() => new RpcError(409, 'Synthetic lock conflict'))
      )
    };
    const alertService = {
      info: vi.fn().mockName('info'),
      warning: vi.fn().mockName('warning'),
      error: vi.fn().mockName('error')
    };
    const fragmentLockService = {
      lockFragmentForEdit: vi.fn().mockName('lockFragmentForEdit').mockResolvedValue(true),
      unlockFragmentAfterFailedEdit: vi.fn().mockName('unlockFragmentAfterFailedEdit').mockResolvedValue(undefined),
      unlockFragment: vi.fn().mockName('unlockFragment').mockResolvedValue(undefined)
    };
    const actionState = {
      tryBeginImageMutation: vi.fn().mockName('tryBeginImageMutation').mockReturnValue(true),
      endImageMutation: vi.fn().mockName('endImageMutation')
    };

    const component = new FragmentComponent(
      { snapshot: { paramMap: { get: () => null } } } as any,
      { navigate: vi.fn().mockName('navigate') } as any,
      {} as any,
      {} as any,
      modelContext as any,
      dialog as any,
      rpcService as any,
      alertService as any,
      fragmentLockService as any,
      actionState as any
    );

    const operation = component.onClearImageForFragmentClick();
    for (let i = 0; i < 4 && !(vi.mocked(dialog.open).mock.calls.length > 0); i++) {
      await Promise.resolve();
    }
    expect(dialog.open).toHaveBeenCalledTimes(1);

    closed$.next(true);
    closed$.complete();
    await operation;

    expect(fragmentLockService.lockFragmentForEdit).toHaveBeenCalledTimes(1);

    expect(fragmentLockService.lockFragmentForEdit).toHaveBeenCalledWith(84);
    expect(rpcService.updateImageReference$).toHaveBeenCalledTimes(1);
    expect(vi.mocked(rpcService.updateImageReference$).mock.lastCall![1]).toBeNull();
    expect(fragmentLockService.unlockFragmentAfterFailedEdit).toHaveBeenCalledExactlyOnceWith(84);
    expect(fragmentLockService.unlockFragment).not.toHaveBeenCalled();
    expect(selectedFragment$.value?.imageId).toBe(101);
    expect(alertService.error).toHaveBeenCalledWith(
      'The Image reference was not changed because this Fragment is locked or conflicts with another edit. Refresh and try again.'
    );
  });
});
