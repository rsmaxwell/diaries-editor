import { RpcError } from '../mqtt/rpc.service';
import {
  alertText, decodeReason, describeReason, describeRpcError, escapeHtml, formatReason, GENERIC_MESSAGE,
  insertText, REASON_MESSAGES, TIMEOUT_MESSAGE, UNREADABLE_REPLY_MESSAGE
} from './rpc-reason';

/** 0090-CHG + 0086-FEAT + 0091-DEF: the catalogue codes (library 15, Diaries 71; 'success' shows nothing). */
const CATALOGUE_CODES = [
  'requestUndecodable', 'requestMissing', 'functionMissing', 'functionUnknown', 'argumentMissing', 'argumentNull',
  'argumentWrongType', 'argumentOutOfRange', 'argumentWrongSize', 'argumentTooLarge', 'argumentInvalid', 'tokenExpired', 'requestTooLarge',
  'unexpectedError',
  'badCredentials', 'accountPending', 'accountDisabled', 'accountNotActive', 'accountNotSetUp', 'accountNoRole',
  'signInRequired', 'sessionInvalid', 'permissionDenied',
  'fieldMissing', 'fieldInvalid', 'fieldTooShort', 'fieldTooLong', 'fieldBadFormat', 'fieldBadEmail', 'fieldBadPhone',
  'alreadyRegistered', 'registrationFailed',
  'fragmentNotFound', 'fragmentChanged', 'staleVersion', 'sequenceChanged', 'fragmentLocked', 'fragmentLockedElsewhere',
  'fragmentNotLocked', 'fragmentFieldFixed', 'fragmentDetailsInvalid', 'pageNotFound', 'idInvalid', 'textTooLong',
  'sequenceInvalid', 'yearInvalid', 'dateInvalid', 'annualNoPage', 'datedNeedsPage',
  'fragmentPublishFailed',
  'imageNotFound', 'imageNameNotFound', 'imageLinkInvalid', 'imageLinkConflict', 'imageLinkClearInvalid', 'imageLinkRequiresImage',
  'marqueeGeometryInvalid', 'marqueeExists', 'marqueeMismatch', 'marqueeChanged', 'marqueeFragmentType',
  'storageUnavailable', 'pathInvalid', 'pathProtected', 'directoryNotEmpty', 'fileExists', 'fileSizeInvalid',
  'fileTypeUnsupported', 'uploadInvalid', 'imageFileMissing', 'imageReferenced', 'imageDeleteFailed',
  'imageDeleteUnconfirmed', 'imageUploadFailed', 'imageUploadUnconfirmed', 'imagePublishFailed',
  'credentialsChanged', 'currentPasswordWrong', 'fieldWeakPassword', 'fieldTooManyBytes',
  'userNotFound', 'cannotChangeOwnAccount', 'cannotChangeAdmin'
];

describe('RPC reasons (0088-FEAT, 0090-CHG)', () => {
  it('has English text for every catalogue code and nothing else', () => {
    expect(CATALOGUE_CODES.length).toBe(83); // 0093-CHG retired three type reasons, added imageLinkRequiresImage
    expect(Object.keys(REASON_MESSAGES).sort()).toEqual([...CATALOGUE_CODES].sort());
  });

  it('puts typed inserts in order and words keys', () => {
    expect(describeReason({ code: 'fragmentChanged', inserts: [42] }))
      .toBe('Fragment 42 was changed by someone else. Refresh and try again.');
    expect(describeReason({ code: 'argumentWrongType', inserts: ['day', 'number', 'string'] }))
      .toBe("'day' must be a number, not text.");
    expect(describeReason({ code: 'fragmentFieldFixed', inserts: ['diary'] }))
      .toBe("A fragment's diary cannot be changed.");
    expect(describeReason({ code: 'fieldTooShort', inserts: ['knownas', 3] }))
      .toBe('Known as must be at least 3 characters');
    expect(describeReason({ code: 'dateInvalid', inserts: ['1830-02-30'] }))
      .toBe('1830-02-30 is not a valid date.');
    expect(describeReason({ code: 'staleVersion', inserts: [3, 5] }))
      .toBe('This was changed by someone else (your version 3, now 5). Refresh and try again.');
    expect(describeReason({ code: 'imageNameNotFound', inserts: ['diary/images/a.png'] }))
      .toBe("Image 'diary/images/a.png' could not be found. Refresh and try again.");
    expect(describeReason({ code: 'fieldTooManyBytes', inserts: ['newPassword', 72] }))
      .toBe('New password is too long (at most 72 bytes)');
    expect(describeReason({ code: 'fieldWeakPassword', inserts: ['newPassword'] }))
      .toBe('New password must include upper- and lower-case letters, a digit and a special character');
    expect(describeReason({ code: 'userNotFound', inserts: [9] })).toBe('User 9 no longer exists. Refresh and try again.');
    expect(describeReason({ code: 'requestTooLarge', inserts: [31457280, 33000000] }))
      .toBe('The request is too large to send (33000000 bytes; at most 31457280 bytes).');
  });

  it('shows numbers as plain digits and booleans as true or false', () => {
    expect(describeReason({ code: 'yearInvalid', inserts: [1828] })).toBe('1828 is not a valid year.');
    expect(describeReason({ code: 'argumentTooLarge', inserts: ['data', 1048576, 2097152] }))
      .toBe("'data' must be at most 1048576 bytes, not 2097152.");
    expect(insertText(2.5)).toBe('2.5');
    expect(insertText(true)).toBe('true');
    expect(insertText('x')).toBe('x');
  });

  it('shows ? for a missing insert, ignores extra inserts, and passes unknown keys through', () => {
    vi.spyOn(console, 'warn').mockReturnValue(undefined);
    expect(formatReason({ text: '{0} and {1}' }, ['a'], 'x')).toBe('a and ?');
    expect(console.warn).toHaveBeenCalled();
    expect(formatReason({ text: '{0}' }, ['a', 'b'])).toBe('a');
    expect(formatReason({ text: '{0}', keys: { 0: 'kind' } }, ['futureKind'])).toBe('futureKind');
    expect(formatReason({ text: '{0}', keys: { 0: 'kind' } }, [7])).toBe('7');
  });

  it('reads the reason and typed inserts of an RpcError (tolerantly)', () => {
    expect(decodeReason(new RpcError(409, 'fragmentLocked'))).toEqual({ code: 'fragmentLocked', inserts: [] });
    expect(decodeReason(new RpcError(400, 'fieldTooShort', undefined, ['knownas', 3])))
      .toEqual({ code: 'fieldTooShort', inserts: ['knownas', 3] });
    expect(decodeReason(new RpcError(400, 'x', undefined, null))?.inserts).toEqual([]);
    expect(decodeReason(new RpcError(400, 'x', undefined, [null, 1, false, { a: 1 }]))?.inserts)
      .toEqual(['', 1, false, '[object Object]']);
    expect(decodeReason(new Error('x'))).toBeNull();
  });

  it('describes a refusal, with an optional action', () => {
    expect(describeRpcError(new RpcError(403, 'accountPending'))).toBe('Your account is waiting for approval.');
    expect(describeRpcError(new RpcError(500, 'unexpectedError', undefined, ['2dff5680']), 'Could not save the page'))
      .toBe('Could not save the page: The server could not complete the request (ref 2dff5680).');
  });

  it('names an unknown code so it can be reported', () => {
    expect(describeRpcError(new RpcError(400, 'somethingNew', undefined, ['x'])))
      .toBe('The request was refused (code: somethingNew).');
  });

  it('falls back to the status number when there is no reason', () => {
    expect(describeRpcError(new RpcError(409, undefined)))
      .toBe('Someone else changed this. Refresh and try again.');
    expect(describeRpcError(new RpcError(500, undefined))).toBe('The server could not complete the request.');
    expect(describeRpcError(new RpcError(418, undefined))).toBe('The request failed (status 418).');
    expect(describeRpcError({ status: 401, message: 'missing access token' }))
      .toBe('Your sign-in is no longer valid. Please sign in again.');
  });

  it('words failures on this side without detail', () => {
    vi.spyOn(console, 'error').mockReturnValue(undefined);
    expect(describeRpcError(new RpcError(undefined, 'Timeout'))).toBe(TIMEOUT_MESSAGE);
    expect(describeRpcError(new RpcError(undefined, 'Failed to parse status JSON'))).toBe(UNREADABLE_REPLY_MESSAGE);
    expect(describeRpcError(new TypeError('x is undefined at /secret/path'))).toBe(GENERIC_MESSAGE);
    expect(console.error).toHaveBeenCalled();
  });

  it('escapes the alert text, inserts included', () => {
    expect(alertText(new RpcError(409, 'fileExists', undefined, ['<b>a</b>.png'])))
      .toBe('A file called &#39;&lt;b&gt;a&lt;/b&gt;.png&#39; already exists.');
    expect(escapeHtml(`<b>"x" & 'y'</b>`)).toBe('&lt;b&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/b&gt;');
  });
});
