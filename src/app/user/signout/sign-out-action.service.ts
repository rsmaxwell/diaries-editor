import { Inject, Injectable, Optional } from '@angular/core';
import { DOCUMENT, Location } from '@angular/common';
import { Dialog } from '@angular/cdk/dialog';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { AlertService } from '../../alerts/alert.service';
import { TokenRequestor } from '../tokenRequestor';
import { EditorSignOutService } from './editor-sign-out.service';
import { openConfirmDialog } from '../../dialogs/confirm-dialog.component';
import { SignOutChoice } from './sign-out-coordinator';
import { DraftStore } from '../../drafts/draft-store';

@Injectable({ providedIn: 'root' })
export class SignOutActionService {
  private running = false;

  constructor(private readonly coordinator: EditorSignOutService,
    private readonly dialog: Dialog,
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
          // 0061-FEAT: the shared confirmation dialog. The panel class lets it through the input barrier.
          const ref = openConfirmDialog<SignOutChoice>(this.dialog, {
            title: 'Unsaved changes',
            message: 'You have unsaved changes. Would you like to save them before signing out?',
            choices: [
              { value: 'cancel', label: 'Cancel', kind: 'cancel' },
              { value: 'discard', label: 'Discard', kind: 'normal' },
              { value: 'save', label: 'Save', kind: 'primary' }
            ]
          }, { panelClass: 'sign-out-confirmation', restoreFocus: false, disableClose: true });
          return (await firstValueFrom(ref.closed, { defaultValue: undefined })) ?? 'cancel';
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
