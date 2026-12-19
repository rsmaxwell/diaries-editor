import { Injectable } from '@angular/core';
import { ActivatedRouteSnapshot, CanActivate, Router, RouterStateSnapshot, UrlTree } from '@angular/router';
import { AccessTokenService } from './user/token/accessTokenService';

/**
 * 0086-FEAT: only an ADMIN may open the users page. This only decides what the Editor shows; the
 * Responder checks every request itself.
 */
@Injectable({ providedIn: 'root' })
export class AdminGuard implements CanActivate {
  constructor(private router: Router, private accessTokenService: AccessTokenService) { }

  canActivate(_route: ActivatedRouteSnapshot, state: RouterStateSnapshot): boolean | UrlTree {
    if (!this.accessTokenService.getCurrentToken()) {
      return this.router.parseUrl(`/signin?returnUrl=${encodeURIComponent(state.url)}`);
    }
    return this.accessTokenService.isAdmin ? true : this.router.parseUrl('/diaries');
  }
}
