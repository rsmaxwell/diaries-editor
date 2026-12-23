import { AnnualPlacement } from './annual-fragments';
import { requireSafeImageLinkUrl } from './fragment';

/**
 * Explicit year-level creation request. Page, Marquee and day are not accepted by the responder.
 * 0093-CHG: no type; the Image and the link are optional.
 */
export class AddAnnualFragmentRequest {
  readonly year: number;
  readonly placement: AnnualPlacement;
  readonly sequence: number;
  readonly text: string;
  readonly imageId?: number;
  readonly imageLinkUrl?: string;

  constructor(input: {
    year: number; placement: AnnualPlacement;
    sequence: number; text: string;
    imageId?: number; imageLinkUrl?: string;
  }) {
    if (!Number.isSafeInteger(input.year) || input.year < 1 || input.year > 9999) throw new Error('Invalid year');
    if (input.placement !== 'PREAMBLE' && input.placement !== 'EPILOGUE')
      throw new Error('Annual placement must be PREAMBLE or EPILOGUE');
    if (!Number.isFinite(input.sequence)) throw new Error('Invalid sequence');
    if (input.imageId != null && (!Number.isSafeInteger(input.imageId) || input.imageId <= 0))
      throw new Error('Catalogue Image ID must be a positive integer');
    if (input.text.length > 4096) throw new Error('Text exceeds 4096 characters');
    this.year = input.year;
    this.placement = input.placement;
    this.sequence = input.sequence;
    this.text = input.text;
    if (input.imageId != null) this.imageId = input.imageId;
    if (input.imageLinkUrl) this.imageLinkUrl = requireSafeImageLinkUrl(input.imageLinkUrl);
  }
}

export class NormaliseAnnualFragmentsRequest {
  constructor(public year: number, public placement: AnnualPlacement) {
    if (!Number.isSafeInteger(year) || year < 1 || year > 9999 ||
        (placement !== 'PREAMBLE' && placement !== 'EPILOGUE')) throw new Error('Invalid annual group');
  }
}
