import type { MockedObject } from 'vitest';
import { EditorSignOutService } from './editor-sign-out.service';
import { FragmentLockService } from '../../fragment/fragment-lock.service';

describe('EditorSignOutService', () => {
  let locks: MockedObject<FragmentLockService>;
  let service: EditorSignOutService;
  let events: string[];
  beforeEach(() => {
    events = [];
    locks = {
      releaseSessionLocksForSignOut: vi.fn().mockName('FragmentLockService.releaseSessionLocksForSignOut')
    } as unknown as MockedObject<FragmentLockService>;
    locks.releaseSessionLocksForSignOut.mockImplementation(async () => { events.push('session unlock'); });
    service = new EditorSignOutService(locks);
  });

  function registerEditor() {
    let dirty = true;
    const editor = {
      freeze: () => { events.push('freeze'); },
      settle: async () => { events.push('settle'); },
      hasUnsavedEdits: () => dirty,
      save: async () => { events.push('save'); dirty = false; },
      releaseLocks: async () => { events.push('editor unlock'); },
      resume: () => { events.push('resume'); }
    };
    service.register(editor);
    return editor;
  }

  it('cleans remaining session locks after editor saves and unlocks', async () => {
    registerEditor();
    expect(await service.signOut(async () => 'save', () => { events.push('end'); })).toBe('signed-out');
    expect(events).toEqual(['freeze', 'settle', 'save', 'editor unlock', 'session unlock', 'end']);
  });

  it('cleans session locks even when no editor is mounted', async () => {
    const choose = vi.fn().mockName('choose');
    await service.signOut(choose, () => { events.push('end'); });
    expect(choose).not.toHaveBeenCalled();
    expect(events).toEqual(['session unlock', 'end']);
  });

  it('preserves discard buffer and resumes editing after session unlock failure', async () => {
    const editor = registerEditor();
    locks.releaseSessionLocksForSignOut.mockRejectedValue(new Error('unlock failed'));
    const end = vi.fn().mockName('end');
    await expect(service.signOut(async () => 'discard', end)).rejects.toThrowError('unlock failed');
    expect(end).not.toHaveBeenCalled();
    expect(editor.hasUnsavedEdits()).toBe(true);
    expect(events).toEqual(['freeze', 'settle', 'editor unlock', 'resume']);
    expect(service.inProgress).toBe(false);
  });

  it('does not release session locks when sign out is cancelled', async () => {
    registerEditor();
    const end = vi.fn().mockName('end');
    expect(await service.signOut(async () => 'cancel', end)).toBe('cancelled');
    expect(locks.releaseSessionLocksForSignOut).not.toHaveBeenCalled();
    expect(end).not.toHaveBeenCalled();
  });
});
