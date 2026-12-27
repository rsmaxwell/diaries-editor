import { inject } from '@angular/core';
import { Dialog } from '@angular/cdk/dialog';
import { CanDeactivateFn } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { confirmation, openConfirmDialog } from '../../dialogs/confirm-dialog.component';
import { EditorSignOutService } from './editor-sign-out.service';
import { AccessTokenService } from '../token/accessTokenService';

export const UNSAVED_EDITS_LEAVE_MESSAGE =
  'You have unsaved changes. They are kept in this browser tab and offered again when you return. Leave this page?';

/**
 * 0070-FEAT (owner decision D4): warn before leaving an editor with unsaved edits.
 * No prompt once the session has ended (sign-out or authentication loss):
 * the draft is kept in this tab for recovery after signing in again.
 * 0061-FEAT: asked in the shared confirmation dialog (was the browser's confirm()); dismissing it stays.
 */
export const confirmLeavingUnsavedEdits: CanDeactivateFn<unknown> = () => {
  const signOut = inject(EditorSignOutService);
  if (signOut.inProgress) return false;
  if (!inject(AccessTokenService).getCurrentToken()) return true;
  if (!signOut.hasUnsavedEdits()) return true;
  const ref = openConfirmDialog(inject(Dialog), confirmation('Leave this page?', UNSAVED_EDITS_LEAVE_MESSAGE, 'Leave', 'danger'));
  return firstValueFrom(ref.closed, { defaultValue: undefined }).then(answer => answer === true);
};
