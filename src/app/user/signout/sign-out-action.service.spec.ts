import type { Mock, MockedObject } from 'vitest';
import { Location } from '@angular/common';
import { DraftStore } from '../../drafts/draft-store';
import { MatDialog } from '@angular/material/dialog';
import { Router } from '@angular/router';
import { of, Subject } from 'rxjs';
import { AlertService } from '../../alerts/alert.service';
import { TokenRequestor } from '../tokenRequestor';
import { EditorSignOutService } from './editor-sign-out.service';
import { SignOutActionService } from './sign-out-action.service';
import { SignOutChoice } from './sign-out-coordinator';

describe('SignOutActionService', () => {
  let coordinator: EditorSignOutService;
  let dialog: MockedObject<MatDialog>;
  let tokens: MockedObject<TokenRequestor>;
  let router: MockedObject<Router>;
  let alerts: MockedObject<AlertService>;
  let action: SignOutActionService;
  let replace: Mock;
  let dirty: boolean;
  let events: string[];

  beforeEach(() => {
    events = [];
    dirty = false;
    coordinator = new EditorSignOutService();
    coordinator.register({
      freeze: () => {}, settle: async () => {}, hasUnsavedEdits: () => dirty,
      save: async () => { events.push('save'); dirty = false; },
      releaseLocks: async () => { events.push('unlock'); }, resume: () => { events.push('resume'); }
    });
    dialog = {
      open: vi.fn().mockName('MatDialog.open')
    } as unknown as MockedObject<MatDialog>;
    tokens = {
      endSession: vi.fn().mockName('TokenRequestor.endSession')
    } as unknown as MockedObject<TokenRequestor>;
    tokens.endSession.mockImplementation(() => { events.push('end'); });
    router = {
      navigateByUrl: vi.fn().mockName('Router.navigateByUrl')
    } as unknown as MockedObject<Router>;
    router.navigateByUrl.mockImplementation(async () => {
      expect(coordinator.inProgress).toBe(false);
      events.push('navigate'); return true;
    });
    alerts = {
      error: vi.fn().mockName('AlertService.error')
    } as unknown as MockedObject<AlertService>;
    replace = vi.fn().mockName('replace');
    const location = { prepareExternalUrl: (url: string) => '/diaries-editor' + url } as Location;
    const document = { defaultView: { location: { replace } } } as unknown as Document;
    action = new SignOutActionService(coordinator, dialog, tokens, router, alerts, location, document);
  });

  function choose(choice: SignOutChoice | undefined) {
    dialog.open.mockReturnValue({ afterClosed: () => of(choice) } as any);
  }

  it('signs out a clean editor without prompting and navigates after cleanup', async () => {
    expect(await action.requestSignOut()).toBe(true);
    expect(dialog.open).not.toHaveBeenCalled();
    expect(events).toEqual(['unlock', 'end', 'navigate']);
    expect(router.navigateByUrl).toHaveBeenCalledWith('/signin', { replaceUrl: true });
  });

  it('saves unsaved edits before ending authentication', async () => {
    dirty = true; choose('save');
    expect(await action.requestSignOut()).toBe(true);
    expect(events).toEqual(['save', 'unlock', 'end', 'navigate']);
    expect(vi.mocked(dialog.open).mock.lastCall![1]?.panelClass).toBe('sign-out-confirmation');
  });

  it('0070: clears drafts only after a completed sign-out', async () => {
    const drafts = {
      clear: vi.fn().mockName('DraftStore.clear')
    } as unknown as MockedObject<DraftStore>;
    const location = { prepareExternalUrl: (url: string) => '/diaries-editor' + url } as Location;
    const document = { defaultView: { location: { replace } } } as unknown as Document;
    action = new SignOutActionService(coordinator, dialog, tokens, router, alerts, location, document, drafts);
    dirty = true; choose('cancel');
    expect(await action.requestSignOut()).toBe(false);
    expect(drafts.clear).not.toHaveBeenCalled();
    choose('discard');
    expect(await action.requestSignOut()).toBe(true);
    expect(drafts.clear).toHaveBeenCalledTimes(1);
  });

  it('discards only on successful teardown without saving', async () => {
    dirty = true; choose('discard');
    expect(await action.requestSignOut()).toBe(true);
    expect(events).toEqual(['unlock', 'end', 'navigate']);
  });

  it('treats an undefined dialog result as cancellation', async () => {
    dirty = true; choose(undefined);
    expect(await action.requestSignOut()).toBe(false);
    expect(events).toEqual(['resume']);
    expect(tokens.endSession).not.toHaveBeenCalled();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('rejects duplicate requests while the dialog is open', async () => {
    dirty = true;
    const reply = new Subject<SignOutChoice>();
    dialog.open.mockReturnValue({ afterClosed: () => reply } as any);
    const pending = action.requestSignOut();
    await Promise.resolve();
    expect(await action.requestSignOut()).toBe(false);
    reply.next('cancel'); reply.complete();
    expect(await pending).toBe(false);
    expect(dialog.open).toHaveBeenCalledTimes(1);
    expect(tokens.endSession).not.toHaveBeenCalled();
  });

  it('reports cleanup failure without ending authentication or navigating', async () => {
    coordinator.register({ freeze: () => {}, settle: async () => {}, hasUnsavedEdits: () => false,
      save: async () => {}, releaseLocks: async () => { throw new Error('unlock failed'); }, resume: () => {} });
    expect(await action.requestSignOut()).toBe(false);
    expect(tokens.endSession).not.toHaveBeenCalled();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    expect(alerts.error).toHaveBeenCalled();
  });
  for (const rejected of [false, true]) {
    it(`falls back to browser replacement when router navigation ${rejected ? 'rejects' : 'returns false'}`, async () => {
      router.navigateByUrl.mockImplementation(async () => {
        expect(coordinator.inProgress).toBe(false);
        events.push('navigate');
        if (rejected) throw new Error('navigation failed');
        return false;
      });
      expect(await action.requestSignOut()).toBe(true);
      expect(events).toEqual(['unlock', 'end', 'navigate']);
      expect(replace).toHaveBeenCalledExactlyOnceWith('/diaries-editor/signin');
      expect(alerts.error).not.toHaveBeenCalled();
    });
  }

  it('reports failure of browser fallback without restoring credentials', async () => {
    router.navigateByUrl.mockResolvedValue(false);
    replace.mockImplementation(() => {
      throw new Error('browser navigation blocked');
    });
    expect(await action.requestSignOut()).toBe(false);
    expect(events).toEqual(['unlock', 'end']);
    expect(alerts.error).toHaveBeenCalledWith(expect.stringMatching('Signed out'));
  });
});
