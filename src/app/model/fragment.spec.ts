import { AddFragmentRequest, Fragment, hasAuthoritativePage, hasImage, UpdateFragmentRequest, UpdateImageReferenceRequest } from './fragment';

describe('Fragment compatibility helpers', () => {
  const fragment = (overrides: Partial<Fragment> = {}): Fragment => ({
    id: 1,
    pageId: 2,
    imageId: null,
    marqueeId: 3,
    year: 1830,
    month: 1,
    day: 1,
    sequence: 1,
    version: 0,
    text: 'text',
    ...overrides
  });

  it('reports an image from a catalogue Image or a safe link (0093-CHG: no fragment type)', () => {
    expect(hasImage(fragment())).toBeFalse();
    expect(hasImage(fragment({ imageId: 91 }))).toBeTrue();
    expect(hasImage(fragment({ imageLinkUrl: 'https://example.test/a' }))).toBeTrue();
    expect(hasImage(fragment({ imageLinkUrl: 'javascript:alert(1)' }))).toBeFalse();
    expect(hasImage(null)).toBeFalse();
  });

  it('sends Marquee geometry all-or-nothing on addFragment (0093-CHG)', () => {
    const marquee = new AddFragmentRequest(2, 1830, 1, 1, 2, '', 10, 20, 40, 50);
    expect(JSON.parse(JSON.stringify(marquee))).toEqual({
      pageId: 2, year: 1830, month: 1, day: 1, sequence: 2, text: '', x: 10, y: 20, width: 40, height: 50
    });
    expect(() => new AddFragmentRequest(2, 1830, 1, 1, 2, '', 10, 20)).toThrow();
    const linked = AddFragmentRequest.withoutMarquee(2, 1830, 1, 1, 2, '', undefined, 'https://example.test/a');
    expect(JSON.parse(JSON.stringify(linked))).toEqual({
      pageId: 2, year: 1830, month: 1, day: 1, sequence: 2, text: '', imageLinkUrl: 'https://example.test/a'
    });
  });

  it('accepts only positive integer page ownership', () => {
    expect(hasAuthoritativePage(fragment({ pageId: 2 }))).toBeTrue();
    expect(hasAuthoritativePage(fragment({ pageId: null }))).toBeFalse();
    expect(hasAuthoritativePage(fragment({ pageId: 0 }))).toBeFalse();
    expect(hasAuthoritativePage(fragment({ pageId: 2.5 }))).toBeFalse();
  });


  it('serializes addFragment identity as server-authoritative', () => {
    const withImage = AddFragmentRequest.withoutMarquee(2, 1830, 1, 1, 2, 'image text', 91);
    expect(JSON.parse(JSON.stringify(withImage))).toEqual({
      pageId: 2,
      year: 1830,
      month: 1,
      day: 1,
      sequence: 2,
      text: 'image text',
      imageId: 91
    });
    expect(Object.hasOwn(withImage, 'id')).toBeFalse();
    expect(Object.hasOwn(withImage, 'type')).toBeFalse();
    expect(Object.hasOwn(withImage, 'marqueeId')).toBeFalse();

    const omitted = AddFragmentRequest.withoutMarquee(2, 1830, 1, 1, 2, 'image text');
    expect(Object.hasOwn(omitted, 'imageId')).toBeFalse();

    const cleared = AddFragmentRequest.withoutMarquee(2, 1830, 1, 1, 2, 'image text', null);
    expect(Object.hasOwn(cleared, 'imageId')).toBeTrue();
    expect(cleared.imageId).toBeNull();
  });

  it('keeps ordinary updateFragment requests free of Image identity fields', () => {
    const request = UpdateFragmentRequest.fromFragment(fragment({
      imageId: 91,
      marqueeId: null,
      lock: {
        lockUserId: 42,
        lockUserName: 'editor',
        lockKnownAs: 'Editor',
        lockTimeStamp: 1_798_912_800_000,
        lockSessionId: 'session-1'
      }
    }));

    expect(request).toEqual(new UpdateFragmentRequest(
      1,
      1830,
      1,
      1,
      1,
      0,
      'text'
    ));
    expect(Object.keys(request)).toEqual([
      'id',
      'year',
      'month',
      'day',
      'sequence',
      'version',
      'text'
    ]);
    expect(Object.hasOwn(request, 'pageId')).toBeFalse();
    expect(Object.hasOwn(request, 'type')).toBeFalse();
    expect(Object.hasOwn(request, 'marqueeId')).toBeFalse();
    expect(Object.hasOwn(request, 'imageId')).toBeFalse();
    expect(Object.hasOwn(request, 'lock')).toBeFalse();
  });

  it('omits null dates from year-owned annual update requests for mqtt-rpc', () => {
    const annual = fragment({
      id: 2355,
      pageId: null,
      diaryId: null,
      placement: 'EPILOGUE',
      month: null as unknown as number,
      day: null as unknown as number,
      marqueeId: null,
      text: '<p>Changed epilogue</p>'
    });
    const request = UpdateFragmentRequest.fromFragment(annual);
    expect(JSON.parse(JSON.stringify(request))).toEqual({
      id: 2355, year: 1830, sequence: 1, version: 0,
      text: '<p>Changed epilogue</p>'
    });
    expect(Object.hasOwn(request, 'month')).toBeFalse();
    expect(Object.hasOwn(request, 'day')).toBeFalse();
  });

  it('serializes deliberate IMAGE reference replacement with a positive imageId', () => {
    const imageFragment = fragment({
      imageId: 91,
      marqueeId: null
    }) as Fragment;

    const request = UpdateImageReferenceRequest.forFragment(imageFragment, 102);

    expect(JSON.parse(JSON.stringify(request))).toEqual({
      id: 1,
      year: 1830,
      month: 1,
      day: 1,
      sequence: 1,
      version: 0,
      text: 'text',
      imageId: 102
    });
    expect(Object.hasOwn(request, 'pageId')).toBeFalse();
    expect(Object.hasOwn(request, 'type')).toBeFalse();
    expect(Object.hasOwn(request, 'marqueeId')).toBeFalse();
  });

  it('serializes deliberate IMAGE reference clear with explicit null', () => {
    const imageFragment = fragment({
      imageId: 91,
      marqueeId: null
    }) as Fragment;

    const request = UpdateImageReferenceRequest.forFragment(imageFragment, null);

    expect(Object.hasOwn(request, 'marqueeId')).toBeFalse();
    expect(Object.hasOwn(request, 'imageId')).toBeTrue();
    expect(request.imageId).toBeNull();
    expect(JSON.parse(JSON.stringify(request)).imageId).toBeNull();
  });

  it('allows any fragment to gain an Image but rejects invalid Image IDs before RPC (0093-CHG)', () => {
    expect(JSON.parse(JSON.stringify(UpdateImageReferenceRequest.forFragment(
      fragment({ imageId: null, marqueeId: 3 }),
      102
    ))).imageId).toBe(102);

    const imageFragment = fragment({
      imageId: 91,
      marqueeId: null
    }) as Fragment;

    expect(() => UpdateImageReferenceRequest.forFragment(imageFragment, 0)).toThrowError(/positive integer/);
    expect(() => UpdateImageReferenceRequest.forFragment(imageFragment, 1.5)).toThrowError(/positive integer/);
  });

});
