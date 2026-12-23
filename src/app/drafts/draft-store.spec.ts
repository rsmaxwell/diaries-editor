import { DraftStore } from './draft-store';

class MemoryStorage implements Storage {
  private data = new Map<string, string>();
  get length(): number { return this.data.size; }
  clear(): void { this.data.clear(); }
  getItem(key: string): string | null { return this.data.get(key) ?? null; }
  key(index: number): string | null { return [...this.data.keys()][index] ?? null; }
  removeItem(key: string): void { this.data.delete(key); }
  setItem(key: string, value: string): void { this.data.set(key, value); }
}

describe('DraftStore (0070)', () => {
  let storage: MemoryStorage;
  let now: number;
  let store: DraftStore;

  beforeEach(() => {
    storage = new MemoryStorage();
    now = 1_000_000;
    store = new DraftStore(storage, () => now);
  });

  it('stores and returns a draft for its user only', () => {
    store.put(7, 'fragment', 17, 3, { html: '<p>x</p>' });
    expect(store.get<{ html: string }>(7, 'fragment', 17)?.payload.html).toBe('<p>x</p>');
    expect(store.get(7, 'fragment', 17)?.baseVersion).toBe(3);
    expect(store.get(8, 'fragment', 17)).toBeNull();
  });

  it('ignores a missing user', () => {
    store.put(null, 'fragment', 17, 3, {});
    expect(storage.length).toBe(0);
    expect(store.get(null, 'fragment', 17)).toBeNull();
  });

  it('expires drafts after seven days', () => {
    store.put(7, 'fragment', 17, 3, {});
    now += DraftStore.MAX_AGE_MS + 1;
    expect(store.get(7, 'fragment', 17)).toBeNull();
    expect(storage.length).toBe(0);
  });

  it('removes other users and expired drafts when a user signs in', () => {
    store.put(7, 'fragment', 1, 1, {});
    store.put(8, 'fragment', 2, 1, {});
    storage.setItem('unrelated', 'kept');
    store.retainOnly(7);
    expect(store.get(7, 'fragment', 1)).not.toBeNull();
    expect(store.get(8, 'fragment', 2)).toBeNull();
    expect(storage.getItem('unrelated')).toBe('kept');
  });

  it('clear removes every draft but nothing else', () => {
    store.put(7, 'fragment', 1, 1, {});
    store.put(7, 'annual', '3/2026', null, {});
    storage.setItem('accessToken', 'kept');
    store.clear();
    expect(storage.length).toBe(1);
    expect(storage.getItem('accessToken')).toBe('kept');
  });

  it('writes nothing after clear until a user signs in again', () => {
    store.clear();
    store.put(7, 'fragment', 1, 1, {});
    expect(storage.length).toBe(0);
    store.retainOnly(7);
    store.put(7, 'fragment', 1, 1, {});
    expect(store.get(7, 'fragment', 1)).not.toBeNull();
  });

  it('remove deletes one draft', () => {
    store.put(7, 'fragment', 1, 1, {});
    store.put(7, 'fragment', 2, 1, {});
    store.remove(7, 'fragment', 1);
    expect(store.get(7, 'fragment', 1)).toBeNull();
    expect(store.get(7, 'fragment', 2)).not.toBeNull();
  });
});
