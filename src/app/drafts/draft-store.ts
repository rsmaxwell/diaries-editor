import { Injectable } from '@angular/core';

/**
 * 0070-FEAT: unsaved editing drafts, kept in this browser tab only.
 *
 * Owner decisions (2026-12-23): drafts live in sessionStorage (they survive a
 * reload or a re-sign-in in the same tab and disappear when the tab closes),
 * belong to one user, are never shown to another user, and expire after
 * seven days. A draft records the server version it was started from so that
 * recovery never writes over a newer version.
 */
export type DraftKind = 'fragment' | 'annual';

export interface Draft<T = unknown> {
  userId: number;
  kind: DraftKind;
  id: string;
  /** Server version the edit started from (null for a new, unsaved item). */
  baseVersion: number | null;
  savedAt: number;
  payload: T;
}

@Injectable({ providedIn: 'root', useFactory: () => new DraftStore() })
export class DraftStore {
  static readonly PREFIX = 'diaries.draft.v1.';
  static readonly MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;
  /** After clear() no draft is written until a user signs in again (editors closing after sign-out). */
  private writesBlocked = false;

  constructor(
    private readonly storage: Storage | null = DraftStore.defaultStorage(),
    private readonly now: () => number = () => Date.now()
  ) {}

  private static defaultStorage(): Storage | null {
    try {
      return typeof sessionStorage === 'undefined' ? null : sessionStorage;
    } catch {
      return null;
    }
  }

  private key(userId: number, kind: DraftKind, id: string): string {
    return `${DraftStore.PREFIX}${userId}.${kind}.${id}`;
  }

  put<T>(userId: number | null | undefined, kind: DraftKind, id: string | number,
    baseVersion: number | null, payload: T): void {
    if (userId == null || !this.storage || this.writesBlocked) return;
    const draft: Draft<T> = { userId, kind, id: String(id), baseVersion, savedAt: this.now(), payload };
    try {
      this.storage.setItem(this.key(userId, kind, String(id)), JSON.stringify(draft));
    } catch (error) {
      // Quota or privacy mode: the draft stays in memory only.
      console.warn('DraftStore.put: unable to store draft', { kind, id, error });
    }
  }

  get<T>(userId: number | null | undefined, kind: DraftKind, id: string | number): Draft<T> | null {
    if (userId == null || !this.storage) return null;
    const key = this.key(userId, kind, String(id));
    const draft = this.read<T>(key);
    if (!draft) return null;
    if (draft.userId !== userId || this.expired(draft)) {
      this.storage.removeItem(key);
      return null;
    }
    return draft;
  }

  remove(userId: number | null | undefined, kind: DraftKind, id: string | number): void {
    if (userId == null || !this.storage) return;
    this.storage.removeItem(this.key(userId, kind, String(id)));
  }

  /** A user signed in within this tab: other users' drafts and expired drafts are removed. */
  retainOnly(userId: number): void {
    this.writesBlocked = false;
    for (const key of this.keys()) {
      const draft = this.read(key);
      if (!draft || draft.userId !== userId || this.expired(draft)) this.storage!.removeItem(key);
    }
  }

  /** Voluntary sign-out, or a duplicated tab: no draft survives. */
  clear(): void {
    this.writesBlocked = true;
    for (const key of this.keys()) this.storage!.removeItem(key);
  }

  private expired(draft: Draft): boolean {
    return this.now() - draft.savedAt > DraftStore.MAX_AGE_MS;
  }

  private read<T>(key: string): Draft<T> | null {
    try {
      const text = this.storage?.getItem(key);
      return text ? JSON.parse(text) as Draft<T> : null;
    } catch {
      return null;
    }
  }

  private keys(): string[] {
    if (!this.storage) return [];
    const keys: string[] = [];
    for (let i = 0; i < this.storage.length; i++) {
      const key = this.storage.key(i);
      if (key?.startsWith(DraftStore.PREFIX)) keys.push(key);
    }
    return keys;
  }
}
