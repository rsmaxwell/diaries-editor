import { Subject } from 'rxjs';
import { EditorSignOutService } from '../signout/editor-sign-out.service';
import { AccessTokenService } from './accessTokenService';
import { RefreshTokenService } from './refreshTokenService';
import { TokenRequestor } from '../tokenRequestor';
import { RefreshTokenReply } from '../../model/refresh.token';
import { RpcService, RpcError, StaleAuthenticationError } from '../../mqtt/rpc.service';

describe('0060 authentication lifecycle', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  let access: AccessTokenService;
  let refresh: RefreshTokenService;
  let requestor: TokenRequestor;
  let reply: Subject<RefreshTokenReply>;
  let router: any;
  let saved: Map<string, string | null>;
  const keys = ['accessToken', 'refreshToken', 'accessToken.userId', 'accessToken.username',
    'accessToken.knownAs', 'accessToken.sessionId', 'diaries.sessionId'];

  function establish(label: string): void {
    access.beginAuthentication();
    access.setToken(label);
    refresh.setToken(label + '-refresh');
    access.setUserInfo(1, 'editor', 'Editor', label + '-session');
    sessionStorage.setItem('diaries.sessionId', label + '-session');
  }

  beforeEach(() => {
    saved = new Map(keys.map(key => [key, sessionStorage.getItem(key)]));
    keys.forEach(key => sessionStorage.removeItem(key));
    refresh = new RefreshTokenService();
    access = new AccessTokenService(refresh);
    reply = new Subject<RefreshTokenReply>();
    router = { navigate: vi.fn().mockName('navigate'), url: '/diaries' };
    requestor = new TokenRequestor(access, refresh,
      { refreshToken$: () => reply } as any, router, access);
    establish('old');
  });

  afterEach(() => {
    requestor.stop();
    (access as any).channel?.close();
    saved.forEach((value, key) => value === null ? sessionStorage.removeItem(key) : sessionStorage.setItem(key, value));
  });

  it('clears tab credentials, identity and session id and stops the timer', async () => {
    sessionStorage.setItem('0060-unrelated', 'keep');
    requestor.start(30);
    requestor.endSession();
    await vi.advanceTimersByTimeAsync(60000);
    expect(keys.every(key => sessionStorage.getItem(key) === null)).toBe(true);
    expect(access.getCurrentToken()).toBeNull();
    expect(refresh.getCurrentToken()).toBeNull();
    expect(access.userId).toBeNull();
    expect(access.sessionId).toBeNull();
    expect(requestor.refreshSub).toBeUndefined();
    expect(sessionStorage.getItem('0060-unrelated')).toBe('keep');
    sessionStorage.removeItem('0060-unrelated');
  });

  it('ignores a late periodic refresh success after teardown', () => {
    requestor.sendRefreshRequest().subscribe();
    requestor.endSession();
    reply.next(new RefreshTokenReply('obsolete', 30));
    expect(access.getCurrentToken()).toBeNull();
    expect(requestor.refreshSub).toBeUndefined();
  });

  it('ignores a late refresh failure after another sign-in', () => {
    requestor.sendRefreshRequest().subscribe();
    requestor.endSession();
    establish('new');
    reply.error(new Error('obsolete failure'));
    expect(access.getCurrentToken()).toBe('new');
    expect(refresh.getCurrentToken()).toBe('new-refresh');
    expect(router.navigate).not.toHaveBeenCalled();
  });

  it('starts the timer after a startup refresh with the default period', () => {
    requestor.sendRefreshRequest().subscribe();
    reply.next(new RefreshTokenReply('fresh', 30));
    reply.complete();
    expect(access.getCurrentToken()).toBe('fresh');
    expect(requestor.refreshSub?.closed).toBe(false);
  });

  it('defers periodic authentication teardown during sign-out and aborts the attempt', async () => {
    const coordinator = new EditorSignOutService(undefined, undefined, access);
    const end = vi.fn().mockName('end');
    coordinator.register({
      freeze: () => {}, settle: async () => {}, hasUnsavedEdits: () => true,
      save: async () => {}, resume: () => {}, releaseLocks: async () => {
        requestor.sendRefreshRequest().subscribe();
        reply.error(new Error('refresh failed'));
      }
    });
    await expect(coordinator.signOut(async () => 'discard', end))
      .rejects.toThrowError('Authentication recovery failed during sign out');
    expect(end).not.toHaveBeenCalled();
    expect(access.getCurrentToken()).toBe('old');
    expect(router.navigate).not.toHaveBeenCalled();
    expect(access.deferSignOutAuthenticationFailure()).toBe(false);
  });

  it('propagates failed RPC refresh during sign-out without automatic teardown', () => {
    const protection = access.protectSignOut();
    const rpc = new RpcService({ getConnection: () => new Promise(() => {}) } as any,
      {} as any, access, refresh, router);
    const initial = new Subject<unknown>();
    vi.spyOn(rpc as any, 'rpcRequest').mockReturnValue(initial);
    vi.spyOn(rpc, 'refreshToken$').mockReturnValue(reply);
    const error = vi.fn().mockName('error');
    (rpc as any).authorisedRpcRequest({}, 'reply', {}, () => null).subscribe({ error });
    initial.error(new RpcError(401, 'expired'));
    reply.error(new RpcError(401, 'refresh rejected'));
    expect(error).toHaveBeenCalledWith(expect.any(RpcError));
    expect(access.getCurrentToken()).toBe('old');
    expect(router.navigate).not.toHaveBeenCalled();
    expect(() => protection.assertHealthy()).toThrowError('Authentication recovery failed during sign out');
    protection.release();
  });

  it('retains normal authentication teardown outside sign-out', () => {
    requestor.sendRefreshRequest().subscribe();
    reply.error(new Error('refresh failed'));
    expect(access.getCurrentToken()).toBeNull();
    expect(refresh.getCurrentToken()).toBeNull();
    expect(router.navigate).toHaveBeenCalledWith(['/signin']);
  });

  for (const failure of [false, true]) {
    it(`rejects obsolete RPC refresh ${failure ? 'failure' : 'success'} without retry or redirect`, () => {
      const rpc = new RpcService({ getConnection: () => new Promise(() => {}) } as any,
        {} as any, access, refresh, router);
      const initial = new Subject<unknown>();
      const send = vi.spyOn(rpc as any, 'rpcRequest').mockReturnValue(initial);
      vi.spyOn(rpc, 'refreshToken$').mockReturnValue(reply);
      const error = vi.fn().mockName('error');
      (rpc as any).authorisedRpcRequest({}, 'reply', {}, () => null).subscribe({ error });
      initial.error(new RpcError(401, 'expired'));
      requestor.endSession();
      establish('new');
      if (failure) reply.error(new Error('obsolete'));
      else reply.next(new RefreshTokenReply('obsolete', 30));
      expect(error).toHaveBeenCalledWith(expect.any(StaleAuthenticationError));
      expect(send).toHaveBeenCalledTimes(1);
      expect(access.getCurrentToken()).toBe('new');
      expect(router.navigate).not.toHaveBeenCalled();
    });
  }
  // ---------------------------------------------------------------------------
  // 0070-FEAT E3: signing in again in place
  // ---------------------------------------------------------------------------

  it('0070: a failed refresh asks the same user to sign in again in place, keeping the tab session id', () => {
    const reauth = { inProgress: false, signInAgain: vi.fn().mockName('signInAgain').mockResolvedValue(true) };
    const inPlace = new TokenRequestor(access, refresh, { refreshToken$: () => reply } as any, router, access, reauth as any);
    inPlace.sendRefreshRequest().subscribe();
    reply.error(new Error('refresh failed'));
    expect(reauth.signInAgain).toHaveBeenCalledWith({ userId: 1, username: 'editor', knownAs: 'Editor' }, '/diaries');
    expect(access.getCurrentToken()).toBeNull();
    expect(refresh.getCurrentToken()).toBeNull();
    expect(sessionStorage.getItem('diaries.sessionId')).toBe('old-session');
    expect(router.navigate).not.toHaveBeenCalled();
    inPlace.stop();
  });

  it('0070: a rejected request asks the same user to sign in again in place, once', () => {
    const reauth = { inProgress: false, signInAgain: vi.fn().mockName('signInAgain').mockResolvedValue(true) };
    const rpc = new RpcService({ getConnection: () => new Promise(() => {}) } as any,
      {} as any, access, refresh, router, reauth as any);
    (rpc as any).redirectToSignin();
    expect(reauth.signInAgain).toHaveBeenCalledWith({ userId: 1, username: 'editor', knownAs: 'Editor' }, '/diaries');
    expect(sessionStorage.getItem('diaries.sessionId')).toBe('old-session');
    reauth.inProgress = true;
    (rpc as any).redirectToSignin();
    expect(reauth.signInAgain).toHaveBeenCalledTimes(1);
    expect(router.navigate).not.toHaveBeenCalled();
  });

});
