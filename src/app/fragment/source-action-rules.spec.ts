import { canAddMarquee, canRemoveMarquee, marqueeOfSelectedFragment, SourceSelection } from './source-action-rules';

// 0102-DEF: one rule set for the source panel buttons and their click handlers.
describe('Source action rules (0102)', () => {
  const page = { id: 22, diaryId: 11 } as any;
  const fragment = { id: 33, pageId: 22, year: 1830, month: 2, day: 3, sequence: 1000 } as any;
  const own = { id: 44, fragmentId: 33, pageId: 22 } as any;
  const sel = (over: Partial<SourceSelection> = {}): SourceSelection => ({ fragment, page, fragmentMarquee: own, ...over });

  it('offers Remove (not Add) when the selected fragment has its own marquee on this page', () => {
    expect(marqueeOfSelectedFragment(sel())).toBe(own);
    expect(canRemoveMarquee(sel())).toBe(true);
    expect(canAddMarquee(sel())).toBe(false);
  });

  it('offers Add (not Remove) when the selected fragment has no marquee', () => {
    expect(canAddMarquee(sel({ fragmentMarquee: null }))).toBe(true);
    expect(canRemoveMarquee(sel({ fragmentMarquee: null }))).toBe(false);
  });

  it('ignores a marquee that belongs to another fragment or page', () => {
    expect(marqueeOfSelectedFragment(sel({ fragmentMarquee: { ...own, fragmentId: 99 } }))).toBeNull();
    expect(marqueeOfSelectedFragment(sel({ fragmentMarquee: { ...own, pageId: 23 } }))).toBeNull();
  });

  it('offers neither while another session holds the fragment lock (0104)', () => {
    const me = { userId: 7, sessionId: 'mine' };
    const locked = (userId: number, sessionId: string) =>
      ({ ...fragment, lock: { lockUserId: userId, lockUserName: null, lockKnownAs: null, lockTimeStamp: 1, lockSessionId: sessionId } });
    expect(canRemoveMarquee(sel({ fragment: locked(8, 'theirs'), me }))).toBe(false);
    expect(canAddMarquee(sel({ fragment: locked(8, 'theirs'), fragmentMarquee: null, me }))).toBe(false);
    expect(canRemoveMarquee(sel({ fragment: locked(7, 'other-window'), me }))).toBe(false);
    expect(canRemoveMarquee(sel({ fragment: locked(7, 'mine'), me }))).toBe(true);
    expect(canAddMarquee(sel({ fragment: locked(7, 'mine'), fragmentMarquee: null, me }))).toBe(true);
    // The marquee itself is still found (for display), only the actions are withheld.
    expect(marqueeOfSelectedFragment(sel({ fragment: locked(8, 'theirs'), me }))).toBe(own);
  });

  it('offers neither without a selected fragment on the page being shown', () => {
    for (const s of [sel({ fragment: null }), sel({ page: null }), sel({ page: { id: 23, diaryId: 11 } as any }),
                     sel({ fragment: { ...fragment, pageId: null } })]) {
      expect(canAddMarquee(s)).toBe(false);
      expect(canRemoveMarquee(s)).toBe(false);
    }
  });
});
