import { Fragment, hasAuthoritativePage, PageOwnedFragment } from '../model/fragment';
import { Marquee } from '../model/marquee';
import { Diary } from '../model/diary';
import { Page } from '../model/page';
import { isLockedByAnotherSession, LockIdentity } from './fragment-lock-rules';

/**
 * 0102-DEF: the rules that decide when a source-page action applies. The panel buttons and the
 * click handlers use these same functions (DESIGN.md R3), so a button is offered exactly when its
 * handler will act.
 *
 * `fragmentMarquee` is the selected fragment's marquee as found in the current page's marquees
 * (ModelContext.selectedFragmentMarquee$), not the separately selected marquee. It therefore does
 * not depend on the order in which the fragment and marquee selections arrive (DESIGN.md R7).
 *
 * `me` is the signed-in user and session (0104-CHG): the marquee actions need the fragment's lock,
 * so they are not offered while another session holds it.
 */
export interface SourceSelection {
  fragment: Fragment | null | undefined;
  page: Page | null | undefined;
  fragmentMarquee: Marquee | null | undefined;
  me?: LockIdentity | null;
}

/** The selected fragment belongs to the source page being shown. */
export function selectedFragmentOnPage(selection: SourceSelection): selection is SourceSelection & {
  fragment: PageOwnedFragment;
  page: Page;
} {
  const { fragment, page } = selection;
  return hasAuthoritativePage(fragment) && !!page && fragment.pageId === page.id;
}

/** The selected fragment's marquee on this page, or null. */
export function marqueeOfSelectedFragment(selection: SourceSelection): Marquee | null {
  if (!selectedFragmentOnPage(selection)) return null;
  const marquee = selection.fragmentMarquee;
  return !!marquee && marquee.fragmentId === selection.fragment.id && marquee.pageId === selection.fragment.pageId
    ? marquee
    : null;
}

/** 0104-CHG: another session holds the selected fragment's lock, so marquee edits would be refused. */
export function selectedFragmentLockedElsewhere(selection: SourceSelection): boolean {
  return isLockedByAnotherSession(selection.fragment, selection.me);
}

/** Add marquee: the selected fragment is on this page, has no marquee yet and is not locked by another session. */
export function canAddMarquee(selection: SourceSelection): boolean {
  return selectedFragmentOnPage(selection) && marqueeOfSelectedFragment(selection) === null
    && !selectedFragmentLockedElsewhere(selection);
}

/**
 * Remove marquee (and Marquee drag mode): the selected fragment has a marquee on this page and is not
 * locked by another session.
 */
export function canRemoveMarquee(selection: SourceSelection): boolean {
  return marqueeOfSelectedFragment(selection) !== null && !selectedFragmentLockedElsewhere(selection);
}

/** Add fragment (merged action): a page of the selected diary is shown. */
export function canAddFragment(diary: Diary | null | undefined, page: Page | null | undefined): boolean {
  return !!diary && Number.isInteger(diary.id) && diary.id > 0 &&
    !!page && Number.isInteger(page.id) && page.id > 0 && page.diaryId === diary.id;
}

/** 0102-DEF: Ctrl (Option on a Mac; Ctrl-click is the Mac's right click) makes a drag move the marquee, while held. */
export function isMacPlatform(): boolean {
  const nav = typeof navigator !== 'undefined' ? navigator : null;
  const platform = (nav as any)?.userAgentData?.platform ?? nav?.platform ?? '';
  return /mac/i.test(platform);
}

export function isMarqueeModifierKey(key: string, mac = isMacPlatform()): boolean {
  return mac ? key === 'Alt' : key === 'Control';
}

export function marqueeModifierHeld(event: { ctrlKey: boolean; altKey: boolean }, mac = isMacPlatform()): boolean {
  return mac ? event.altKey : event.ctrlKey;
}
