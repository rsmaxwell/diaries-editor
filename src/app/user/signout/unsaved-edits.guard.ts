import { inject } from '@angular/core';
import { DOCUMENT } from '@angular/common';
import { CanDeactivateFn } from '@angular/router';
import { EditorSignOutService } from './editor-sign-out.service';
import { AccessTokenService } from '../token/accessTokenService';

export const UNSAVED_EDITS_LEAVE_MESSAGE =
  'You have unsaved changes. They are kept in this browser tab and offered again when you return. Leave this page?';

/**
 * 0070-FEAT (owner decision D4): warn before leaving an editor with unsaved edits.
 * No prompt once the session has ended (sign-out or authentication loss):
 * the draft is kept in this tab for recovery after signing in again.
 */
export const confirmLeavingUnsavedEdits: CanDeactivateFn<unknown> = () => {
  const signOut = inject(EditorSignOutService);
  if (signOut.inProgress) return false;
  if (!inject(AccessTokenService).getCurrentToken()) return true;
  if (!signOut.hasUnsavedEdits()) return true;
  const browser = inject(DOCUMENT).defaultView;
  return browser ? browser.confirm(UNSAVED_EDITS_LEAVE_MESSAGE) : true;
};
