import { Buffer } from 'buffer';
import { RpcError } from '../mqtt/rpc.service';
import {
  alertText, decodeReason, describeReason, describeRpcError, escapeHtml, formatReason, GENERIC_MESSAGE,
  REASON_MESSAGES, TIMEOUT_MESSAGE, UNREADABLE_REPLY_MESSAGE
} from './rpc-reason';

/** 0088-FEAT: the codes of the approved catalogue (library 14, Diaries 63; 'success' shows nothing). */
const CATALOGUE_CODES = [
  'requestUndecodable', 'requestMissing', 'functionMissing', 'functionUnknown', 'argumentMissing', 'argumentNull',
  'argumentWrongType', 'argumentOutOfRange', 'argumentWrongSize', 'argumentTooLarge', 'argumentInvalid', 'tokenExpired',
  'unexpectedError',
  'badCredentials', 'accountPending', 'accountDisabled', 'accountNotActive', 'accountNotSetUp', 'accountNoRole',
  'signInRequired', 'sessionInvalid', 'permissionDenied',
  'fieldMissing', 'fieldInvalid', 'fieldTooShort', 'fieldTooLong', 'fieldBadFormat', 'fieldBadEmail', 'fieldBadPhone',
  'alreadyRegistered', 'registrationFailed',
  'fragmentNotFound', 'fragmentChanged', 'staleVersion', 'sequenceChanged', 'fragmentLocked', 'fragmentLockedElsewhere',
  'fragmentNotLocked', 'fragmentFieldFixed', 'fragmentDetailsInvalid', 'pageNotFound', 'idInvalid', 'textTooLong',
  'sequenceInvalid', 'yearInvalid', 'dateInvalid', 'annualNoPage', 'datedNeedsPage', 'annualFragmentType',
  'fragmentPublishFailed',
  'imageNotFound', 'imageRequired', 'imageNotAllowed', 'imageLinkInvalid', 'imageLinkConflict', 'imageLinkClearInvalid',
  'marqueeGeometryInvalid', 'marqueeExists', 'marqueeMismatch', 'marqueeChanged', 'marqueeFragmentType',
  'storageUnavailable', 'pathInvalid', 'pathProtected', 'directoryNotEmpty', 'fileExists', 'fileSizeInvalid',
  'fileTypeUnsupported', 'uploadInvalid', 'imageFileMissing', 'imageReferenced', 'imageDeleteFailed',
  'imageDeleteUnconfirmed', 'imageUploadFailed', 'imageUploadUnconfirmed', 'imagePublishFailed'
];

describe('RPC reasons (0088-FEAT)', () => {
  it('has English text for every catalogue code and nothing else', () => {
    expect(CATALOGUE_CODES.length).toBe(76);
    expect(Object.keys(REASON_MESSAGES).sort()).toEqual([...CATALOGUE_CODES].sort());
  });

  it('inserts values in order and words keys', () => {
    expect(describeReason({ code: 'fragmentChanged', values: ['42'] }))
      .toBe('Fragment 42 was changed by someone else. Refresh and try again.');
    expect(describeReason({ code: 'argumentWrongType', values: ['day', 'number', 'string'] }))
      .toBe("'day' must be a number, not text.");
    expect(describeReason({ code: 'fragmentFieldFixed', values: ['diary'] }))
      .toBe("A fragment's diary cannot be changed.");
    expect(describeReason({ code: 'fieldTooShort', values: ['knownas', '3'] }))
      .toBe('Known as must be at least 3 characters');
    expect(describeReason({ code: 'dateInvalid', values: ['1830', '2', '30'] }))
      .toBe('1830-2-30 is not a valid date.');
  });

  it('shows ? for a missing value, ignores extra values, and passes unknown keys through', () => {
    spyOn(console, 'warn');
    expect(formatReason({ text: '{0} and {1}' }, ['a'], 'x')).toBe('a and ?');
    expect(console.warn).toHaveBeenCalled();
    expect(formatReason({ text: '{0}' }, ['a', 'b'])).toBe('a');
    expect(formatReason({ text: '{0}', keys: { 0: 'kind' } }, ['futureKind'])).toBe('futureKind');
  });

  it('reads the reason and values of an RpcError (missing values are empty)', () => {
    expect(decodeReason(new RpcError(409, 'fragmentLocked'))).toEqual({ code: 'fragmentLocked', values: [] });
    expect(decodeReason(new RpcError(400, 'idInvalid', undefined, ['imageId']))).toEqual({ code: 'idInvalid', values: ['imageId'] });
    expect(decodeReason(new RpcError(400, 'x', undefined, [null, '1']))?.values).toEqual(['', '1']);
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

  it('falls back to the status number when there is no reason (older Responder)', () => {
    expect(describeRpcError(new RpcError(409, 'conflict', Buffer.from('"Fragment is locked"'))))
      .toBe('Someone else changed this. Refresh and try again.');
    expect(describeRpcError(new RpcError(500, undefined))).toBe('The server could not complete the request.');
    expect(describeRpcError(new RpcError(418, undefined))).toBe('The request failed (status 418).');
    expect(describeRpcError({ status: 401, message: 'missing access token' }))
      .toBe('Your sign-in is no longer valid. Please sign in again.');
  });

  it('words failures on this side without detail', () => {
    spyOn(console, 'error');
    expect(describeRpcError(new RpcError(undefined, 'Timeout'))).toBe(TIMEOUT_MESSAGE);
    expect(describeRpcError(new RpcError(undefined, 'Failed to parse status JSON'))).toBe(UNREADABLE_REPLY_MESSAGE);
    expect(describeRpcError(new TypeError('x is undefined at /secret/path'))).toBe(GENERIC_MESSAGE);
    expect(console.error).toHaveBeenCalled();
  });

  it('escapes the alert text, values included', () => {
    expect(alertText(new RpcError(409, 'fileExists', undefined, ['<b>a</b>.png'])))
      .toBe('A file called &#39;&lt;b&gt;a&lt;/b&gt;.png&#39; already exists.');
    expect(escapeHtml(`<b>"x" & 'y'</b>`)).toBe('&lt;b&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/b&gt;');
  });
});
