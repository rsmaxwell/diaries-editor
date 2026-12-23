
/**
 * 0093-CHG: there is one kind of fragment. Any fragment may have text, a
 * Marquee (DATED only), a catalogue Image and an external image link.
 */
export type FragmentPlacement = 'PREAMBLE' | 'DATED' | 'EPILOGUE';

export interface Fragment {
  id: number;
  pageId?: number | null;
  /** Explicit owner for year-level editorial content; the Page determines it for DATED. */
  diaryId?: number | null;
  /** Absent in old retained messages; absence means DATED. */
  placement?: FragmentPlacement | null;
  imageId?: number | null;
  /** Fragment-owned external destination, independent of the catalogue Image. */
  imageLinkUrl?: string | null;
  marqueeId: number | null;
  year: number;
  month: number;
  day: number;
  sequence: number;
  version: number;
  text: string;

  lock?: EditLockInfo | null;
}

export type PageOwnedFragment = Fragment & { pageId: number };

/** True when the fragment shows an image: a catalogue Image or a safe external link. */
export function hasImage(fragment: Fragment | null | undefined): boolean {
  return !!fragment && ((Number.isInteger(fragment.imageId) && (fragment.imageId as number) > 0)
    || safeImageLinkUrl(fragment.imageLinkUrl) !== null);
}

export function fragmentPlacement(fragment: Fragment): FragmentPlacement {
  return fragment.placement ?? 'DATED';
}

export function hasAuthoritativePage(fragment: Fragment | null | undefined): fragment is PageOwnedFragment {
  return !!fragment && Number.isInteger(fragment.pageId) && (fragment.pageId as number) > 0;
}

export class NormaliseFragmentsRequest {
  constructor(
    public year: number,
    public month: number,
    public day: number
  ) { };
}

/**
 * Creates a DATED fragment (0093-CHG: the only creation RPC). The Marquee
 * (all four of x, y, width, height), the catalogue Image and the image link are
 * each optional; absent values are omitted from the JSON entirely.
 */
export class AddFragmentRequest {
  declare public pageId: number;
  declare public year: number;
  declare public month: number;
  declare public day: number;
  declare public sequence: number;
  declare public text: string;
  declare public x?: number;
  declare public y?: number;
  declare public width?: number;
  declare public height?: number;
  declare public imageId?: number | null;
  declare public imageLinkUrl?: string;

  constructor(
    pageId: number,
    year: number,
    month: number,
    day: number,
    sequence: number,
    text: string,
    x?: number,
    y?: number,
    width?: number,
    height?: number
  ) {
    this.pageId = pageId;
    this.year = year;
    this.month = month;
    this.day = day;
    this.sequence = sequence;
    this.text = text;
    if (x !== undefined || y !== undefined || width !== undefined || height !== undefined) {
      if (x === undefined || y === undefined || width === undefined || height === undefined) {
        throw new Error('A Marquee needs x, y, width and height');
      }
      this.x = x;
      this.y = y;
      this.width = width;
      this.height = height;
    }
  }

  /** A fragment without a Marquee, optionally with an Image and a link. */
  static withoutMarquee(
    pageId: number, year: number, month: number, day: number, sequence: number, text: string,
    imageId?: number | null, imageLinkUrl?: string
  ): AddFragmentRequest {
    const request = new AddFragmentRequest(pageId, year, month, day, sequence, text);
    if (imageId !== undefined) request.imageId = imageId;
    if (imageLinkUrl !== undefined) request.imageLinkUrl = requireSafeImageLinkUrl(imageLinkUrl);
    return request;
  }
}

/**
 * Ordinary Fragment update request. Fragment relationship/identity fields are
 * deliberately omitted: `pageId`, `marqueeId` and `imageId` remain
 * responder-authoritative. Null relationship fields are deliberately omitted;
 * serialising them breaks mqtt-rpc Request's Map.copyOf(args).
 *
 * Omitting imageId also means "preserve the existing Image reference".
 */
export class UpdateFragmentRequest {
  // `declare` prevents class-field emit from creating undefined own properties.
  // Explicit constructor assignments retain the historic DATED request key
  // order while omitting null month/day fields on annual fragments.
  declare public id: number;
  declare public year: number;
  declare public month?: number;
  declare public day?: number;
  declare public sequence: number;
  declare public version: number;
  declare public text: string;

  constructor(
    id: number,
    year: number,
    month: number | null,
    day: number | null,
    sequence: number,
    version: number,
    text: string
  ) {
    this.id = id;
    this.year = year;
    // Annual fragments have no calendar day. mqtt-rpc's Request uses
    // Map.copyOf(args), which rejects null values before reaching the handler.
    // Omitting these keys is distinct from sending month:null/day:null.
    if (month != null) this.month = month;
    if (day != null) this.day = day;
    this.sequence = sequence;
    this.version = version;
    this.text = text;
  }

  static fromFragment(fragment: Fragment): UpdateFragmentRequest {
    console.log('UpdateFragmentRequest.fromFragment', {
      id: fragment.id,
      version: fragment.version
    });
    return new UpdateFragmentRequest(
      fragment.id, fragment.year, fragment.month, fragment.day,
      fragment.sequence, fragment.version, fragment.text
    );
  }
}

/**
 * Deliberate Image-reference mutation for an existing Fragment (any fragment, 0093-CHG).
 *
 * This request is intentionally separate from UpdateFragmentRequest so an
 * ordinary text/date/sequence update cannot accidentally become Image
 * authoring. A positive imageId attaches/replaces the reference; null clears
 * it. The preserve state is represented by using UpdateFragmentRequest instead
 * and therefore omitting imageId entirely.
 */
export class UpdateImageReferenceRequest extends UpdateFragmentRequest {
  private constructor(
    id: number,
    year: number,
    month: number,
    day: number,
    sequence: number,
    version: number,
    text: string,
    public imageId: number | null
  ) {
    super(id, year, month, day, sequence, version, text);
  }

  static forFragment(fragment: Fragment, imageId: number | null): UpdateImageReferenceRequest {
    if (imageId !== null && (!Number.isInteger(imageId) || imageId <= 0)) {
      throw new Error('Image id must be a positive integer or null');
    }

    return new UpdateImageReferenceRequest(
      fragment.id,
      fragment.year,
      fragment.month,
      fragment.day,
      fragment.sequence,
      fragment.version,
      fragment.text,
      imageId
    );
  }
}

/** Only deliberate link edits add either field; all other updates PRESERVE it. */
export class UpdateImageLinkRequest extends UpdateFragmentRequest {
  readonly imageLinkUrl?: string;
  readonly clearImageLinkUrl?: true;

  constructor(fragment: Fragment, intent: { set: string } | { clear: true }) {
    super(fragment.id, fragment.year, fragment.month, fragment.day,
      fragment.sequence, fragment.version, fragment.text);
    if ('set' in intent) this.imageLinkUrl = requireSafeImageLinkUrl(intent.set);
    else this.clearImageLinkUrl = true;
  }
}

/**
 * 0093-CHG: one update carrying text plus an Image change and/or a link change, so an
 * edit that changes several of them needs only one lock and one version bump.
 * `imageId` is omitted to preserve, a positive id to set, null to clear (the Responder
 * then clears the link too). The link intent is omitted to preserve.
 */
export class UpdateFragmentContentRequest extends UpdateFragmentRequest {
  declare public imageId?: number | null;
  declare public imageLinkUrl?: string;
  declare public clearImageLinkUrl?: true;

  constructor(
    fragment: Fragment,
    change: { imageId?: number | null; link?: { set: string } | { clear: true } }
  ) {
    super(fragment.id, fragment.year, fragment.month, fragment.day,
      fragment.sequence, fragment.version, fragment.text);
    if (change.imageId !== undefined) {
      if (change.imageId !== null && (!Number.isInteger(change.imageId) || change.imageId <= 0)) {
        throw new Error('Image id must be a positive integer or null');
      }
      this.imageId = change.imageId;
    }
    if (change.link) {
      if ('set' in change.link) this.imageLinkUrl = requireSafeImageLinkUrl(change.link.set);
      else this.clearImageLinkUrl = true;
    }
  }
}

/** Check untrusted retained URLs before presenting them as clickable links. */
export function safeImageLinkUrl(value: unknown): string | null {
  if (typeof value !== 'string' || !value.length || value.length > 4096 || /[\u0000-\u0020\u007f]/.test(value)) return null;
  if (!/^https?:\/\//i.test(value)) return null;
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol.toLowerCase()) ||
        !url.hostname || url.username || url.password) return null;
    return value; // Preserve query, fragment and existing percent encoding.
  } catch { return null; }
}

export function requireSafeImageLinkUrl(value: string): string {
  if (safeImageLinkUrl(value) === null) throw new Error('Enter an absolute http:// or https:// URL (maximum 4096 characters)');
  return value;
}

export class DeleteFragmentRequest {
  constructor(public id: number) { }
}

export interface EditLockInfo {
  lockUserId: number | null;
  lockUserName: string | null;
  lockKnownAs: string | null;
  lockTimeStamp: number | null;    // epoch millis
  lockSessionId: string | null;
}

export class LockFragmentRequest {
  constructor(public id: number) { }
  static fromId(id: number): LockFragmentRequest {
    return new LockFragmentRequest(id);
  }
}

export class UnlockFragmentRequest {
  constructor(public id: number) { }
  static fromId(id: number): UnlockFragmentRequest {
    return new UnlockFragmentRequest(id);
  }
}
