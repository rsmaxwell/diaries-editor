import { Fragment, hasAuthoritativePage, PageOwnedFragment } from '../model/fragment';
import { Marquee } from '../model/marquee';
import { Page } from '../model/page';

/**
 * 0102-DEF: the rules that decide when a source-page action applies. The panel buttons and the
 * click handlers use these same functions (DESIGN.md R3), so a button is offered exactly when its
 * handler will act.
 *
 * `fragmentMarquee` is the selected fragment's marquee as found in the current page's marquees
 * (ModelContext.selectedFragmentMarquee$), not the separately selected marquee. It therefore does
 * not depend on the order in which the fragment and marquee selections arrive (DESIGN.md R7).
 */
export interface SourceSelection {
  fragment: Fragment | null | undefined;
  page: Page | null | undefined;
  fragmentMarquee: Marquee | null | undefined;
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

/** Add marquee: the selected fragment is on this page and has no marquee yet. */
export function canAddMarquee(selection: SourceSelection): boolean {
  return selectedFragmentOnPage(selection) && marqueeOfSelectedFragment(selection) === null;
}

/** Remove marquee (and Marquee drag mode): the selected fragment has a marquee on this page. */
export function canRemoveMarquee(selection: SourceSelection): boolean {
  return marqueeOfSelectedFragment(selection) !== null;
}
