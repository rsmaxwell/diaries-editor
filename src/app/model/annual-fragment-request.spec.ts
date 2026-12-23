import { AddAnnualFragmentRequest, NormaliseAnnualFragmentsRequest } from './annual-fragment-request';

describe('Annual Fragment RPC requests', () => {
  it('sends explicit year ownership without Page, Marquee or date fields', () => {
    const request = new AddAnnualFragmentRequest({
      year: 1832, placement: 'PREAMBLE', sequence: 1, text: '<p>Introduction</p>'
    });
    const json = JSON.stringify(request);
    expect(json).not.toContain('diaryId');
    expect(json).toContain('"placement":"PREAMBLE"');
    expect(json).not.toContain('pageId');
    expect(json).not.toContain('marqueeId');
    expect(json).not.toContain('month');
    expect(json).not.toContain('day');
    expect(json).not.toContain('imageId');
  });

  it('makes the Image optional and rejects a non-positive Image ID (0093-CHG)', () => {
    expect(() => new AddAnnualFragmentRequest({
      year: 1828, placement: 'EPILOGUE', sequence: 2, text: ''
    })).not.toThrow();
    expect(() => new AddAnnualFragmentRequest({
      year: 1828, placement: 'EPILOGUE', sequence: 2, text: '', imageId: 0
    })).toThrow();
  });

  it('allows text with a link and rejects unsafe links (0093-CHG)', () => {
    const linked = new AddAnnualFragmentRequest({
      year: 1828, placement: 'PREAMBLE', sequence: 1, text: 'Hello', imageLinkUrl: 'https://example.com'
    });
    expect(JSON.parse(JSON.stringify(linked)).imageLinkUrl).toBe('https://example.com');
    expect(JSON.stringify(linked)).not.toContain('"type"');
    expect(() => new AddAnnualFragmentRequest({
      year: 1828, placement: 'EPILOGUE', sequence: 1, text: '', imageId: 12, imageLinkUrl: 'javascript:alert(1)'
    })).toThrow();
  });


  it('rejects unsupported annual placement and type at runtime', () => {
    expect(() => new AddAnnualFragmentRequest({
      year: 1828, placement: 'DATED' as any,
      sequence: 1, text: 'Invalid placement'
    })).toThrow();
    expect(() => new NormaliseAnnualFragmentsRequest(1828, 'DATED' as any)).toThrow();
  });
  it('sends annual normalisation without a calendar date', () => {
    expect(JSON.stringify(new NormaliseAnnualFragmentsRequest(1828, 'EPILOGUE')))
      .toBe('{"year":1828,"placement":"EPILOGUE"}');
  });
});
