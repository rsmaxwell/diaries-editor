import type { Mock } from 'vitest';
import { of } from 'rxjs';
import { ReauthService } from './reauth.service';

describe('ReauthService (0070 E3)', () => {
  const identity = { userId: 7, username: 'richard', knownAs: 'Richard' };
  let router: { navigate: Mock; };
  let dialog: { open: Mock; };

  beforeEach(() => {
    router = { navigate: vi.fn().mockName('navigate').mockResolvedValue(true) };
    dialog = { open: vi.fn().mockName('open') };
  });

  it('opens one dialog and stays on the page when the same user signs in again', async () => {
    dialog.open.mockReturnValue({ afterClosed: () => of('signed-in') });
    const service = new ReauthService(router as any, dialog as any);
    const first = service.signInAgain(identity, '/diary/1');
    const second = service.signInAgain(identity, '/diary/1');
    expect(dialog.open).toHaveBeenCalledTimes(1);
    expect(vi.mocked(dialog.open).mock.lastCall![1].data).toEqual(identity);
    expect(await first).toBe(true);
    expect(await second).toBe(true);
    expect(router.navigate).not.toHaveBeenCalled();
    expect(service.inProgress).toBe(false);
  });

  it('goes to the sign-in page for someone else', async () => {
    dialog.open.mockReturnValue({ afterClosed: () => of('other-user') });
    const service = new ReauthService(router as any, dialog as any);
    expect(await service.signInAgain(identity, '/diary/1')).toBe(false);
    expect(router.navigate).toHaveBeenCalledWith(['/signin'], { queryParams: { returnUrl: '/diary/1' } });
  });

  it('goes to the sign-in page when nobody was signed in', async () => {
    const service = new ReauthService(router as any, dialog as any);
    expect(await service.signInAgain(null, '/diaries')).toBe(false);
    expect(dialog.open).not.toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalledWith(['/signin'], { queryParams: { returnUrl: '/diaries' } });
  });
});
