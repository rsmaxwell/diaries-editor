import { Inject, Injectable, Optional } from '@angular/core';
import { DOCUMENT, Location } from '@angular/common';
import { MatDialog } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AlertService } from '../../alerts/alert.service';
import { TokenRequestor } from '../tokenRequestor';
import { EditorSignOutService } from './editor-sign-out.service';
import { SignOutConfirmationComponent } from './sign-out-confirmation.component';
import { SignOutChoice } from './sign-out-coordinator';
import { DraftStore } from '../../drafts/draft-store';

@Injectable({ providedIn: 'root' })
export class SignOutActionService {
  private running = false;

  constructor(private readonly coordinator: EditorSignOutService,
    private readonly dialog: MatDialog,
    private readonly tokens: TokenRequestor,
    private readonly router: Router,
    private readonly alerts: AlertService,
    private readonly location: Location,
    @Inject(DOCUMENT) private readonly document: Document,
    @Optional() private readonly drafts?: DraftStore) {}

  async requestSignOut(): Promise<boolean> {
    if (this.running || this.coordinator.inProgress) return false;
    this.running = true;
    let ended = false;
    try {
      const result = await this.coordinator.signOut(
        async () => {
          const ref = this.dialog.open<SignOutConfirmationComponent, undefined, SignOutChoice>(
            SignOutConfirmationComponent, {
              panelClass: 'sign-out-confirmation',
              autoFocus: 'first-tabbable',
              restoreFocus: false,
              disableClose: true
            });
          return (await firstValueFrom(ref.afterClosed(), { defaultValue: undefined })) ?? 'cancel';
        },
        () => { this.tokens.endSession(); ended = true; }
      );
      if (result !== 'signed-out') return false;
      // 0070: a voluntary sign-out (Save or Discard) leaves no draft behind in this tab.
      this.drafts?.clear();
      // The input barrier and navigation guard have now been released.
      try {
        if (await this.router.navigateByUrl('/signin', { replaceUrl: true })) return true;
      } catch (error) {
        console.warn('Editor sign-in routing failed; using browser navigation', error);
      }
      // Credentials are already cleared. Never restore them or resume editing.
      // Use Angular Location to preserve the deployed application base path.
      const target = this.location.prepareExternalUrl('/signin');
      const browser = this.document.defaultView;
      if (!browser) throw new Error('Browser navigation unavailable');
      browser.location.replace(target);
      return true;
    } catch (error) {
      console.warn('Editor sign-out failed', error);
      this.alerts.error(ended
        ? 'Signed out, but Sign in could not be displayed. Please navigate to Sign in.'
        : 'Could not complete sign out. Please check your changes and try again.');
      return false;
    } finally {
      this.running = false;
    }
  }
}
