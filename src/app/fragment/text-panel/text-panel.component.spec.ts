import { EditorSignOutService } from '../../user/signout/editor-sign-out.service';
import { BehaviorSubject, Subject } from 'rxjs';

import { Fragment, UpdateFragmentRequest } from '../../model/fragment';
import { TextPanelComponent } from './text-panel.component';
import { TEXT_EDITOR_MODULES } from '../quill-text-toolbar';
import { DraftStore } from '../../drafts/draft-store';

class MemoryStorage implements Storage {
  private data = new Map<string, string>();
  get length(): number { return this.data.size; }
  clear(): void { this.data.clear(); }
  getItem(key: string): string | null { return this.data.get(key) ?? null; }
  key(index: number): string | null { return [...this.data.keys()][index] ?? null; }
  removeItem(key: string): void { this.data.delete(key); }
  setItem(key: string, value: string): void { this.data.set(key, value); }
}

describe('TextPanelComponent', () => {
  it('uses the shared annual toolbar without the inline image control', () => {
    expect(createComponent().component.editorModules).toBe(TEXT_EDITOR_MODULES);
  });
  const fragment = (overrides: Partial<Fragment> = {}): Fragment => ({
    id: 17,
    marqueeId: 23,
    year: 1942,
    month: 8,
    day: 9,
    sequence: 1000,
    version: 4,
    text: '<p>Original text</p>',
    lock: {
      lockUserId: 7,
      lockUserName: 'reader',
      lockKnownAs: 'Reader',
      lockTimeStamp: 1,
      lockSessionId: 'session-1'
    },
    ...overrides
  });

  function createComponent(updateResult$ = new Subject<Fragment>(), signOut?: EditorSignOutService, drafts?: DraftStore) {
    const selectedFragment$ = new BehaviorSubject<Fragment | null>(null);
    const selectedDiary$ = new BehaviorSubject({ id: 3, version: 1, sequence: 3, name: 'diary-1831' });
    const rpcService = {
      updateFragment$: vi.fn().mockName('updateFragment$').mockReturnValue(updateResult$),
      updateImageReference$: vi.fn().mockName('updateImageReference$').mockReturnValue(updateResult$)
    };
    const accessTokenService = {
      userId: 7,
      username: 'reader',
      knownAs: 'Reader',
      sessionId: 'session-1',
      clearToken: vi.fn().mockName('clearToken')
    };

    const fragmentLockService = {
      lockFragmentForEdit: vi.fn().mockName('lockFragmentForEdit').mockResolvedValue(true),
      unlockFragment: vi.fn().mockName('unlockFragment').mockResolvedValue(true),
      unlockFragmentAfterFailedEdit: vi.fn().mockName('unlockFragmentAfterFailedEdit').mockResolvedValue(undefined)
    };

    const component = new TextPanelComponent(
      { selectedFragment$, selectedDiary$ } as any,
      rpcService as any,
      accessTokenService as any,
      { clearToken: vi.fn().mockName('clearToken') } as any,
      { url: '/diary/1/2/17', navigateByUrl: vi.fn().mockName('navigateByUrl') } as any,
      fragmentLockService as any,
      {
        getConfig: vi.fn().mockName('getConfig').mockResolvedValue({
          baseUrl: 'https://example.test/diaries-responder',
          files: 'files'
        })
      } as any,
      signOut,
      drafts
    );

    return { component, rpcService, updateResult$, selectedFragment$, fragmentLockService };
  }

  it('labels the same user in a different login session as another window', () => {
    const { component } = createComponent();
    component.fragment = fragment({ lock: {
      lockUserId: 7,
      lockUserName: 'reader',
      lockKnownAs: 'Reader',
      lockTimeStamp: 2,
      lockSessionId: 'different-window-session'
    } });

    expect(component.isLockedByMe).toBe(false);
    expect(component.isLockedByOther).toBe(true);
    expect(component.lockButtonText).toBe('Locked by another window');
  });

  it('releases the lock after a slow ordinary edit-and-undo with canonical HTML', async () => {
    const { component, fragmentLockService } = createComponent();
    const baseline = fragment({ lock: null });
    component.fragment = baseline;
    (component as any).originalYear = baseline.year;
    (component as any).originalMonth = baseline.month;
    (component as any).originalDay = baseline.day;
    (component as any).editorServerText = baseline.text;
    component.form.get('body')!.setValue(baseline.text, { emitEvent: false });

    // A Quill-style Delta comparison: superfluous spans are not a text edit.
    (component as any).quill = {
      enable: vi.fn().mockName('enable'),
      clipboard: {
        convert: ({ html }: { html: string ; }) => {
          const element = document.createElement('div');
          element.innerHTML = html;
          return { ops: [{ insert: (element.textContent ?? '') + '\n' }] };
        }
      }
    };

    component.form.get('body')!.setValue('<p>Changed text</p>', { emitEvent: false });
    (component as any).reconcileFragmentLock();
    await new Promise<void>(resolve => setTimeout(resolve, 0)); // ordinary completed RPC
    expect(component.isLockedByMe).toBe(true);

    // The displayed text and its formatting have been fully restored, but the
    // generated HTML is not byte-identical to the initially loaded HTML.
    component.form.get('body')!.setValue('<p><span>Original text</span></p>', { emitEvent: false });
    expect(component.hasEdits).toBe(false);
    (component as any).reconcileFragmentLock();
    await new Promise<void>(resolve => setTimeout(resolve, 0));

    expect(fragmentLockService.unlockFragment).toHaveBeenCalledTimes(1);

    expect(fragmentLockService.unlockFragment).toHaveBeenCalledWith(17, 'edits undone');
    expect(component.isLockedByMe).toBe(false);
  });

  it('releases a successful late lock when undo occurs before the lock reply', async () => {
    let completeLock!: (locked: boolean) => void;
    const pendingLock = new Promise<boolean>(resolve => completeLock = resolve);
    const { component, fragmentLockService } = createComponent();
    fragmentLockService.lockFragmentForEdit.mockReturnValue(pendingLock);
    const baseline = fragment({ lock: null });
    component.fragment = baseline;
    (component as any).originalYear = baseline.year;
    (component as any).originalMonth = baseline.month;
    (component as any).originalDay = baseline.day;
    (component as any).editorServerText = baseline.text;

    component.form.get('body')!.setValue('<p>changed</p>', { emitEvent: false });
    (component as any).reconcileFragmentLock();
    component.form.get('body')!.setValue(baseline.text, { emitEvent: false });
    (component as any).reconcileFragmentLock();
    completeLock(true);
    await new Promise<void>(resolve => setTimeout(resolve, 0));

    expect(fragmentLockService.unlockFragment).toHaveBeenCalledTimes(1);

    expect(fragmentLockService.unlockFragment).toHaveBeenCalledWith(17, 'edits undone');
  });

  it('does not allow a pending unlock to cancel a new edit without reacquiring', async () => {
    let completeUnlock!: (unlocked: boolean) => void;
    const pendingUnlock = new Promise<boolean>(resolve => completeUnlock = resolve);
    const { component, fragmentLockService } = createComponent();
    fragmentLockService.unlockFragment.mockReturnValue(pendingUnlock);
    const baseline = fragment();
    component.fragment = baseline;
    (component as any).originalYear = baseline.year;
    (component as any).originalMonth = baseline.month;
    (component as any).originalDay = baseline.day;
    (component as any).editorServerText = baseline.text;
    component.form.get('body')!.setValue(baseline.text, { emitEvent: false });

    (component as any).reconcileFragmentLock(); // unchanged, unlock starts
    component.form.get('body')!.setValue('<p>new edit</p>', { emitEvent: false });
    (component as any).reconcileFragmentLock();
    expect(fragmentLockService.lockFragmentForEdit).not.toHaveBeenCalled();
    expect(component.isLockTransitioning).toBe(true);

    completeUnlock(true);
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    expect(fragmentLockService.lockFragmentForEdit).toHaveBeenCalledExactlyOnceWith(17);
    expect(component.isLockedByMe).toBe(true);
  });

  it('does not reacquire a released lock during sign-out cleanup', async () => {
    const { component, fragmentLockService } = createComponent();
    component.fragment = fragment();
    component.form.get('body')!.setValue('<p>unsaved</p>', { emitEvent: false });
    component.suspendLockReconciliation();
    await component.releaseLocksForSignOut();
    expect(fragmentLockService.unlockFragment).toHaveBeenCalledExactlyOnceWith(17, 'sign out');
    expect(fragmentLockService.lockFragmentForEdit).not.toHaveBeenCalled();
    expect(component.form.get('body')!.value).toBe('<p>unsaved</p>');
    expect(component.isLockedByMe).toBe(false);
  });

  it('rejects sign-out cleanup on unlock failure and permits retry', async () => {
    const { component, fragmentLockService } = createComponent();
    component.fragment = fragment();
    fragmentLockService.unlockFragment.mockResolvedValue(false);
    component.suspendLockReconciliation();
    await expect(component.releaseLocksForSignOut()).rejects.toThrowError('Could not release fragment 17 before sign out');
    expect(component.isLockedByMe).toBe(true);
    fragmentLockService.unlockFragment.mockResolvedValue(true);
    await component.releaseLocksForSignOut();
    expect(component.isLockedByMe).toBe(false);
  });

  it('retries a failed earlier unlock even after the selection changes', async () => {
    const { component, fragmentLockService } = createComponent();
    component.fragment = fragment();
    component.suspendLockReconciliation();
    fragmentLockService.unlockFragment.mockResolvedValue(false);
    await (component as any).releaseFragmentLock(17, 'switching fragment');
    component.fragment = fragment({ id: 18, lock: null });
    fragmentLockService.unlockFragment.mockResolvedValue(true);
    await component.releaseLocksForSignOut();
    expect(fragmentLockService.unlockFragment).toHaveBeenCalledWith(17, 'sign out');
    expect(component.fragment.id).toBe(18);
  });

  it('distinguishes a lock owned by another session for read-only presentation', () => {
    const { component } = createComponent();
    component.fragment = fragment({
      lock: {
        lockUserId: 8,
        lockUserName: 'archivist',
        lockKnownAs: 'Archivist',
        lockTimeStamp: 2,
        lockSessionId: 'session-2'
      }
    });

    expect(component.isLockedByMe).toBe(false);
    expect(component.isLockedByOther).toBe(true);
    expect(component.lockButtonText).toBe('Locked by Archivist');
  });

  it('exposes save progress and prevents a duplicate update request', () => {
    const { component, rpcService, updateResult$ } = createComponent();
    component.fragment = fragment();
    (component as any).currentFragment = component.fragment;
    (component as any).originalYear = component.fragment.year;
    (component as any).originalMonth = component.fragment.month;
    (component as any).originalDay = component.fragment.day;
    component.form.get('body')!.setValue('<p>Edited text</p>');

    component.onSave();
    component.onSave();

    expect(component.saveInFlight).toBe(true);
    expect(rpcService.updateFragment$).toHaveBeenCalledTimes(1);

    updateResult$.next(component.fragment);
    updateResult$.complete();

    expect(component.saveInFlight).toBe(false);
    expect(component.fragment?.lock).toBeNull();
  });

  it('resolves legacy images for editing and restores the legacy URL when saving', async () => {
    const { component, rpcService, updateResult$, selectedFragment$ } = createComponent();
    component.ngOnInit();
    selectedFragment$.next(fragment({
      text: '<figure><img src="images/img2753-image-white-swan-alnwick.png"></figure>'
    }));
    await Promise.resolve();

    const editorText = component.form.get('body')!.value as string;
    expect(editorText).toContain(
      'https://example.test/diaries-responder/files/diary-1831/images/img2753-image-white-swan-alnwick.png'
    );
    expect(component.hasEdits).toBe(false);

    component.form.get('body')!.setValue(editorText.replace('</figure>', '<figcaption>White Swan</figcaption></figure>'));
    component.onSave();

    const payload = vi.mocked(rpcService.updateFragment$).mock.lastCall![0] as Fragment;
    expect(payload.text).toContain('src="images/img2753-image-white-swan-alnwick.png"');
    expect(payload.text).toContain('<figcaption>White Swan</figcaption>');

    updateResult$.next(payload);
    updateResult$.complete();
    component.ngOnDestroy();
  });

  it('keeps IMAGE text saves on the ordinary preserve path with imageId omitted on the wire request', () => {
    const { component, rpcService } = createComponent();
    component.fragment = fragment({
      pageId: 12,
      imageId: 101,
      marqueeId: null
    });
    (component as any).currentFragment = component.fragment;
    (component as any).originalYear = component.fragment.year;
    (component as any).originalMonth = component.fragment.month;
    (component as any).originalDay = component.fragment.day;
    component.form.get('body')!.setValue('<p>Edited IMAGE text</p>');

    component.onSave();

    expect(rpcService.updateFragment$).toHaveBeenCalledTimes(1);
    expect(rpcService.updateImageReference$).not.toHaveBeenCalled();

    const payload = vi.mocked(rpcService.updateFragment$).mock.lastCall![0] as Fragment;
    expect(payload.imageId).toBe(101);

    const wireRequest = UpdateFragmentRequest.fromFragment(payload);
    expect(Object.hasOwn(wireRequest, 'marqueeId')).toBe(false);
    expect(Object.hasOwn(wireRequest, 'imageId')).toBe(false);
  });


  it('locks an IMAGE Fragment for body editing and preserves its Image identity', async () => {
    const { component, fragmentLockService } = createComponent();
    const image = fragment({
      pageId: 12,
      imageId: 101,
      marqueeId: null,
      lock: null
    });
    component.fragment = image;

    await (component as any).lockCurrentFragmentForBodyEdit(image.id);

    expect(fragmentLockService.lockFragmentForEdit).toHaveBeenCalledTimes(1);

    expect(fragmentLockService.lockFragmentForEdit).toHaveBeenCalledWith(image.id);
    expect(component.fragment?.imageId).toBe(101);
    expect(component.isLockedByMe).toBe(true);
  });

  it('unlocks the original IMAGE Fragment if its body lock completes after selection switches type', async () => {
    let resolveLock!: (value: boolean) => void;
    const pendingLock = new Promise<boolean>(resolve => resolveLock = resolve);
    const { component, fragmentLockService } = createComponent();
    fragmentLockService.lockFragmentForEdit.mockReturnValue(pendingLock);

    const image = fragment({
      id: 17,
      pageId: 12,
      imageId: 101,
      marqueeId: null,
      lock: null
    });
    const marquee = fragment({ id: 18, imageId: null, marqueeId: 24, lock: null });
    component.fragment = image;

    const acquiring = (component as any).lockCurrentFragmentForBodyEdit(image.id) as Promise<void>;
    component.fragment = marquee;
    // A real selection change loads the new fragment's body/date baseline.
    // Without this, the fixture incorrectly considers the new fragment dirty
    // and reconciliation starts an unrelated lock on the new selection.
    (component as any).editorServerText = marquee.text;
    (component as any).originalYear = marquee.year;
    (component as any).originalMonth = marquee.month;
    (component as any).originalDay = marquee.day;
    component.form.get('body')!.setValue(marquee.text, { emitEvent: false });
    resolveLock(true);
    await acquiring;

    expect(fragmentLockService.unlockFragment).toHaveBeenCalledTimes(1);

    expect(fragmentLockService.unlockFragment).toHaveBeenCalledWith(
      image.id,
      'body edit lock completed after fragment switch'
    );
    expect(component.fragment?.id).toBe(marquee.id);
    expect(component.fragment?.lock).toBeNull();
  });

  it('releases a late IMAGE body lock if the editor is destroyed while lock acquisition is in flight', async () => {
    let resolveLock!: (value: boolean) => void;
    const pendingLock = new Promise<boolean>(resolve => resolveLock = resolve);
    const { component, fragmentLockService } = createComponent();
    fragmentLockService.lockFragmentForEdit.mockReturnValue(pendingLock);

    const image = fragment({
      pageId: 12,
      imageId: 101,
      marqueeId: null,
      lock: null
    });
    component.fragment = image;

    const acquiring = (component as any).lockCurrentFragmentForBodyEdit(image.id) as Promise<void>;
    component.ngOnDestroy();
    resolveLock(true);
    await acquiring;

    expect(fragmentLockService.unlockFragment).toHaveBeenCalledTimes(1);

    expect(fragmentLockService.unlockFragment).toHaveBeenCalledWith(
      image.id,
      'body edit lock completed after editor destroy'
    );
    expect(component.isLockedByMe).toBe(false);
  });

  it('edits an IMAGE Fragment date through the ordinary update path and preserves imageId', async () => {
    const { component, rpcService, fragmentLockService } = createComponent();
    const image = fragment({
      pageId: 12,
      imageId: 101,
      marqueeId: null,
      lock: null
    });
    component.fragment = image;
    (component as any).currentFragment = image;
    (component as any).originalYear = image.year;
    (component as any).originalMonth = image.month;
    (component as any).originalDay = image.day;
    (component as any).editorServerText = image.text;
    component.form.get('body')!.setValue(image.text, { emitEvent: false });
    component.picker = { open: vi.fn().mockName('open') } as any;

    await component.editDate();
    component.onDateSelected({ value: new Date(1943, 0, 2) } as any);
    component.onSave();

    expect(fragmentLockService.lockFragmentForEdit).toHaveBeenCalledTimes(1);

    expect(fragmentLockService.lockFragmentForEdit).toHaveBeenCalledWith(image.id);
    expect(rpcService.updateFragment$).toHaveBeenCalledTimes(1);
    expect(rpcService.updateImageReference$).not.toHaveBeenCalled();

    const payload = vi.mocked(rpcService.updateFragment$).mock.lastCall![0] as Fragment;
    expect(payload.year).toBe(1943);
    expect(payload.month).toBe(1);
    expect(payload.day).toBe(2);
    expect(payload.imageId).toBe(101);
    const wireRequest = UpdateFragmentRequest.fromFragment(payload);
    expect(Object.hasOwn(wireRequest, 'marqueeId')).toBe(false);
    expect(Object.hasOwn(wireRequest, 'imageId')).toBe(false);
  });

  it('releases an IMAGE date-edit lock when the picker closes without changes', async () => {
    const { component, fragmentLockService } = createComponent();
    const image = fragment({
      pageId: 12,
      imageId: 101,
      marqueeId: null,
      lock: null
    });
    component.fragment = image;
    (component as any).originalYear = image.year;
    (component as any).originalMonth = image.month;
    (component as any).originalDay = image.day;
    (component as any).editorServerText = image.text;
    component.form.get('body')!.setValue(image.text, { emitEvent: false });
    component.picker = { open: vi.fn().mockName('open') } as any;

    await component.editDate();
    component.onDatePickerClosed();
    await Promise.resolve();

    expect(fragmentLockService.unlockFragment).toHaveBeenCalledTimes(1);

    expect(fragmentLockService.unlockFragment).toHaveBeenCalledWith(
      image.id,
      'date picker closed without edits'
    );
  });

  it('does not unlock or rewrite the newly selected Fragment when an earlier save succeeds', async () => {
    const saveResult$ = new Subject<number>();
    const { component, selectedFragment$, fragmentLockService } = createComponent(saveResult$ as any);
    component.ngOnInit();

    const image = fragment({ pageId: 12, imageId: 101, marqueeId: null });
    const marquee = fragment({
      id: 18,
      imageId: null,
      marqueeId: 24,
      lock: {
        lockUserId: 7,
        lockUserName: 'reader',
        lockKnownAs: 'Reader',
        lockTimeStamp: 2,
        lockSessionId: 'session-1'
      }
    });

    selectedFragment$.next(image);
    await Promise.resolve();
    await Promise.resolve();
    component.form.get('body')!.setValue('<p>IMAGE save in flight</p>', { emitEvent: false });
    component.onSave();

    selectedFragment$.next(marquee);
    await Promise.resolve();
    expect(fragmentLockService.unlockFragment).not.toHaveBeenCalledWith(image.id, 'switching fragment');

    saveResult$.next(17);
    saveResult$.complete();

    expect(component.fragment?.id).toBe(marquee.id);
    expect(component.fragment?.lock?.lockSessionId).toBe('session-1');
    component.ngOnDestroy();
  });

  it('does not race an in-flight IMAGE save with a destroy-time unlock', () => {
    const saveResult$ = new Subject<number>();
    const { component, fragmentLockService } = createComponent(saveResult$ as any);
    const image = fragment({ pageId: 12, imageId: 101, marqueeId: null });
    component.fragment = image;
    (component as any).currentFragment = image;
    (component as any).originalYear = image.year;
    (component as any).originalMonth = image.month;
    (component as any).originalDay = image.day;
    (component as any).editorServerText = image.text;
    component.form.get('body')!.setValue('<p>IMAGE save in flight</p>', { emitEvent: false });

    component.onSave();
    component.ngOnDestroy();

    expect(fragmentLockService.unlockFragment).not.toHaveBeenCalledWith(image.id, 'destroy');

    saveResult$.next(image.id);
    saveResult$.complete();
    expect(fragmentLockService.unlockFragmentAfterFailedEdit).not.toHaveBeenCalled();
  });

  it('keeps a new selection intact and unlocks the original Fragment when an earlier save fails', async () => {
    const saveResult$ = new Subject<number>();
    const { component, selectedFragment$, fragmentLockService } = createComponent(saveResult$ as any);
    component.ngOnInit();

    const image = fragment({ pageId: 12, imageId: 101, marqueeId: null });
    const marquee = fragment({ id: 18, imageId: null, marqueeId: 24, lock: null });

    selectedFragment$.next(image);
    await Promise.resolve();
    await Promise.resolve();
    component.form.get('body')!.setValue('<p>IMAGE save in flight</p>', { emitEvent: false });
    component.onSave();

    selectedFragment$.next(marquee);
    await Promise.resolve();
    saveResult$.error(new Error('update failed'));

    expect(component.fragment?.id).toBe(marquee.id);
    expect(fragmentLockService.unlockFragmentAfterFailedEdit).toHaveBeenCalledExactlyOnceWith(image.id);
    component.ngOnDestroy();
  });

  it('keeps unsaved DATED text and a visible error after a failed Save', () => {
    const saveResult$ = new Subject<number>();
    const { component, fragmentLockService } = createComponent(saveResult$ as any);
    const item = fragment();
    component.fragment = item;
    (component as any).currentFragment = item;
    (component as any).originalYear = item.year;
    (component as any).originalMonth = item.month;
    (component as any).originalDay = item.day;
    (component as any).editorServerText = item.text;
    component.form.get('body')!.setValue('<p>Important unsaved draft</p>', { emitEvent: false });

    component.onSave();
    expect(component.saveInFlight).toBe(true);
    saveResult$.error(new Error('Status 400: bad request'));

    expect(component.saveInFlight).toBe(false);
    expect(component.fragment?.version).toBe(item.version);
    expect(component.form.get('body')!.value).toBe('<p>Important unsaved draft</p>');
    expect(component.hasEdits).toBe(true);
    expect(component.saveError).toContain('Status 400: bad request');
    expect(fragmentLockService.unlockFragmentAfterFailedEdit).toHaveBeenCalledExactlyOnceWith(item.id);
  });

  it('rolls back the same IMAGE Fragment and invokes failed-edit unlock after an update failure', () => {
    const saveResult$ = new Subject<number>();
    const { component, fragmentLockService, rpcService } = createComponent(saveResult$ as any);
    const image = fragment({ pageId: 12, imageId: 101, marqueeId: null });
    component.fragment = image;
    (component as any).currentFragment = image;
    (component as any).originalYear = image.year;
    (component as any).originalMonth = image.month;
    (component as any).originalDay = image.day;
    (component as any).editorServerText = image.text;
    component.form.get('body')!.setValue('<p>Edited IMAGE text</p>', { emitEvent: false });

    component.onSave();
    saveResult$.error(new Error('update failed'));

    expect(component.fragment?.id).toBe(image.id);
    expect(component.fragment?.imageId).toBe(101);
    expect(component.fragment?.text).toBe(image.text);
    expect(component.form.get('body')!.value).toBe('<p>Edited IMAGE text</p>');
    expect(component.hasEdits).toBe(true);
    expect(component.saveError).toContain('update failed');
    expect(fragmentLockService.unlockFragmentAfterFailedEdit).toHaveBeenCalledExactlyOnceWith(image.id);
    expect(rpcService.updateImageReference$).not.toHaveBeenCalled();
  });

  it('reports save success only after the transcription RPC acknowledges it', async () => {
    const { component, updateResult$ } = createComponent();
    const item = fragment();
    component.fragment = item;
    (component as any).editorServerText = item.text;
    component.form.get('body')!.setValue('<p>Edited</p>', { emitEvent: false });
    let result: boolean | undefined;
    const saving = component.onSave().then(value => { result = value; });
    await Promise.resolve();
    expect(result).toBeUndefined();
    updateResult$.next(item);
    await saving;
    expect(result).toBe(true);
  });

  it('reports an empty transcription RPC response as failure and preserves text', async () => {
    const { component, updateResult$ } = createComponent();
    const item = fragment();
    component.fragment = item;
    (component as any).editorServerText = item.text;
    component.form.get('body')!.setValue('<p>Edited</p>', { emitEvent: false });
    const saving = component.onSave();
    updateResult$.complete();
    expect(await saving).toBe(false);
    expect(component.form.get('body')!.value).toBe('<p>Edited</p>');
    expect(component.hasEdits).toBe(true);
  });

  it('preserves transcription and restores input when sign out is cancelled', async () => {
    const coordinator = new EditorSignOutService();
    const { component, fragmentLockService } = createComponent(new Subject<Fragment>(), coordinator);
    component.fragment = fragment();
    component.form.get('body')!.setValue('<p>Draft</p>');
    const end = vi.fn().mockName('end');
    expect(await coordinator.signOut(async () => {
      expect(component.signOutFrozen).toBe(true);
      expect(component.form.get('body')!.disabled).toBe(true);
      return 'cancel';
    }, end)).toBe('cancelled');
    expect(component.form.get('body')!.value).toBe('<p>Draft</p>');
    expect(component.form.get('body')!.enabled).toBe(true);
    expect(end).not.toHaveBeenCalled();
    expect(fragmentLockService.unlockFragment).not.toHaveBeenCalled();
  });

  it('waits for a pending transcription save before checking for unsaved edits', async () => {
    const coordinator = new EditorSignOutService();
    const { component, updateResult$ } = createComponent(new Subject<Fragment>(), coordinator);
    const item = fragment();
    component.fragment = item;
    component.form.get('body')!.setValue('<p>Draft</p>');
    const save = component.onSave();
    const choose = vi.fn().mockName('choose').mockResolvedValue('cancel');
    const end = vi.fn().mockName('end');
    const result = coordinator.signOut(choose, end);
    await Promise.resolve();
    expect(end).not.toHaveBeenCalled();
    updateResult$.next(item);
    expect(await save).toBe(true);
    expect(await result).toBe('signed-out');
    expect(choose).not.toHaveBeenCalled();
    expect(end).toHaveBeenCalledTimes(1);
  });

  it('saves a dirty transcription through the coordinator before ending authentication', async () => {
    const coordinator = new EditorSignOutService();
    const { component, updateResult$, rpcService } = createComponent(new Subject<Fragment>(), coordinator);
    const item = fragment();
    component.fragment = item;
    component.form.get('body')!.setValue('<p>Draft</p>');
    const end = vi.fn().mockName('end');
    const result = coordinator.signOut(async () => 'save', end);
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    expect(rpcService.updateFragment$).toHaveBeenCalledTimes(1);
    expect(end).not.toHaveBeenCalled();
    updateResult$.next(item);
    expect(await result).toBe('signed-out');
    expect(end).toHaveBeenCalledTimes(1);
  });

  it('preserves a locally edited date through a retained lock notification', async () => {
    const { component, selectedFragment$ } = createComponent();
    const original = fragment();
    component.ngOnInit();
    selectedFragment$.next(original);
    await Promise.resolve();
    await Promise.resolve();
    component.onDateSelected({ value: new Date(1942, 7, 10) } as any);
    expect(original.day).toBe(9);
    selectedFragment$.next(fragment({ lock: { ...original.lock!, lockTimeStamp: 2 } }));
    expect(component.fragment?.day).toBe(10);
    expect(component.hasEdits).toBe(true);
    expect(component.retainedEditConflict).toBe(false);
    component.ngOnDestroy();
  });

  it('keeps dirty text and the original version when retained content changes', async () => {
    const { component, selectedFragment$, rpcService } = createComponent();
    component.ngOnInit();
    selectedFragment$.next(fragment());
    await Promise.resolve();
    await Promise.resolve();
    component.form.get('body')!.setValue('<p>My draft</p>', { emitEvent: false });
    selectedFragment$.next(fragment({ version: 5, text: '<p>Other edit</p>' }));
    expect(component.form.get('body')!.value).toBe('<p>My draft</p>');
    expect(component.fragment?.version).toBe(4);
    expect(component.hasEdits).toBe(true);
    expect(component.retainedEditConflict).toBe(true);
    expect(await component.onSave()).toBe(false);
    expect(rpcService.updateFragment$).not.toHaveBeenCalled();
    component.ngOnDestroy();
  });

  it('aborts Save sign-out after a conflicting retained notification during the choice', async () => {
    const coordinator = new EditorSignOutService();
    const { component, selectedFragment$, rpcService } = createComponent(new Subject<Fragment>(), coordinator);
    component.ngOnInit();
    selectedFragment$.next(fragment());
    await Promise.resolve();
    await Promise.resolve();
    component.form.get('body')!.setValue('<p>My draft</p>', { emitEvent: false });
    const end = vi.fn().mockName('end');
    await expect(coordinator.signOut(async () => {
      selectedFragment$.next(fragment({ version: 5, text: '<p>Other edit</p>' }));
      return 'save';
    }, end)).rejects.toThrowError(/Transcription changed on the server/);
    expect(end).not.toHaveBeenCalled();
    expect(rpcService.updateFragment$).not.toHaveBeenCalled();
    expect(component.form.get('body')!.value).toBe('<p>My draft</p>');
    expect(component.signOutFrozen).toBe(false);
    component.ngOnDestroy();
  });

  it('continues to load newer retained content when the editor has no local edits', async () => {
    const { component, selectedFragment$ } = createComponent();
    component.ngOnInit();
    selectedFragment$.next(fragment());
    await Promise.resolve();
    await Promise.resolve();
    selectedFragment$.next(fragment({ version: 5, day: 11, text: '<p>New server text</p>' }));
    expect(component.form.get('body')!.value).toBe('<p>New server text</p>');
    expect(component.fragment?.day).toBe(11);
    expect(component.hasEdits).toBe(false);
    expect(component.retainedEditConflict).toBe(false);
    component.ngOnDestroy();
  });

  // ---------------------------------------------------------------------------
  // 0069-FEAT: fragment-lock refresh, expiry and conflict actions
  // ---------------------------------------------------------------------------

  async function settle(): Promise<void> {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  }

  /** Select an unlocked fragment through the retained stream and type a draft, taking the lock. */
  async function editingWithLock(updateResult$ = new Subject<Fragment>()) {
    const harness = createComponent(updateResult$);
    const { component, selectedFragment$ } = harness;
    component.ngOnInit();
    selectedFragment$.next(fragment({ lock: null }));
    await settle();
    component.form.get('body')!.setValue('<p>My draft</p>', { emitEvent: false });
    (component as any).inputSinceLockRefresh = true; // what a keystroke records
    (component as any).reconcileFragmentLock();       // what a keystroke triggers
    await settle();
    selectedFragment$.next(fragment());               // the Responder publishes the lock (user 7, session-1)
    await settle();
    return harness;
  }

  it('refreshes its lock at most once a minute and only after input (0069 E1)', async () => {
    vi.useFakeTimers();
    try {
      const { component, fragmentLockService } = await editingWithLock();
      expect(component.isLockedByMe).toBe(true);
      expect(fragmentLockService.lockFragmentForEdit).toHaveBeenCalledTimes(1);

      vi.advanceTimersByTime(TextPanelComponent.LOCK_REFRESH_INTERVAL_MS); // no input since the lock
      await settle();
      expect(fragmentLockService.lockFragmentForEdit).toHaveBeenCalledTimes(1);

      (component as any).inputSinceLockRefresh = true; // the user typed
      vi.advanceTimersByTime(TextPanelComponent.LOCK_REFRESH_INTERVAL_MS);
      await settle();
      expect(fragmentLockService.lockFragmentForEdit).toHaveBeenCalledTimes(2);
      expect(fragmentLockService.lockFragmentForEdit).toHaveBeenCalledWith(17);

      vi.advanceTimersByTime(TextPanelComponent.LOCK_REFRESH_INTERVAL_MS * 3); // walked away
      await settle();
      expect(fragmentLockService.lockFragmentForEdit).toHaveBeenCalledTimes(2);
      component.ngOnDestroy();
    } finally {
      vi.useRealTimers();
    }
  });

  it('does not re-take an expired lock from a retained notification, only on input (0069 E2)', async () => {
    const { component, selectedFragment$, fragmentLockService } = await editingWithLock();
    expect(fragmentLockService.lockFragmentForEdit).toHaveBeenCalledTimes(1);

    selectedFragment$.next(fragment({ lock: null })); // the Responder expired the lock
    await settle();
    expect(fragmentLockService.lockFragmentForEdit).toHaveBeenCalledTimes(1);
    expect(component.form.get('body')!.value).toBe('<p>My draft</p>');
    expect(component.lockExpired).toBe(true);
    expect(component.retainedEditConflict).toBe(false);

    (component as any).reconcileFragmentLock(); // the user types again
    await settle();
    expect(fragmentLockService.lockFragmentForEdit).toHaveBeenCalledTimes(2);
    expect(component.isLockedByMe).toBe(true);
    expect(component.lockExpired).toBe(false);
    component.ngOnDestroy();
  });

  it('re-takes an expired lock when Save is pressed, then saves (0069 E3)', async () => {
    const updateResult$ = new Subject<Fragment>();
    const { component, selectedFragment$, fragmentLockService, rpcService } = await editingWithLock(updateResult$);
    selectedFragment$.next(fragment({ lock: null }));
    await settle();
    expect(component.lockExpired).toBe(true);

    const saving = component.onSave();
    await settle();
    expect(fragmentLockService.lockFragmentForEdit).toHaveBeenCalledTimes(2);
    expect(rpcService.updateFragment$).toHaveBeenCalledTimes(1);
    updateResult$.next(fragment({ version: 5, text: '<p>My draft</p>', lock: null }));
    expect(await saving).toBe(true);
    component.ngOnDestroy();
  });

  it('turns a save refused as out of date into the conflict state, keeping the draft (0069 E3)', async () => {
    const updateResult$ = new Subject<Fragment>();
    const { component, fragmentLockService } = await editingWithLock(updateResult$);
    const saving = component.onSave();
    updateResult$.error(new Error('Stale update. incoming version: 4, original version: 5'));
    expect(await saving).toBe(false);
    await settle();
    expect(component.retainedEditConflict).toBe(true);
    expect(component.saveError).toBeNull();
    expect(component.form.get('body')!.value).toBe('<p>My draft</p>');
    expect(fragmentLockService.unlockFragmentAfterFailedEdit).toHaveBeenCalledWith(17);
    expect(fragmentLockService.lockFragmentForEdit).toHaveBeenCalledTimes(1); // no re-lock while in conflict
    component.ngOnDestroy();
  });

  it('Refresh discards the draft without asking and loads the latest version (0069 E5)', async () => {
    const { component, selectedFragment$ } = await editingWithLock();
    selectedFragment$.next(fragment({ version: 5, text: '<p>Other edit</p>', lock: null }));
    await settle();
    expect(component.retainedEditConflict).toBe(true);

    const confirmSpy = vi.spyOn(window, 'confirm').mockImplementation(() => undefined as any);
    component.refreshFromServer();
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(component.form.get('body')!.value).toBe('<p>Other edit</p>');
    expect(component.fragment?.version).toBe(5);
    expect(component.retainedEditConflict).toBe(false);
    expect(component.hasEdits).toBe(false);
    component.ngOnDestroy();
  });

  it('Refresh is offered with Save and undoes ordinary edits without asking (0085 E4)', async () => {
    const { component, fragmentLockService } = await editingWithLock();
    expect(component.retainedEditConflict).toBe(false);
    expect(component.showSave).toBe(true);
    expect(component.showRefresh).toBe(true);

    const confirmSpy = vi.spyOn(window, 'confirm').mockImplementation(() => undefined as any);
    component.refreshFromServer();
    await settle();
    expect(confirmSpy).not.toHaveBeenCalled();
    expect(component.form.get('body')!.value).not.toBe('<p>My draft</p>');
    expect(component.hasEdits).toBe(false);
    expect(component.showSave).toBe(false);
    expect(component.showRefresh).toBe(false);
    expect(fragmentLockService.unlockFragment).toHaveBeenCalled();
    component.ngOnDestroy();
  });

  it('Copy puts the draft on the clipboard and reports failure without losing it (0069 E5)', async () => {
    const { component } = await editingWithLock();
    const clipboard = {
      write: vi.fn().mockName('write').mockResolvedValue(undefined),
      writeText: vi.fn().mockName('writeText').mockResolvedValue(undefined)
    };
    vi.spyOn(navigator, 'clipboard', 'get').mockReturnValue(clipboard as any);

    await component.copyDraft();
    expect(vi.mocked(clipboard.write).mock.calls.length + vi.mocked(clipboard.writeText).mock.calls.length).toBe(1);
    expect(component.conflictActionMessage).toBe('Your text has been copied.');

    clipboard.write.mockRejectedValue(new Error('denied'));
    clipboard.writeText.mockRejectedValue(new Error('denied'));
    await component.copyDraft();
    expect(component.conflictActionMessage).toContain('Could not copy');
    expect(component.form.get('body')!.value).toBe('<p>My draft</p>');
    component.ngOnDestroy();
  });

  // ---------------------------------------------------------------------------
  // 0070-FEAT: drafts kept in this tab
  // ---------------------------------------------------------------------------

  async function draftLeftInTab(drafts: DraftStore): Promise<void> {
    const first = createComponent(new Subject<Fragment>(), undefined, drafts);
    first.component.ngOnInit();
    first.selectedFragment$.next(fragment({ lock: null }));
    await settle();
    first.component.form.get('body')!.setValue('<p>My draft</p>', { emitEvent: false });
    first.component.onDateSelected({ value: new Date(1942, 7, 10) } as any); // stores the draft
    await settle();
    first.component.ngOnDestroy(); // reload, authentication loss or leaving the page
  }

  it('restores a draft left in this tab and saves it by re-taking the lock (0070)', async () => {
    const drafts = new DraftStore(new MemoryStorage());
    await draftLeftInTab(drafts);
    expect(drafts.get(7, 'fragment', 17)?.baseVersion).toBe(4);

    const updateResult$ = new Subject<Fragment>();
    const { component, selectedFragment$, rpcService } = createComponent(updateResult$, undefined, drafts);
    component.ngOnInit();
    selectedFragment$.next(fragment({ lock: null }));
    await settle();
    expect(component.form.get('body')!.value).toBe('<p>My draft</p>');
    expect(component.fragment?.day).toBe(10);
    expect(component.hasEdits).toBe(true);
    expect(component.draftRestored).toBe(true);
    expect(component.retainedEditConflict).toBe(false);
    expect(component.lockExpired).toBe(true);

    const saving = component.onSave();
    await settle();
    expect(rpcService.updateFragment$).toHaveBeenCalledTimes(1);
    const sent = vi.mocked(rpcService.updateFragment$).mock.lastCall![0] as Fragment;
    expect(sent.day).toBe(10);
    expect(sent.version).toBe(4);
    updateResult$.next(fragment({ version: 5, day: 10, text: '<p>My draft</p>', lock: null }));
    expect(await saving).toBe(true);
    expect(drafts.get(7, 'fragment', 17)).toBeNull();
    expect(component.draftRestored).toBe(false);
    component.ngOnDestroy();
  });

  it('shows a draft from an older version as a conflict and never saves it (0070)', async () => {
    const drafts = new DraftStore(new MemoryStorage());
    await draftLeftInTab(drafts);
    const { component, selectedFragment$, rpcService } = createComponent(new Subject<Fragment>(), undefined, drafts);
    component.ngOnInit();
    selectedFragment$.next(fragment({ version: 5, text: '<p>Other edit</p>', lock: null }));
    await settle();
    expect(component.form.get('body')!.value).toBe('<p>My draft</p>');
    expect(component.retainedEditConflict).toBe(true);
    expect(component.fragment?.version).toBe(4);
    expect(await component.onSave()).toBe(false);
    expect(rpcService.updateFragment$).not.toHaveBeenCalled();

    component.refreshFromServer(); // Discard and load latest
    expect(component.form.get('body')!.value).toBe('<p>Other edit</p>');
    expect(drafts.get(7, 'fragment', 17)).toBeNull();
    component.ngOnDestroy();
  });

  it('does not offer another user the draft (0070)', async () => {
    const drafts = new DraftStore(new MemoryStorage());
    await draftLeftInTab(drafts);
    drafts.retainOnly(8); // another user signs in within the tab
    const { component, selectedFragment$ } = createComponent(new Subject<Fragment>(), undefined, drafts);
    component.ngOnInit();
    selectedFragment$.next(fragment({ lock: null }));
    await settle();
    expect(component.form.get('body')!.value).toBe('<p>Original text</p>');
    expect(component.hasEdits).toBe(false);
    expect(component.draftRestored).toBe(false);
    component.ngOnDestroy();
  });

  it('forgets a draft identical to the saved text (0070)', async () => {
    const drafts = new DraftStore(new MemoryStorage());
    drafts.put(7, 'fragment', 17, 4, { html: '<p>Original text</p>', year: 1942, month: 8, day: 9 });
    const { component, selectedFragment$ } = createComponent(new Subject<Fragment>(), undefined, drafts);
    component.ngOnInit();
    selectedFragment$.next(fragment({ lock: null }));
    await settle();
    expect(component.hasEdits).toBe(false);
    expect(component.draftRestored).toBe(false);
    expect(drafts.get(7, 'fragment', 17)).toBeNull();
    component.ngOnDestroy();
  });

});
