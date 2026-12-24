import { SignOutCoordinator, SignOutParticipant } from './sign-out-coordinator';

function participant(events: string[], dirty = true): SignOutParticipant {
  return {
    freeze: () => { events.push('freeze'); },
    settle: async () => { events.push('settle'); },
    hasUnsavedEdits: () => dirty,
    save: async () => { events.push('save'); dirty = false; },
    releaseLocks: async () => { events.push('unlock'); },
    resume: () => { events.push('resume'); }
  };
}

describe('SignOutCoordinator', () => {
  let coordinator: SignOutCoordinator;
  let events: string[];
  beforeEach(() => { coordinator = new SignOutCoordinator(); events = []; });

  it('settles, saves and unlocks before ending the session', async () => {
    coordinator.register(participant(events));
    expect(await coordinator.signOut(async () => 'save', () => events.push('end'))).toBe('signed-out');
    expect(events).toEqual(['freeze', 'settle', 'save', 'unlock', 'end']);
  });
  it('does not prompt for a clean editor', async () => {
    coordinator.register(participant(events, false));
    const choose = vi.fn().mockName('choose');
    await coordinator.signOut(choose, () => events.push('end'));
    expect(choose).not.toHaveBeenCalled();
    expect(events).toEqual(['freeze', 'settle', 'unlock', 'end']);
  });
  it('cancels without saving, unlocking or clearing authentication', async () => {
    coordinator.register(participant(events));
    expect(await coordinator.signOut(async () => 'cancel', () => events.push('end'))).toBe('cancelled');
    expect(events).toEqual(['freeze', 'settle', 'resume']);
  });
  it('discards only through successful session teardown, without saving', async () => {
    const p = participant(events);
    coordinator.register(p);
    await coordinator.signOut(async () => 'discard', () => events.push('end'));
    expect(p.hasUnsavedEdits()).toBe(true);
    expect(events).toEqual(['freeze', 'settle', 'unlock', 'end']);
  });
  it('does not unlock or end the session following a save failure', async () => {
    const p = participant(events);
    p.save = async () => { throw new Error('save failed'); };
    coordinator.register(p);
    await expect(coordinator.signOut(async () => 'save', () => events.push('end'))).rejects.toThrowError('save failed');
    expect(p.hasUnsavedEdits()).toBe(true);
    expect(events).toEqual(['freeze', 'settle', 'resume']);
  });
  it('preserves the discard buffer and authentication following unlock failure', async () => {
    const p = participant(events);
    p.releaseLocks = async () => { throw new Error('unlock failed'); };
    coordinator.register(p);
    await expect(coordinator.signOut(async () => 'discard', () => events.push('end'))).rejects.toThrowError('unlock failed');
    expect(p.hasUnsavedEdits()).toBe(true);
    expect(events).toEqual(['freeze', 'settle', 'resume']);
  });
  it('rejects concurrent sign-out attempts while awaiting a decision', async () => {
    coordinator.register(participant(events));
    let decide!: (choice: 'cancel') => void;
    const first = coordinator.signOut(() => new Promise(resolve => { decide = resolve; }), () => events.push('end'));
    await Promise.resolve();
    expect(await coordinator.signOut(async () => 'save', () => events.push('end'))).toBe('busy');
    decide('cancel');
    await first;
    expect(coordinator.inProgress).toBe(false);
  });
  it('aborts when the editing context changes while settling', async () => {
    const p = participant(events);
    const unregister = coordinator.register(p);
    p.settle = async () => unregister();
    await expect(coordinator.signOut(async () => 'discard', () => events.push('end'))).rejects.toThrowError(/Editing context changed/);
    expect(events).toEqual(['freeze', 'resume']);
  });
  it('refuses teardown if a save returns without clearing dirty state', async () => {
    const p = participant(events);
    p.save = async () => {};
    coordinator.register(p);
    await expect(coordinator.signOut(async () => 'save', () => events.push('end'))).rejects.toThrowError(/Unsaved edits remain/);
    expect(events).toEqual(['freeze', 'settle', 'resume']);
  });
});
