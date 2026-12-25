import { BehaviorSubject, of } from 'rxjs';

import { Fragment } from '../model/fragment';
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

  // 0102-DEF: creation (now the merged Add fragment, with a default marquee and no Image identity fields) is
  // covered in fragment.component.spec.ts; the Move/resize toggle became the drag mode (model-context.spec.ts).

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
