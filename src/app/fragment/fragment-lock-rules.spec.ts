import { isLockActive, isLockedByAnotherSession, isLockHeldBy } from './fragment-lock-rules';

// 0104-CHG: one rule for "who holds the fragment's lock", shared by the transcription panel and the source actions.
describe('Fragment lock rules (0104)', () => {
  const me = { userId: 7, sessionId: 'mine' };
  const lock = (lockUserId: number | null, lockSessionId: string | null) =>
    ({ lockUserId, lockUserName: null, lockKnownAs: null, lockTimeStamp: 1, lockSessionId });

  it('treats a lock as held only when it names a user and a session', () => {
    expect(isLockActive(null)).toBe(false);
    expect(isLockActive(undefined)).toBe(false);
    expect(isLockActive(lock(null, 's'))).toBe(false);
    expect(isLockActive(lock(7, null))).toBe(false);
    expect(isLockActive(lock(7, '  '))).toBe(false);
    expect(isLockActive(lock(7, 's'))).toBe(true);
  });

  it('holds the lock only in the same user and session', () => {
    expect(isLockHeldBy(lock(7, 'mine'), me)).toBe(true);
    expect(isLockHeldBy(lock(7, 'other-window'), me)).toBe(false);
    expect(isLockHeldBy(lock(8, 'mine'), me)).toBe(false);
    expect(isLockHeldBy(lock(7, 'mine'), { userId: null, sessionId: null })).toBe(false);
    expect(isLockHeldBy(lock(7, 'mine'), null)).toBe(false);
  });

  it('reports another session only for an active lock that is not ours', () => {
    expect(isLockedByAnotherSession({ lock: null }, me)).toBe(false);
    expect(isLockedByAnotherSession(null, me)).toBe(false);
    expect(isLockedByAnotherSession({ lock: lock(7, 'mine') }, me)).toBe(false);
    expect(isLockedByAnotherSession({ lock: lock(7, 'other-window') }, me)).toBe(true);
    expect(isLockedByAnotherSession({ lock: lock(8, 'theirs') }, me)).toBe(true);
    // Not signed in yet: any active lock is someone else's.
    expect(isLockedByAnotherSession({ lock: lock(8, 'theirs') }, null)).toBe(true);
  });
});
