import { EditorSignOutService } from '../../user/signout/editor-sign-out.service';
import { of, Subject, throwError } from 'rxjs';
import { Fragment } from '../../model/fragment';
import { RpcError } from '../../mqtt/rpc.service';
import { AnnualEditorComponent } from './annual-editor.component';
import { TEXT_EDITOR_MODULES } from '../../fragment/quill-text-toolbar';
import { FragmentReorderService } from '../../fragment/fragment-reorder.service';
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

describe('AnnualEditorComponent (0054)', () => {
  it('uses the shared DATED toolbar without inline images', () => {
    const { component } = fixture();
    expect(component.editorModules).toBe(TEXT_EDITOR_MODULES);
  });
  const fragment = (overrides: Partial<Fragment> = {}): Fragment => ({
    id: 54, diaryId: null, year: 1830, month: null, day: null, placement: 'PREAMBLE',
    text: '<p>Original</p>', sequence: 1, version: 2,
    ...overrides
  } as Fragment);

  function fixture(signOut?: EditorSignOutService, drafts?: DraftStore, group: Fragment[] = []) {
    const mqtt = { getConnection: vi.fn().mockName('getConnection').mockResolvedValue({}) };
    const lists = { subscribeToTopicTree$: vi.fn().mockName('subscribeToTopicTree$').mockReturnValue(of(group)) };
    const rpc = {
      updateFragment$: vi.fn().mockName('updateFragment$').mockReturnValue(of(fragment())),
      updateImageLink$: vi.fn().mockName('updateImageLink$').mockReturnValue(of(fragment())),
      updateFragmentContent$: vi.fn().mockName('updateFragmentContent$').mockReturnValue(of(1)),
      addAnnualFragment$: vi.fn().mockName('addAnnualFragment$').mockReturnValue(of(fragment())),
      deleteFragment$: vi.fn().mockName('deleteFragment$').mockReturnValue(of({}))
    };
    const locks = {
      lockFragmentForEdit: vi.fn().mockName('lockFragmentForEdit').mockResolvedValue(true),
      unlockFragment: vi.fn().mockName('unlockFragment').mockResolvedValue(true),
      unlockFragmentAfterFailedEdit: vi.fn().mockName('unlockFragmentAfterFailedEdit').mockResolvedValue(undefined)
    };
    const alerts = { error: vi.fn().mockName('error') };
    const reorder = new FragmentReorderService(rpc as any, locks as any);
    const component = new AnnualEditorComponent(mqtt as any, lists as any, rpc as any, locks as any, alerts as any, reorder, signOut,
      undefined, drafts, { userId: 7 } as any);
    component.diaryId = 1;
    component.year = 1830;
    return { component, mqtt, lists, rpc, locks, alerts };
  }

  for (const placement of ['PREAMBLE', 'EPILOGUE'] as const) {
    it(`creates ${placement} rich HTML using the annual RPC`, async () => {
      const { component, rpc } = fixture();
      component.placement = placement;
      component.newText = '<p><strong>Hello</strong> <span style="color: rgb(200, 0, 0)">world</span></p>';
      await component.add();
      expect(rpc.addAnnualFragment$).toHaveBeenCalled();
      const request = vi.mocked(rpc.addAnnualFragment$).mock.lastCall![0];
      expect(request.placement).toBe(placement);
      expect(request.text).toContain('color:');
      expect(component.newText).toBe('');
    });

    it(`does not rewrite unchanged ${placement} HTML`, async () => {
      const { component, rpc, locks } = fixture();
      component.placement = placement;
      const item = fragment({ placement });
      await component.beginEdit(item);
      component.editText = '<p><span>Original</span></p>';
      component.onEditQuillCreated({
        root: document.createElement('div'),
        on: vi.fn().mockName('on'),
        off: vi.fn().mockName('off'),
        clipboard: { convert: ({ html }: { html: string ; }) => ({
          ops: [{ insert: html.replace(/<[^>]+>/g, '') + '\n' }]
        }) }
      } as any);
      await component.save(item);
      expect(rpc.updateFragment$).not.toHaveBeenCalled();
      expect(locks.unlockFragment).toHaveBeenCalledExactlyOnceWith(item.id, 'annual edit unchanged');
      expect(component.editingId).toBeNull();
    });
  }

  it('keeps original HTML when an edit is cancelled', async () => {
    const { component, rpc, locks } = fixture();
    await component.beginEdit(fragment());
    component.editText = '<p>Unwanted change</p>';
    await component.cancel();
    expect(rpc.updateFragment$).not.toHaveBeenCalled();
    expect(locks.unlockFragment).toHaveBeenCalledExactlyOnceWith(54, 'cancel annual edit');
  });

  it('retains lock and content after failed save, allowing retry', async () => {
    const { component, rpc, alerts } = fixture();
    const item = fragment();
    await component.beginEdit(item);
    component.editText = '<p>Edited</p>';
    rpc.updateFragment$.mockReturnValue(throwError(() => new RpcError(409, 'fragmentLocked')));
    await component.save(item);
    expect(component.editingId).toBe(54);
    expect(component.editText).toBe('<p>Edited</p>');
    expect(alerts.error).toHaveBeenCalled();
    expect(component.saveError).toContain('Someone else is editing this fragment.');
    rpc.updateFragment$.mockReturnValue(of(item));
    await component.save(item);
    expect(component.editingId).toBeNull();
    expect(component.saveError).toBeNull();
  });

  it('keeps the edit open when unlock fails', async () => {
    const { component, locks, alerts } = fixture();
    const item = fragment();
    await component.beginEdit(item);
    locks.unlockFragment.mockResolvedValue(false);
    await component.cancel();
    expect(component.editingId).toBe(item.id);
    expect(alerts.error).toHaveBeenCalled();
  });

  it('initialises from earliest DATED fragment belonging to the selected diary', () => {
    const { component } = fixture();
    component.pages = [{ id: 7, diaryId: 1 }, { id: 9, diaryId: 2 }] as any;
    (component as any).datedFragments = [
      fragment({ pageId: 7, placement: 'DATED', year: 1830 }),
      fragment({ pageId: 7, placement: 'DATED', year: 1828 }),
      fragment({ pageId: 9, placement: 'DATED', year: 1800 }),
      fragment({ pageId: 7, placement: 'PREAMBLE', year: 1700 })
    ];
    (component as any).initialiseYearFromDated();
    expect(component.year).toBe(1828);
    component.year = 1830;
    component.changeYear();
    (component as any).datedFragments.push(fragment({ pageId: 7, placement: 'DATED', year: 1827 }));
    (component as any).initialiseYearFromDated();
    expect(component.year).toBe(1830);
  });

  it('blocks oversized serialised HTML on both create and edit', async () => {
    const { component, rpc, alerts } = fixture();
    component.newText = '<p>' + 'a'.repeat(4096) + '</p>';
    await component.add();
    expect(rpc.addAnnualFragment$).not.toHaveBeenCalled();
    await component.beginEdit(fragment());
    component.editText = '<p>' + 'x'.repeat(4096) + '</p>';
    await component.save(fragment());
    expect(rpc.updateFragment$).not.toHaveBeenCalled();
    expect(component.editingId).toBe(54);
    expect(alerts.error).toHaveBeenCalled();
  });

  it('does not race a navigation unlock against an in-flight save', async () => {
    const { component, rpc, locks } = fixture();
    const pending = new Subject<Fragment>();
    rpc.updateFragment$.mockReturnValue(pending);
    await component.beginEdit(fragment());
    component.editText = '<p>Saving</p>';
    const save = component.save(fragment());
    component.ngOnDestroy();
    expect(locks.unlockFragment).not.toHaveBeenCalled();
    pending.next(fragment()); pending.complete();
    await save;
    expect(component.editingId).toBeNull();
  });

  it('releases a held edit lock before changing diary subscription', async () => {
    const { component, locks } = fixture();
    await component.beginEdit(fragment());
    component.diaryId = 2;
    component.ngOnChanges({ diaryId: { previousValue: 1, currentValue: 2, firstChange: false, isFirstChange: () => false } });
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    expect(locks.unlockFragment).toHaveBeenCalledWith(54, 'cancel annual edit');
    expect(component.editingId).toBeNull();
  });
  for (const placement of ['PREAMBLE', 'EPILOGUE'] as const) {
    it(`drag-reorders ${placement} within its year using the update RPC`, async () => {
      const { component, rpc, locks } = fixture();
      component.placement = placement;
      component.fragments = [
        fragment({ id: 11, placement, sequence: 1 }),
        fragment({ id: 12, placement, sequence: 2 }),
        fragment({ id: 13, placement, sequence: 3 })
      ];
      await component.drop({ previousIndex: 0, currentIndex: 2 } as any);
      expect(locks.lockFragmentForEdit).toHaveBeenCalledWith(11);
      const moved = vi.mocked(rpc.updateFragment$).mock.lastCall![0];
      expect(moved.id).toBe(11);
      expect(moved.sequence).toBeGreaterThan(3);
      expect(moved.year).toBe(1830);
      expect(moved.placement).toBe(placement);
      expect(component.fragments.map(f => f.id)).toEqual([12, 13, 11]);
      expect(component.reorderInFlight).toBe(false);
    });
  }

  it('restores original order and releases the lock if drag-reorder RPC fails', async () => {
    const { component, rpc, locks, alerts } = fixture();
    component.fragments = [fragment({ id: 11, sequence: 1 }), fragment({ id: 12, sequence: 2 })];
    rpc.updateFragment$.mockReturnValue(throwError(() => new Error('RPC failed')));
    await component.drop({ previousIndex: 0, currentIndex: 1 } as any);
    expect(component.fragments.map(f => f.id)).toEqual([11, 12]);
    expect(locks.unlockFragmentAfterFailedEdit).toHaveBeenCalledWith(11);
    expect(alerts.error).toHaveBeenCalled();
    expect(component.busy).toBe(false);
  });

  it('ignores drag-reorder during an edit or another operation', async () => {
    const { component, rpc } = fixture();
    component.fragments = [fragment({ id: 11 }), fragment({ id: 12, sequence: 2 })];
    component.editingId = 11;
    await component.drop({ previousIndex: 0, currentIndex: 1 } as any);
    component.editingId = null;
    component.busy = true;
    await component.drop({ previousIndex: 0, currentIndex: 1 } as any);
    expect(rpc.updateFragment$).not.toHaveBeenCalled();
  });

  it('reports annual save failure and success explicitly', async () => {
    const { component, rpc } = fixture();
    const item = fragment();
    await component.beginEdit(item);
    component.editText = '<p>Edited</p>';
    rpc.updateFragment$.mockReturnValue(throwError(() => new Error('failed')));
    expect(await component.save(item)).toBe(false);
    expect(component.editText).toBe('<p>Edited</p>');
    rpc.updateFragment$.mockReturnValue(of(item));
    expect(await component.save(item)).toBe(true);
  });

  it('reports annual creation failure without discarding the new buffer', async () => {
    const { component, rpc } = fixture();
    component.newText = '<p>New</p>';
    rpc.addAnnualFragment$.mockReturnValue(throwError(() => new Error('failed')));
    expect(await component.add()).toBe(false);
    expect(component.newText).toBe('<p>New</p>');
    rpc.addAnnualFragment$.mockReturnValue(of(fragment()));
    expect(await component.add()).toBe(true);
    expect(component.newText).toBe('');
  });

  it('preserves the annual buffer on sign-out unlock and reacquires before retrying save', async () => {
    const { component, locks, rpc } = fixture();
    const item = fragment();
    await component.beginEdit(item);
    component.editText = '<p>Keep this</p>';
    component.suspendForSignOut();
    await component.releaseLocksForSignOut();
    expect(component.editingId).toBe(item.id);
    expect(component.editText).toBe('<p>Keep this</p>');
    component.resumeAfterSignOut();
    locks.lockFragmentForEdit.mockResolvedValue(false);
    expect(await component.save(item)).toBe(false);
    expect(rpc.updateFragment$).not.toHaveBeenCalled();
    locks.lockFragmentForEdit.mockResolvedValue(true);
    expect(await component.save(item)).toBe(true);
    expect(locks.lockFragmentForEdit).toHaveBeenCalledTimes(3);
  });

  it('reports failed sign-out unlock and retries without discarding the buffer', async () => {
    const { component, locks } = fixture();
    await component.beginEdit(fragment());
    component.editText = '<p>Keep this</p>';
    component.suspendForSignOut();
    locks.unlockFragment.mockResolvedValue(false);
    await expect(component.releaseLocksForSignOut()).rejects.toThrow();
    expect(component.editText).toBe('<p>Keep this</p>');
    locks.unlockFragment.mockResolvedValue(true);
    await component.releaseLocksForSignOut();
    component.ngOnDestroy();
    expect(locks.unlockFragment).toHaveBeenCalledTimes(2);
  });

  it('waits for an outstanding annual save before releasing locks', async () => {
    const { component, locks, rpc } = fixture();
    const item = fragment();
    const pending = new Subject<Fragment>();
    rpc.updateFragment$.mockReturnValue(pending);
    await component.beginEdit(item);
    component.editText = '<p>Saving</p>';
    const save = component.save(item);
    component.suspendForSignOut();
    const cleanup = component.releaseLocksForSignOut();
    expect(locks.unlockFragment).not.toHaveBeenCalled();
    // 0069 E3: save first re-takes the lock, so the update request is sent one step later.
    for (let i = 0; i < 20 && !(vi.mocked(rpc.updateFragment$).mock.calls.length > 0); i++) await Promise.resolve();
    expect(rpc.updateFragment$).toHaveBeenCalled();
    expect(locks.unlockFragment).not.toHaveBeenCalled();
    pending.next(item); pending.complete();
    expect(await save).toBe(true);
    await cleanup;
    expect(locks.unlockFragment).not.toHaveBeenCalled();
  });

  it('registers a new annual draft and saves it before ending the session', async () => {
    const coordinator = new EditorSignOutService();
    const { component, rpc } = fixture(coordinator);
    component.newText = '<p>Draft</p>';
    const end = vi.fn().mockName('end');
    expect(await coordinator.signOut(async () => {
      expect(component.signOutSuspended).toBe(true);
      expect(await component.add()).toBe(false);
      return 'save';
    }, end)).toBe('signed-out');
    expect(rpc.addAnnualFragment$).toHaveBeenCalledTimes(1);
    expect(component.newText).toBe('');
    expect(end).toHaveBeenCalledTimes(1);
  });

  it('preserves annual changes on cancel and unregisters on destruction', async () => {
    const coordinator = new EditorSignOutService();
    const { component, locks } = fixture(coordinator);
    await component.beginEdit(fragment());
    component.editText = '<p>Unsaved</p>';
    const end = vi.fn().mockName('end');
    expect(await coordinator.signOut(async () => 'cancel', end)).toBe('cancelled');
    expect(component.editText).toBe('<p>Unsaved</p>');
    expect(component.signOutSuspended).toBe(false);
    expect(locks.unlockFragment).not.toHaveBeenCalled();
    component.ngOnDestroy();
    const choose = vi.fn().mockName('choose');
    expect(await coordinator.signOut(choose, end)).toBe('signed-out');
    expect(choose).not.toHaveBeenCalled();
  });

  it('saves a draft with text, an Image and a link together as one fragment (0093-CHG)', async () => {
    const { component, rpc } = fixture();
    component.newImageId = 12;
    component.newImageLinkUrl = 'https://example.test/a';
    component.newText = '<p>Caption</p>';
    expect(await component.add()).toBe(true);
    const request = vi.mocked(rpc.addAnnualFragment$).mock.lastCall![0];
    expect(request.text).toBe('<p>Caption</p>');
    expect(request.imageId).toBe(12);
    expect(request.imageLinkUrl).toBe('https://example.test/a');
    expect(JSON.stringify(request)).not.toContain('"type"');
  });

  it('chooses the new fragment Image from the catalogue dialog (0093-CHG)', async () => {
    const { component, rpc } = fixture();
    component.diaryName = 'diary-1828';
    const closed = new Subject<any>();
    const open = vi.fn().mockName('open').mockReturnValue({ closed });
    (component as any).dialog = { open };
    const choosing = component.chooseNewImage();
    const config = vi.mocked(open).mock.lastCall![1];
    expect(config.data.selectionMode).toBe('catalogue-image');
    expect(config.data.select).toBe(true);
    expect(config.data.path$.value).toBe('/diary-1828/images');
    closed.next({ url: 'u', name: 'img.png', imageId: 34, relativePath: 'images/img.png' });
    closed.complete();
    await choosing;
    expect(component.newImageId).toBe(34);
    expect(component.newImageLabel).toBe('images/img.png');
    expect(component.hasNewDraft()).toBe(true);
    component.newText = '<p>With image</p>';
    expect(await component.add()).toBe(true);
    expect(vi.mocked(rpc.addAnnualFragment$).mock.lastCall![0].imageId).toBe(34);
    expect(component.newImageId).toBeNull();
    expect(component.newImageLabel).toBe('');
  });

  it('keeps the draft Image when the catalogue dialog is cancelled or returns a non-catalogued file', async () => {
    const { component, alerts } = fixture();
    component.newImageId = 7;
    component.newImageLabel = 'images/seven.png';
    const cancelled = new Subject<any>();
    (component as any).dialog = { open: () => ({ closed: cancelled }) };
    const first = component.chooseNewImage();
    cancelled.next(undefined); cancelled.complete();
    await first;
    expect(component.newImageId).toBe(7);
    const plainFile = new Subject<any>();
    (component as any).dialog = { open: () => ({ closed: plainFile }) };
    const second = component.chooseNewImage();
    plainFile.next({ url: 'u', name: 'notes.txt' }); plainFile.complete();
    await second;
    expect(component.newImageId).toBe(7);
    expect(alerts.error).toHaveBeenCalledWith('The selected file is not a catalogued Image.');
    component.newImageLinkUrl = 'https://example.test/map';
    component.clearNewImage();
    expect(component.newImageId).toBeNull();
    expect(component.newImageLabel).toBe('');
    expect(component.newImageLinkUrl).toBe('');
  });

  it('clears the Image of an edited annual fragment, and with it the link, in one update (0093-CHG)', async () => {
    const { component, rpc } = fixture();
    const item = fragment({ imageId: 5, imageLinkUrl: 'https://example.test/map' });
    await component.beginEdit(item);
    expect(component.editImageId).toBe(5);
    component.clearEditImage();
    expect(component.editImageLinkUrl).toBe('');
    expect(await component.save(item)).toBe(true);
    expect(rpc.updateFragmentContent$).toHaveBeenCalledTimes(1);
    expect(vi.mocked(rpc.updateFragmentContent$).mock.lastCall![1]).toEqual({ imageId: null });
    expect(rpc.updateImageLink$).not.toHaveBeenCalled();
    expect(rpc.updateFragment$).not.toHaveBeenCalled();
  });

  it('gives an edited annual fragment an Image and a link together (0093-CHG)', async () => {
    const { component, rpc } = fixture();
    const item = fragment();
    await component.beginEdit(item);
    const closed = new Subject<any>();
    (component as any).dialog = { open: () => ({ closed }) };
    const choosing = component.chooseEditImage();
    closed.next({ url: 'u', name: 'p.png', imageId: 9, relativePath: 'images/p.png' }); closed.complete();
    await choosing;
    expect(component.editImageId).toBe(9);
    expect(component.editImageLabel).toBe('images/p.png');
    component.editImageLinkUrl = 'https://example.test/a';
    expect(await component.save(item)).toBe(true);
    expect(vi.mocked(rpc.updateFragmentContent$).mock.lastCall![1])
      .toEqual({ imageId: 9, link: { set: 'https://example.test/a' } });
  });

  it('changes only the link of an edited annual fragment that keeps its Image (0093-CHG)', async () => {
    const { component, rpc } = fixture();
    const item = fragment({ imageId: 5, imageLinkUrl: 'https://example.test/old' });
    await component.beginEdit(item);
    component.editImageLinkUrl = '';
    expect(await component.save(item)).toBe(true);
    expect(vi.mocked(rpc.updateFragmentContent$).mock.lastCall![1]).toEqual({ link: { clear: true } });
  });

  it('does not move a new annual draft to another inferred year', () => {
    const { component } = fixture();
    component.newText = '<p>Draft</p>';
    component.pages = [{ id: 7, diaryId: 1 }] as any;
    (component as any).datedFragments = [fragment({ pageId: 7, placement: 'DATED', year: 1828 })];
    (component as any).initialiseYearFromDated();
    expect(component.year).toBe(1830);
  });

  it('preserves a new draft and refuses Save sign-out after a diary change', async () => {
    const coordinator = new EditorSignOutService();
    const { component, rpc } = fixture(coordinator);
    component.newText = '<p>Draft</p>';
    const end = vi.fn().mockName('end');
    await expect(coordinator.signOut(async () => {
      component.diaryId = 2;
      component.ngOnChanges({ diaryId: { previousValue: 1, currentValue: 2, firstChange: false, isFirstChange: () => false } });
      return 'save';
    }, end)).rejects.toThrow();
    expect(component.year).toBe(1830);
    expect(component.newText).toBe('<p>Draft</p>');
    expect(rpc.addAnnualFragment$).not.toHaveBeenCalled();
    expect(end).not.toHaveBeenCalled();
  });

  it('preserves an edited row removed by retained updates and refuses unsafe saves', async () => {
    const { component, rpc } = fixture();
    const item = fragment();
    component.fragments = [item];
    await component.beginEdit(item);
    component.editText = '<p>Draft</p>';
    (component as any).acceptGroup([], 1830, 'PREAMBLE');
    expect(component.fragments.map(f => f.id)).toEqual([item.id]);
    expect(component.editText).toBe('<p>Draft</p>');
    expect(await component.save(item)).toBe(false);
    expect(rpc.updateFragment$).not.toHaveBeenCalled();
  });

  // 0069-FEAT: lock refresh while editing, and re-take before saving
  it('refreshes the annual edit lock only after the edit changes (0069 E1)', async () => {
    vi.useFakeTimers();
    try {
      const { component, locks } = fixture();
      await component.beginEdit(fragment());
      expect(locks.lockFragmentForEdit).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(AnnualEditorComponent.LOCK_REFRESH_INTERVAL_MS);
      expect(locks.lockFragmentForEdit).toHaveBeenCalledTimes(1);
      component.editText = '<p>Changed</p>';
      vi.advanceTimersByTime(AnnualEditorComponent.LOCK_REFRESH_INTERVAL_MS);
      expect(locks.lockFragmentForEdit).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(AnnualEditorComponent.LOCK_REFRESH_INTERVAL_MS * 3);
      expect(locks.lockFragmentForEdit).toHaveBeenCalledTimes(2);
      await component.cancel();
      component.editText = '<p>After cancel</p>';
      vi.advanceTimersByTime(AnnualEditorComponent.LOCK_REFRESH_INTERVAL_MS);
      expect(locks.lockFragmentForEdit).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('re-takes the lock before every annual save, as it may have expired (0069 E3)', async () => {
    const { component, locks, rpc } = fixture();
    const item = fragment();
    await component.beginEdit(item);
    component.editText = '<p>Edited</p>';
    expect(await component.save(item)).toBe(true);
    expect(locks.lockFragmentForEdit).toHaveBeenCalledTimes(2);
    expect(rpc.updateFragment$).toHaveBeenCalledTimes(1);
  });

  it('keeps the annual buffer when the expired lock was taken by someone else (0069 E3)', async () => {
    const { component, locks, rpc } = fixture();
    const item = fragment();
    await component.beginEdit(item);
    component.editText = '<p>Edited</p>';
    locks.lockFragmentForEdit.mockResolvedValue(false);
    expect(await component.save(item)).toBe(false);
    expect(rpc.updateFragment$).not.toHaveBeenCalled();
    expect(component.editingId).toBe(item.id);
    expect(component.editText).toBe('<p>Edited</p>');
  });

  // ---------------------------------------------------------------------------
  // 0070-FEAT: annual drafts kept in this tab
  // ---------------------------------------------------------------------------

  async function loadGroup(component: AnnualEditorComponent): Promise<void> {
    (component as any).subscribeToGroup();
    for (let i = 0; i < 10; i++) await Promise.resolve();
  }

  it('restores a new annual draft left in this tab for the same year and section (0070)', async () => {
    const drafts = new DraftStore(new MemoryStorage());
    const first = fixture(undefined, drafts).component;
    first.newText = '<p>Not yet added</p>';
    first.newImageId = 90;
    first.newImageLabel = 'images/x.jpg';
    first.newImageLinkUrl = 'https://example.test';
    first.ngOnDestroy();

    const other = fixture(undefined, drafts).component;
    other.placement = 'EPILOGUE';
    await loadGroup(other);
    expect(other.hasNewDraft()).toBe(false);

    const { component, rpc } = fixture(undefined, drafts);
    await loadGroup(component);
    expect(component.newText).toBe('<p>Not yet added</p>');
    expect(component.newImageId).toBe(90);
    expect(component.newImageLinkUrl).toBe('https://example.test');
    expect(component.newDraftRestored).toBe(true);

    expect(await component.add()).toBe(true);
    expect(rpc.addAnnualFragment$).toHaveBeenCalled();
    expect(drafts.get(7, 'annual', '1/1830/PREAMBLE/new')).toBeNull();
    expect(component.newDraftRestored).toBe(false);
  });

  it('forgets a discarded new annual draft (0070)', () => {
    const drafts = new DraftStore(new MemoryStorage());
    const { component } = fixture(undefined, drafts);
    component.newText = '<p>Draft</p>';
    component.persistDrafts();
    expect(drafts.get(7, 'annual', '1/1830/PREAMBLE/new')).not.toBeNull();
    component.discardNewDraft();
    expect(drafts.get(7, 'annual', '1/1830/PREAMBLE/new')).toBeNull();
  });

  async function editLeftInTab(drafts: DraftStore): Promise<void> {
    const { component } = fixture(undefined, drafts);
    await component.beginEdit(fragment());
    component.editText = '<p>Unsaved edit</p>';
    component.ngOnDestroy(); // stores the edit and releases the lock
  }

  it('offers an unsaved annual edit again and saves it after re-taking the lock (0070)', async () => {
    const drafts = new DraftStore(new MemoryStorage());
    await editLeftInTab(drafts);
    const { component, rpc, locks } = fixture(undefined, drafts, [fragment()]);
    await loadGroup(component);
    expect(component.storedEditIds.has(54)).toBe(true);
    expect(locks.lockFragmentForEdit).not.toHaveBeenCalled(); // nothing locked just by loading

    await component.resumeStoredEdit(component.fragments[0]);
    expect(component.editingId).toBe(54);
    expect(component.editText).toBe('<p>Unsaved edit</p>');
    expect(component.contextConflict).toBe(false);

    expect(await component.save(component.fragments[0])).toBe(true);
    expect(vi.mocked(rpc.updateFragment$).mock.lastCall![0].text).toBe('<p>Unsaved edit</p>');
    expect(drafts.get(7, 'annual', 'edit/54')).toBeNull();
    expect(component.storedEditIds.has(54)).toBe(false);
  });

  it('shows an annual edit from an older version as a conflict and never saves it (0070)', async () => {
    const drafts = new DraftStore(new MemoryStorage());
    await editLeftInTab(drafts);
    const { component, rpc } = fixture(undefined, drafts, [fragment({ version: 3, text: '<p>Newer</p>' })]);
    await loadGroup(component);
    await component.resumeStoredEdit(component.fragments[0]);
    expect(component.editText).toBe('<p>Unsaved edit</p>');
    expect(component.contextConflict).toBe(true);
    expect(await component.save(component.fragments[0])).toBe(false);
    expect(rpc.updateFragment$).not.toHaveBeenCalled();

    await component.cancel(); // Cancel discards the edit
    expect(drafts.get(7, 'annual', 'edit/54')).toBeNull();
  });

  it('discards an unsaved annual edit on request (0070)', async () => {
    const drafts = new DraftStore(new MemoryStorage());
    await editLeftInTab(drafts);
    const { component } = fixture(undefined, drafts, [fragment()]);
    await loadGroup(component);
    component.discardStoredEdit(component.fragments[0]);
    expect(component.storedEditIds.has(54)).toBe(false);
    expect(drafts.get(7, 'annual', 'edit/54')).toBeNull();
  });

});
