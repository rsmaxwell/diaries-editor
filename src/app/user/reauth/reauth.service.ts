import { Injectable, Optional } from '@angular/core';
import { Dialog } from '@angular/cdk/dialog';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { REAUTH_TITLE_ID, ReauthDialogComponent, ReauthIdentity, ReauthResult } from './reauth-dialog.component';

/**
 * 0070-FEAT E3 (owner decision D1): when the session ends involuntarily (a failed token
 * refresh or a rejected request), ask the same user to sign in again in a dialog over the
 * editor, so nothing is closed and no draft is lost. "Sign in as someone else" (or no known
 * identity) falls back to the sign-in page; drafts stay in this tab for the same user only.
 */
@Injectable({ providedIn: 'root' })
export class ReauthService {
  private pending: Promise<boolean> | null = null;

  constructor(private readonly router: Router, @Optional() private readonly dialog?: Dialog) {}

  get inProgress(): boolean {
    return this.pending !== null;
  }

  /** Never opens a second dialog; resolves true when the same user signed in again. */
  signInAgain(identity: ReauthIdentity | null, returnUrl: string): Promise<boolean> {
    if (this.pending) return this.pending;
    if (!identity || !this.dialog) {
      void this.router.navigate(['/signin'], { queryParams: { returnUrl } });
      return Promise.resolve(false);
    }
    // 0061-FEAT: the CDK dialog with the shared frame (was Angular Material's dialog).
    const ref = this.dialog.open<ReauthResult, ReauthIdentity, ReauthDialogComponent>(ReauthDialogComponent, {
      data: identity,
      disableClose: true,
      autoFocus: 'first-tabbable',
      restoreFocus: true,
      ariaLabelledBy: REAUTH_TITLE_ID,
      width: 'min(28rem, 92vw)',
      panelClass: 'reauth-dialog'
    });
    this.pending = firstValueFrom(ref.closed, { defaultValue: undefined }).then(result => {
      this.pending = null;
      if (result === 'signed-in') return true;
      void this.router.navigate(['/signin'], { queryParams: { returnUrl } });
      return false;
    });
    return this.pending;
  }
}
