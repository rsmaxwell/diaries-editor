import { Location } from '@angular/common';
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
  let dialog: jasmine.SpyObj<MatDialog>;
  let tokens: jasmine.SpyObj<TokenRequestor>;
  let router: jasmine.SpyObj<Router>;
  let alerts: jasmine.SpyObj<AlertService>;
  let action: SignOutActionService;
  let replace: jasmine.Spy;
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
    dialog = jasmine.createSpyObj('MatDialog', ['open']);
    tokens = jasmine.createSpyObj('TokenRequestor', ['endSession']);
    tokens.endSession.and.callFake(() => { events.push('end'); });
    router = jasmine.createSpyObj('Router', ['navigateByUrl']);
    router.navigateByUrl.and.callFake(async () => {
      expect(coordinator.inProgress).toBeFalse();
      events.push('navigate'); return true;
    });
    alerts = jasmine.createSpyObj('AlertService', ['error']);
    replace = jasmine.createSpy('replace');
    const location = { prepareExternalUrl: (url: string) => '/diaries-editor' + url } as Location;
    const document = { defaultView: { location: { replace } } } as unknown as Document;
    action = new SignOutActionService(coordinator, dialog, tokens, router, alerts, location, document);
  });

  function choose(choice: SignOutChoice | undefined) {
    dialog.open.and.returnValue({ afterClosed: () => of(choice) } as any);
  }

  it('signs out a clean editor without prompting and navigates after cleanup', async () => {
    expect(await action.requestSignOut()).toBeTrue();
    expect(dialog.open).not.toHaveBeenCalled();
    expect(events).toEqual(['unlock', 'end', 'navigate']);
    expect(router.navigateByUrl).toHaveBeenCalledWith('/signin', { replaceUrl: true });
  });

  it('saves unsaved edits before ending authentication', async () => {
    dirty = true; choose('save');
    expect(await action.requestSignOut()).toBeTrue();
    expect(events).toEqual(['save', 'unlock', 'end', 'navigate']);
    expect(dialog.open.calls.mostRecent().args[1]?.panelClass).toBe('sign-out-confirmation');
  });

  it('0070: clears drafts only after a completed sign-out', async () => {
    const drafts = jasmine.createSpyObj('DraftStore', ['clear']);
    const location = { prepareExternalUrl: (url: string) => '/diaries-editor' + url } as Location;
    const document = { defaultView: { location: { replace } } } as unknown as Document;
    action = new SignOutActionService(coordinator, dialog, tokens, router, alerts, location, document, drafts);
    dirty = true; choose('cancel');
    expect(await action.requestSignOut()).toBeFalse();
    expect(drafts.clear).not.toHaveBeenCalled();
    choose('discard');
    expect(await action.requestSignOut()).toBeTrue();
    expect(drafts.clear).toHaveBeenCalledTimes(1);
  });

  it('discards only on successful teardown without saving', async () => {
    dirty = true; choose('discard');
    expect(await action.requestSignOut()).toBeTrue();
    expect(events).toEqual(['unlock', 'end', 'navigate']);
  });

  it('treats an undefined dialog result as cancellation', async () => {
    dirty = true; choose(undefined);
    expect(await action.requestSignOut()).toBeFalse();
    expect(events).toEqual(['resume']);
    expect(tokens.endSession).not.toHaveBeenCalled();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
  });

  it('rejects duplicate requests while the dialog is open', async () => {
    dirty = true;
    const reply = new Subject<SignOutChoice>();
    dialog.open.and.returnValue({ afterClosed: () => reply } as any);
    const pending = action.requestSignOut();
    await Promise.resolve();
    expect(await action.requestSignOut()).toBeFalse();
    reply.next('cancel'); reply.complete();
    expect(await pending).toBeFalse();
    expect(dialog.open).toHaveBeenCalledTimes(1);
    expect(tokens.endSession).not.toHaveBeenCalled();
  });

  it('reports cleanup failure without ending authentication or navigating', async () => {
    coordinator.register({ freeze: () => {}, settle: async () => {}, hasUnsavedEdits: () => false,
      save: async () => {}, releaseLocks: async () => { throw new Error('unlock failed'); }, resume: () => {} });
    expect(await action.requestSignOut()).toBeFalse();
    expect(tokens.endSession).not.toHaveBeenCalled();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    expect(alerts.error).toHaveBeenCalled();
  });
  for (const rejected of [false, true]) {
    it(`falls back to browser replacement when router navigation ${rejected ? 'rejects' : 'returns false'}`, async () => {
      router.navigateByUrl.and.callFake(async () => {
        expect(coordinator.inProgress).toBeFalse();
        events.push('navigate');
        if (rejected) throw new Error('navigation failed');
        return false;
      });
      expect(await action.requestSignOut()).toBeTrue();
      expect(events).toEqual(['unlock', 'end', 'navigate']);
      expect(replace).toHaveBeenCalledOnceWith('/diaries-editor/signin');
      expect(alerts.error).not.toHaveBeenCalled();
    });
  }

  it('reports failure of browser fallback without restoring credentials', async () => {
    router.navigateByUrl.and.resolveTo(false);
    replace.and.throwError('browser navigation blocked');
    expect(await action.requestSignOut()).toBeFalse();
    expect(events).toEqual(['unlock', 'end']);
    expect(alerts.error).toHaveBeenCalledWith(jasmine.stringMatching('Signed out'));
  });
});
