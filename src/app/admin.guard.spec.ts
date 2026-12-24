import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree } from '@angular/router';

import { AdminGuard } from './admin.guard';
import { AccessTokenService } from './user/token/accessTokenService';

/** 0086-FEAT: the users page is for ADMIN only. */
describe('AdminGuard', () => {
  const state = { url: '/users' } as RouterStateSnapshot;
  const route = {} as ActivatedRouteSnapshot;

  function guardWith(token: string | null, isAdmin: boolean): AdminGuard {
    TestBed.configureTestingModule({
      providers: [{ provide: AccessTokenService, useValue: { getCurrentToken: () => token, isAdmin } }]
    });
    return TestBed.inject(AdminGuard);
  }

  it('lets an ADMIN in', () => {
    expect(guardWith('t', true).canActivate(route, state)).toBe(true);
  });

  it('sends other signed-in users to the diaries', () => {
    const result = guardWith('t', false).canActivate(route, state) as UrlTree;
    expect(TestBed.inject(Router).serializeUrl(result)).toBe('/diaries');
  });

  it('sends a signed-out visitor to sign in', () => {
    const result = guardWith(null, false).canActivate(route, state) as UrlTree;
    expect(TestBed.inject(Router).serializeUrl(result)).toBe('/signin?returnUrl=%2Fusers');
  });
});
