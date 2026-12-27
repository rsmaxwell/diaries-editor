import type { Mock } from 'vitest';
import { TestBed } from '@angular/core/testing';
import { Dialog } from '@angular/cdk/dialog';
import { of } from 'rxjs';
import { confirmLeavingUnsavedEdits, UNSAVED_EDITS_LEAVE_MESSAGE } from './unsaved-edits.guard';
import { EditorSignOutService } from './editor-sign-out.service';
import { AccessTokenService } from '../token/accessTokenService';
import { ConfirmDialogComponent } from '../../dialogs/confirm-dialog.component';

describe('confirmLeavingUnsavedEdits (0070, 0061 shared dialog)', () => {
  let dirty: boolean;
  let token: string | null;
  let inProgress: boolean;
  let open: Mock;
  let answer: boolean | undefined;

  beforeEach(() => {
    dirty = false; token = 'jwt'; inProgress = false; answer = false;
    open = vi.fn().mockName('Dialog.open').mockImplementation(() => ({ closed: of(answer) }));
    TestBed.configureTestingModule({
      providers: [
        { provide: EditorSignOutService, useValue: { get inProgress() { return inProgress; }, hasUnsavedEdits: () => dirty } },
        { provide: AccessTokenService, useValue: { getCurrentToken: () => token } },
        { provide: Dialog, useValue: { open } }
      ]
    });
  });

  const run = () => TestBed.runInInjectionContext(() =>
    confirmLeavingUnsavedEdits(null, null as any, null as any, null as any));

  it('lets a clean editor go without asking', () => {
    expect(run()).toBe(true);
    expect(open).not.toHaveBeenCalled();
  });

  it('asks in the shared dialog before leaving unsaved edits and honours the answer', async () => {
    dirty = true;
    expect(await run()).toBe(false);
    expect(open).toHaveBeenCalledTimes(1);
    const [component, config] = open.mock.lastCall!;
    expect(component).toBe(ConfirmDialogComponent);
    expect(config.data.message).toBe(UNSAVED_EDITS_LEAVE_MESSAGE);
    answer = true;
    expect(await run()).toBe(true);
    answer = undefined; // dismissed: stay
    expect(await run()).toBe(false);
  });

  it('does not ask once the session has ended (the draft is kept for recovery)', () => {
    dirty = true; token = null;
    expect(run()).toBe(true);
    expect(open).not.toHaveBeenCalled();
  });

  it('still blocks navigation during sign-out', () => {
    inProgress = true;
    expect(run()).toBe(false);
  });
});
