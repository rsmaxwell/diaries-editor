import { EditLockInfo, Fragment } from '../model/fragment';

/**
 * 0104-CHG: who holds a fragment's edit lock, shared by the transcription panel and the source-page
 * actions. The Responder refuses an edit unless the caller's session holds the lock (taking it if
 * free), and publishes the fragment unlocked when a lock is released or expires, so the retained
 * `lock` is the current state.
 */
export interface LockIdentity {
  userId: number | null;
  sessionId: string | null;
}

/** A lock is held when it names a user and a session. */
export function isLockActive(lock: EditLockInfo | null | undefined): lock is EditLockInfo {
  return !!lock
    && lock.lockUserId != null
    && lock.lockSessionId != null
    && lock.lockSessionId.trim() !== '';
}

/** The lock is held by this user in this session (another window of the same user is another session). */
export function isLockHeldBy(lock: EditLockInfo | null | undefined, me: LockIdentity | null | undefined): boolean {
  return isLockActive(lock)
    && me?.userId != null
    && me.sessionId != null
    && lock.lockUserId === me.userId
    && lock.lockSessionId === me.sessionId;
}

/** Another session holds the fragment's lock, so an edit from this session would be refused. */
export function isLockedByAnotherSession(
  fragment: Pick<Fragment, 'lock'> | null | undefined,
  me: LockIdentity | null | undefined
): boolean {
  const lock = fragment?.lock;
  return isLockActive(lock) && !isLockHeldBy(lock, me);
}
