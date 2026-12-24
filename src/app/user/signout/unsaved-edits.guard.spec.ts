import type { Mock } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { DOCUMENT } from '@angular/common';
import { confirmLeavingUnsavedEdits, UNSAVED_EDITS_LEAVE_MESSAGE } from './unsaved-edits.guard';
import { EditorSignOutService } from './editor-sign-out.service';
import { AccessTokenService } from '../token/accessTokenService';

describe('confirmLeavingUnsavedEdits (0070)', () => {
  let dirty: boolean;
  let token: string | null;
  let inProgress: boolean;
  let confirm: Mock;

  beforeEach(() => {
    dirty = false; token = 'jwt'; inProgress = false;
    confirm = vi.fn().mockName('confirm').mockReturnValue(false);
    TestBed.configureTestingModule({
      providers: [
        { provide: EditorSignOutService, useValue: { get inProgress() { return inProgress; }, hasUnsavedEdits: () => dirty } },
        { provide: AccessTokenService, useValue: { getCurrentToken: () => token } },
        { provide: DOCUMENT, useValue: { defaultView: { confirm } } }
      ]
    });
  });

  const run = () => TestBed.runInInjectionContext(() =>
    confirmLeavingUnsavedEdits(null, null as any, null as any, null as any));

  it('lets a clean editor go without asking', () => {
    expect(run()).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('asks before leaving unsaved edits and honours the answer', () => {
    dirty = true;
    expect(run()).toBe(false);
    expect(confirm).toHaveBeenCalledWith(UNSAVED_EDITS_LEAVE_MESSAGE);
    confirm.mockReturnValue(true);
    expect(run()).toBe(true);
  });

  it('does not ask once the session has ended (the draft is kept for recovery)', () => {
    dirty = true; token = null;
    expect(run()).toBe(true);
    expect(confirm).not.toHaveBeenCalled();
  });

  it('still blocks navigation during sign-out', () => {
    inProgress = true;
    expect(run()).toBe(false);
  });
});
