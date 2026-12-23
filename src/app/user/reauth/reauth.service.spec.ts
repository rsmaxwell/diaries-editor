import { of } from 'rxjs';
import { ReauthService } from './reauth.service';

describe('ReauthService (0070 E3)', () => {
  const identity = { userId: 7, username: 'richard', knownAs: 'Richard' };
  let router: { navigate: jasmine.Spy };
  let dialog: { open: jasmine.Spy };

  beforeEach(() => {
    router = { navigate: jasmine.createSpy('navigate').and.resolveTo(true) };
    dialog = { open: jasmine.createSpy('open') };
  });

  it('opens one dialog and stays on the page when the same user signs in again', async () => {
    dialog.open.and.returnValue({ afterClosed: () => of('signed-in') });
    const service = new ReauthService(router as any, dialog as any);
    const first = service.signInAgain(identity, '/diary/1');
    const second = service.signInAgain(identity, '/diary/1');
    expect(dialog.open).toHaveBeenCalledTimes(1);
    expect(dialog.open.calls.mostRecent().args[1].data).toEqual(identity);
    expect(await first).toBeTrue();
    expect(await second).toBeTrue();
    expect(router.navigate).not.toHaveBeenCalled();
    expect(service.inProgress).toBeFalse();
  });

  it('goes to the sign-in page for someone else', async () => {
    dialog.open.and.returnValue({ afterClosed: () => of('other-user') });
    const service = new ReauthService(router as any, dialog as any);
    expect(await service.signInAgain(identity, '/diary/1')).toBeFalse();
    expect(router.navigate).toHaveBeenCalledWith(['/signin'], { queryParams: { returnUrl: '/diary/1' } });
  });

  it('goes to the sign-in page when nobody was signed in', async () => {
    const service = new ReauthService(router as any, dialog as any);
    expect(await service.signInAgain(null, '/diaries')).toBeFalse();
    expect(dialog.open).not.toHaveBeenCalled();
    expect(router.navigate).toHaveBeenCalledWith(['/signin'], { queryParams: { returnUrl: '/diaries' } });
  });
});
