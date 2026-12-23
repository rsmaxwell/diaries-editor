import { Inject, Injectable, Optional } from '@angular/core';
import { AccessTokenService } from '../token/accessTokenService';
import { FragmentLockService } from '../../fragment/fragment-lock.service';
import { DOCUMENT } from '@angular/common';
import { SignOutChoice, SignOutCoordinator, SignOutResult } from './sign-out-coordinator';
import { suspendEditorInput } from './sign-out-input-barrier';

@Injectable({ providedIn: 'root' })
export class EditorSignOutService extends SignOutCoordinator {
  // Optional for directly constructed component unit-test fixtures; Angular
  // supplies the root FragmentLockService in the running application.
  constructor(private readonly fragmentLocks?: FragmentLockService,
    @Optional() @Inject(DOCUMENT) private readonly document?: Document,
    @Optional() private readonly accessToken?: AccessTokenService) {
    super();
    // 0070-FEAT (D4): the browser's own "Leave site?" prompt on reload or tab close
    // while a mounted editor has unsaved edits and the session is still active.
    this.document?.defaultView?.addEventListener?.('beforeunload', this.onBeforeUnload);
  }

  private readonly onBeforeUnload = (event: BeforeUnloadEvent): void => {
    if (!this.accessToken?.getCurrentToken() || !this.hasUnsavedEdits()) return;
    event.preventDefault();
    event.returnValue = '';
  };

  override async signOut(choose: () => Promise<SignOutChoice>, endSession: () => void): Promise<SignOutResult> {
    if (this.inProgress) return 'busy';
    const restore = this.document ? suspendEditorInput(this.document) : undefined;
    const protection = this.accessToken?.protectSignOut();
    try {
      return await super.signOut(choose, () => {
        protection?.assertHealthy();
        endSession();
      });
    } finally {
      protection?.release();
      restore?.();
    }
  }

  protected override async releaseRemainingSessionLocks(): Promise<void> {
    await this.fragmentLocks?.releaseSessionLocksForSignOut();
  }
}
