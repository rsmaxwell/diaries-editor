import { TestBed } from '@angular/core/testing';
import { AccessTokenService } from './accessTokenService';

/** 0086-FEAT: the session keeps the role from the sign-in reply (for menus only). */
describe('AccessTokenService role', () => {
  let service: AccessTokenService;

  beforeEach(() => {
    sessionStorage.removeItem('accessToken.role');
    TestBed.configureTestingModule({});
    service = TestBed.inject(AccessTokenService);
  });

  afterEach(() => service.clearUserInfo());

  it('stores the role with the user info and clears it with them', () => {
    service.setUserInfo(5, 'richard', 'Richard', 'session-1', 'ADMIN');
    expect(service.role).toBe('ADMIN');
    expect(service.isAdmin).toBeTrue();
    expect(sessionStorage.getItem('accessToken.role')).toBe('ADMIN');

    service.clearUserInfo();
    expect(service.role).toBeNull();
    expect(service.isAdmin).toBeFalse();
    expect(sessionStorage.getItem('accessToken.role')).toBeNull();
  });

  it('treats a missing role as not ADMIN', () => {
    service.setUserInfo(7, 'alice', 'Alice', 'session-2');
    expect(service.role).toBeNull();
    expect(service.isAdmin).toBeFalse();
  });
});
