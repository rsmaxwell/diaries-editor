import { Injectable } from "@angular/core";
import { catchError, defer, interval, Observable, of, Subscription, switchMap } from "rxjs";
import { AccessTokenService } from "./token/accessTokenService";
import { Router } from "@angular/router";
import { RpcService } from "../mqtt/rpc.service";
import { RefreshTokenReply } from "../model/refresh.token";
import { RefreshTokenService } from "./token/refreshTokenService";
import { ReauthService } from "./reauth/reauth.service";


@Injectable({ providedIn: 'root' })
export class TokenRequestor {

  refreshSub?: Subscription;

  refreshPeriod = 30;

  constructor(
    private accessToken: AccessTokenService,
    private refreshToken: RefreshTokenService,
    private rpcService: RpcService,
    private router: Router,
    private accessTokenService: AccessTokenService,
    private reauth?: ReauthService
  ) { }

  sendRefreshRequest(): Observable<string> {
    return defer(() => {
      const generation = this.accessToken.authenticationGeneration;
      if (!this.refreshToken.getCurrentToken()) {
        this.stop();
        return of('ignored');
      }
      return this.rpcService.refreshToken$().pipe(
        switchMap((reply: RefreshTokenReply) => {
          if (generation !== this.accessToken.authenticationGeneration) return of('ignored');
          this.accessTokenService.setToken(reply.accessToken);
          if (!this.refreshSub || this.refreshSub.closed || this.refreshPeriod !== reply.refreshPeriod) {
            this.start(reply.refreshPeriod);
          }
          return of('ok');
        }),
        catchError(err => {
          if (generation !== this.accessToken.authenticationGeneration) return of('ignored');
          console.log(`TokenRequestor: sendRefreshRequest: error: ${err}`);
          if (this.accessToken.deferSignOutAuthenticationFailure?.()) return of('failed');
          this.stop();
          if (this.reauth) {
            // 0070-FEAT E3: sign in again in place; the editor and its draft stay open.
            const identity = this.accessToken.endSessionForReauthentication();
            void this.reauth.signInAgain(identity, this.router.url || '/');
          } else {
            this.accessToken.clearSession();
            void this.router.navigate(['/signin']);
          }
          return of('failed');
        })
      );
    });
  }

  /** Authentication-only teardown; the caller must first settle edits and locks. */
  endSession(): void {
    this.stop();
    this.accessToken.clearSession();
  }

  start(refreshInterval: number): void {
    console.log(`TokenRequestor.start: ${new Date().toISOString()}`);
    console.log(`TokenRequestor.start: refreshInterval: ${refreshInterval} seconds`);
    this.stop();  // prevent duplicates
    this.refreshPeriod = refreshInterval;

    this.refreshSub = interval(refreshInterval * 1000)
      .pipe(
        switchMap(() => this.sendRefreshRequest())
      )
      .subscribe();
  }

  stop(): void {
    this.refreshSub?.unsubscribe();
    this.refreshSub = undefined;
  }
}
