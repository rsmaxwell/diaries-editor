/** A mounted editing surface or session-level operation tracker.
 * freeze must synchronously stop new user edits/operations; release must be
 * safe even after a failed freeze. Neither may discard an unsaved buffer.
 */
export interface SignOutParticipant {
  freeze(): void;
  settle(): Promise<void>;
  hasUnsavedEdits(): boolean;
  save(): Promise<void>;
  releaseLocks(): Promise<void>;
  resume(): void;
}

export type SignOutChoice = 'save' | 'discard' | 'cancel';
export type SignOutResult = 'signed-out' | 'cancelled' | 'busy';

/** Coordinates editing before authentication teardown. No UI or token storage
 * dependency: the application supplies the decision and final session action.
 */
export class SignOutCoordinator {
  private readonly participants = new Set<SignOutParticipant>();
  private revision = 0;
  private running = false;

  get inProgress(): boolean { return this.running; }

  /** 0070: true when any mounted editor holds unsaved edits (a failing check counts as unsaved). */
  hasUnsavedEdits(): boolean {
    return [...this.participants].some(p => {
      try {
        return p.hasUnsavedEdits();
      } catch {
        return true;
      }
    });
  }

  register(participant: SignOutParticipant): () => void {
    if (this.participants.has(participant)) throw new Error('Editor already registered');
    this.participants.add(participant);
    this.revision++;
    return () => {
      if (this.participants.delete(participant)) this.revision++;
    };
  }

  protected async releaseRemainingSessionLocks(): Promise<void> {}

  async signOut(
    choose: () => Promise<SignOutChoice>,
    endSession: () => void
  ): Promise<SignOutResult> {
    if (this.running) return 'busy';
    this.running = true;
    const revision = this.revision;
    const participants = [...this.participants];
    const frozen: SignOutParticipant[] = [];
    let signedOut = false;
    const check = () => {
      if (revision !== this.revision) throw new Error('Editing context changed during sign out; please retry');
    };
    try {
      for (const p of participants) {
        frozen.push(p);
        p.freeze();
      }
      // Settle acknowledged operations before inspecting optimistic dirty state.
      for (const p of participants) { await p.settle(); check(); }
      check();
      const dirty = participants.filter(p => p.hasUnsavedEdits());
      if (dirty.length) {
        const choice = await choose();
        check();
        if (choice === 'cancel') return 'cancelled';
        if (choice !== 'save' && choice !== 'discard') throw new Error('Invalid sign-out decision');
        if (choice === 'save') {
          for (const p of dirty) {
            await p.save();
            check();
            if (p.hasUnsavedEdits()) throw new Error('Unsaved edits remain after save');
          }
        }
        // Discard is intentionally deferred to successful route teardown.
        // A failed unlock must not silently destroy the editing buffer.
      }
      for (const p of participants) { await p.releaseLocks(); check(); }
      await this.releaseRemainingSessionLocks();
      check();
      endSession();
      signedOut = true;
      return 'signed-out';
    } finally {
      this.running = false;
      if (!signedOut) {
        for (const p of frozen.reverse()) p.resume();
      }
    }
  }
}
