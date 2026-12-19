import { RpcError } from '../mqtt/rpc.service';
import { Insert } from '../mqtt/status';

/**
 * 0088-FEAT, 0090-CHG: turns an RPC failure into a message for the user.
 *
 * Every Responder reply carries a status {code, reason, inserts}: a camelCase reason code from one
 * flat list and zero or more typed inserts (string, number or boolean). This file holds the English
 * text for every code — the library codes from the mqtt-rpc README and the Diaries codes from the
 * approved catalogue (change record 0090-CHG, CODE-CATALOGUE.md), written by hand (owner decision
 * 2026-12-18 23:31).
 *
 * Message standard (0084-DEF F1, 0090-CHG): zero-based positional placeholders {0}, {1}, ...;
 * a string insert at a position marked as a key is turned into words (field labels, kinds of
 * value); numbers are shown as plain digits (no thousands separators) and booleans as true/false;
 * a placeholder without an insert shows "?" (with a console warning); extra inserts are ignored;
 * the result is plain text — escape it before any HTML use (alertText / escapeHtml).
 */

/** Dictionaries for inserts that are keys rather than data. */
export type KeyDictionary = 'kind' | 'field' | 'fragmentField';

export interface ReasonText {
  /** English text with {0}, {1}, ... placeholders. */
  text: string;
  /** Positions whose insert is a key, and the dictionary that words it. */
  keys?: Record<number, KeyDictionary>;
}

/** Registration form field labels (0084-DEF). */
export const FIELD_LABELS: Record<string, string> = {
  username: 'Username',
  password: 'Password',
  firstname: 'First Name',
  lastname: 'Last Name',
  knownas: 'Known as',
  email: 'Email',
  phone: 'Phone',
  // 0086-FEAT: account page
  currentPassword: 'Current password',
  newPassword: 'New password'
};

/** Kinds of value in argumentWrongType (mqtt-rpc KIND_ keys). */
export const KIND_WORDS: Record<string, string> = {
  string: 'text',
  integer: 'a whole number',
  decimal: 'a decimal number',
  number: 'a number',
  boolean: 'true or false',
  object: 'an object',
  array: 'a list',
  byteBuffer: 'binary data',
  byteArray: 'binary data',
  other: 'another kind of value'
};

/** Fragment fields in fragmentFieldFixed. */
export const FRAGMENT_FIELD_WORDS: Record<string, string> = {
  page: 'page',
  diary: 'diary',
  placement: 'placement',
  year: 'year',
  marquee: 'marquee',
  type: 'type'
};

const DICTIONARIES: Record<KeyDictionary, Record<string, string>> = {
  kind: KIND_WORDS,
  field: FIELD_LABELS,
  fragmentField: FRAGMENT_FIELD_WORDS
};

/** English text for every reason code ('success' shows no message). */
export const REASON_MESSAGES: Record<string, ReasonText> = {
  // A Library codes (mqtt-rpc)
  requestUndecodable: { text: 'The request could not be read.' },
  requestMissing: { text: 'The request was empty.' },
  functionMissing: { text: 'The request did not say what to do.' },
  functionUnknown: { text: "The server does not know how to '{0}'." },
  argumentMissing: { text: "The request is missing '{0}'." },
  argumentNull: { text: "The request has no value for '{0}'." },
  argumentWrongType: { text: "'{0}' must be {1}, not {2}.", keys: { 1: 'kind', 2: 'kind' } },
  argumentOutOfRange: { text: "'{0}' is out of range." },
  argumentWrongSize: { text: "'{0}' must be {1} bytes, not {2}." },
  argumentTooLarge: { text: "'{0}' must be at most {1} bytes, not {2}." },
  argumentInvalid: { text: "'{0}' is not valid." },
  tokenExpired: { text: 'Your sign-in has expired. Please sign in again.' },
  // 0091-DEF (N1): mqtt-rpc 0.0.14, code 413
  requestTooLarge: { text: 'The request is too large to send ({1} bytes; at most {0} bytes).' },
  unexpectedError: { text: 'The server could not complete the request (ref {0}).' },

  // B1 Sign-in and account
  badCredentials: { text: 'The username or password is not correct.' },
  accountPending: { text: 'Your account is waiting for approval.' },
  accountDisabled: { text: 'Your account has been disabled.' },
  accountNotActive: { text: 'Your account is not active.' },
  accountNotSetUp: { text: 'Your account has not been set up yet. Please ask an administrator.' },
  accountNoRole: { text: 'Your account has no role yet. Please ask an administrator.' },

  // B2 Session and permission
  signInRequired: { text: 'Please sign in.' },
  sessionInvalid: { text: 'Your sign-in is no longer valid. Please sign in again.' },
  permissionDenied: { text: 'You do not have permission to do that.' },

  // B3 Registration (0084 codes, renamed with a 'field' prefix for the flat namespace)
  fieldMissing: { text: '{0} is required', keys: { 0: 'field' } },
  fieldInvalid: { text: '{0} is not valid', keys: { 0: 'field' } },
  fieldTooShort: { text: '{0} must be at least {1} characters', keys: { 0: 'field' } },
  fieldTooLong: { text: '{0} must be at most {1} characters', keys: { 0: 'field' } },
  fieldBadFormat: { text: '{0} is not in the expected format', keys: { 0: 'field' } },
  fieldBadEmail: { text: '{0} is not a valid email address', keys: { 0: 'field' } },
  fieldBadPhone: { text: '{0} is not a valid phone number', keys: { 0: 'field' } },
  alreadyRegistered: { text: 'That username is already registered' },
  registrationFailed: { text: 'Registration could not be completed. Please try again later.' },

  // B4 Fragments
  fragmentNotFound: { text: 'Fragment {0} no longer exists. Refresh and try again.' },
  fragmentChanged: { text: 'Fragment {0} was changed by someone else. Refresh and try again.' },
  staleVersion: { text: 'This was changed by someone else (your version {0}, now {1}). Refresh and try again.' },
  sequenceChanged: { text: 'The order of fragments for {0} changed while saving (fragment {1}). Refresh and try again.' },
  fragmentLocked: { text: 'Someone else is editing this fragment.' },
  fragmentLockedElsewhere: { text: 'You are editing this fragment in another window.' },
  fragmentNotLocked: { text: 'Lock the fragment before changing it.' },
  fragmentFieldFixed: { text: "A fragment's {0} cannot be changed.", keys: { 0: 'fragmentField' } },
  fragmentDetailsInvalid: { text: 'The fragment details are not valid. Refresh and try again.' },
  pageNotFound: { text: 'Page {0} no longer exists. Refresh and try again.' },
  idInvalid: { text: "'{0}' must be a positive whole number." },
  textTooLong: { text: 'The text must be at most {0} characters.' },
  sequenceInvalid: { text: "The fragment's position is not valid. Refresh and try again." },
  yearInvalid: { text: '{0} is not a valid year.' },
  dateInvalid: { text: '{0} is not a valid date.' },
  annualNoPage: { text: 'A preamble or epilogue fragment belongs to a year, not to a page, date or diary.' },
  datedNeedsPage: { text: 'A dated fragment must belong to a page.' },
  annualFragmentType: { text: 'A preamble or epilogue fragment must be text or an image.' },
  fragmentPublishFailed: { text: 'Fragment {0} was saved but could not be published. Do not add it again; ask an administrator.' },

  // B5 Images on fragments, and image links
  imageNotFound: { text: 'Image {0} could not be found. Refresh and try again.' },
  imageNameNotFound: { text: "Image '{0}' could not be found. Refresh and try again." },
  imageRequired: { text: 'An image fragment needs an image.' },
  imageNotAllowed: { text: 'Only image fragments can have an image or an image link.' },
  imageLinkInvalid: { text: 'The image link is not a valid web address.' },
  imageLinkConflict: { text: 'Set the image link or clear it, not both.' },
  imageLinkClearInvalid: { text: 'The request to clear the image link is not valid.' },

  // B6 Marquees
  marqueeGeometryInvalid: { text: "The marquee's position or size is not valid." },
  marqueeExists: { text: 'Fragment {0} already has a marquee.' },
  marqueeMismatch: { text: 'The marquee and its fragment are not on the same page. Refresh and try again.' },
  marqueeChanged: { text: 'The marquee on fragment {0} was changed by someone else. Refresh and try again.' },
  marqueeFragmentType: { text: 'Only image or marquee fragments can have a marquee.' },

  // B7 Files and the image catalogue
  storageUnavailable: { text: 'File storage is not available. Please try again later.' },
  pathInvalid: { text: "'{0}' is not a valid file or folder name." },
  pathProtected: { text: "'{0}' belongs to the image catalogue and cannot be changed here." },
  directoryNotEmpty: { text: "The folder '{0}' is not empty." },
  fileExists: { text: "A file called '{0}' already exists." },
  fileSizeInvalid: { text: 'The file must be smaller than {0} MB.' },
  fileTypeUnsupported: { text: "Files of type '{0}' cannot be uploaded." },
  uploadInvalid: { text: 'The upload was rejected: the file name, encoding, size, checksum or image content is not valid.' },
  imageFileMissing: { text: "The file for image '{0}' is missing. Refresh and reconcile the catalogue before retrying." },
  imageReferenced: { text: "Image '{0}' is still used by a fragment. Remove those references before deleting it." },
  imageDeleteFailed: { text: "Image '{0}' could not be deleted; nothing was changed." },
  imageDeleteUnconfirmed: { text: "Deleting image '{0}' could not be confirmed. Ask an administrator to check it." },
  imageUploadFailed: { text: "The image '{0}' could not be added; nothing was changed." },
  imageUploadUnconfirmed: { text: "Adding image '{0}' could not be confirmed. Ask an administrator to check it." },
  imagePublishFailed: { text: 'Image {0} was saved but could not be published. Do not upload it again; ask an administrator.' },

  // 0086-FEAT additions (B1, B3, B8)
  credentialsChanged: { text: 'Your password was changed. Please sign in again.' },
  currentPasswordWrong: { text: 'Your current password is not correct.' },
  fieldWeakPassword: { text: '{0} must include upper- and lower-case letters, a digit and a special character', keys: { 0: 'field' } },
  fieldTooManyBytes: { text: '{0} is too long (at most {1} bytes)', keys: { 0: 'field' } },
  userNotFound: { text: 'User {0} no longer exists. Refresh and try again.' },
  cannotChangeOwnAccount: { text: 'You cannot change your own status or role.' },
  cannotChangeAdmin: { text: 'Administrator accounts cannot be changed here.' },
};

/** Text for replies that carry no known reason, by status number. */
const STATUS_MESSAGES: Record<number, string> = {
  400: 'The request was not accepted.',
  401: 'Your sign-in is no longer valid. Please sign in again.',
  403: 'You do not have permission to do that.',
  404: 'That could not be found. Refresh and try again.',
  409: 'Someone else changed this. Refresh and try again.',
  500: 'The server could not complete the request.'
};

export const TIMEOUT_MESSAGE = 'The server did not reply in time. Please try again.';
export const UNREADABLE_REPLY_MESSAGE = "The server's reply could not be read.";
export const GENERIC_MESSAGE = 'Something went wrong. Please try again.';

/** A reason code with its inserts. */
export interface Reason {
  code: string;
  inserts: Insert[];
}

/** One insert as text: numbers as plain digits, booleans as true/false. */
export function insertText(insert: Insert): string {
  return typeof insert === 'number' ? plainNumber(insert) : String(insert);
}

function plainNumber(value: number): string {
  return Number.isInteger(value) ? value.toFixed(0) : String(value);
}

/** Puts inserts into a template ({0}, {1}, ...), wording string inserts at key positions. */
export function formatReason(entry: ReasonText, inserts: readonly Insert[], code = ''): string {
  return entry.text.replace(/\{(\d+)\}/g, (_placeholder, index: string) => {
    const position = Number(index);
    const insert = inserts[position];
    if (insert === undefined || insert === null) {
      console.warn(`Reason '${code}': no insert for {${index}}`);
      return '?';
    }
    const dictionary = entry.keys?.[position];
    if (dictionary && typeof insert === 'string') {
      return DICTIONARIES[dictionary][insert] ?? insert;
    }
    return insertText(insert);
  });
}

/** The reason carried by an RpcError, or null when there is none (K2: missing inserts are empty). */
export function decodeReason(err: unknown): Reason | null {
  if (!(err instanceof RpcError) || typeof err.reason !== 'string' || err.reason === '') {
    return null;
  }
  return { code: err.reason, inserts: [...err.inserts] };
}

/** The message for a reason code and inserts; an unknown code is named so it can be reported. */
export function describeReason(reason: Reason): string {
  const entry = REASON_MESSAGES[reason.code];
  return entry ? formatReason(entry, reason.inserts, reason.code) : `The request was refused (code: ${reason.code}).`;
}

/**
 * Plain-text message for a failed RPC (or any error from an RPC call). With an action, the result
 * reads "Could not add the marquee: <reason>". Detail of unexpected client-side errors goes to the
 * console only.
 */
export function describeRpcError(err: unknown, action?: string): string {
  const message = messageFor(err);
  return action ? `${action}: ${message}` : message;
}

/** describeRpcError, HTML-escaped for the alert component (it binds [innerHTML]). */
export function alertText(err: unknown, action?: string): string {
  return escapeHtml(describeRpcError(err, action));
}

function messageFor(err: unknown): string {
  if (err instanceof RpcError) {
    if (err.status === undefined) {
      if (err.reason === 'Timeout') return TIMEOUT_MESSAGE;
      return UNREADABLE_REPLY_MESSAGE;
    }
    const reason = decodeReason(err);
    if (reason && reason.code !== 'success') return describeReason(reason);
    return STATUS_MESSAGES[err.status] ?? `The request failed (status ${err.status}).`;
  }
  const status = (err as { status?: unknown } | null | undefined)?.status;
  if (typeof status === 'number') {
    return STATUS_MESSAGES[status] ?? `The request failed (status ${status}).`;
  }
  console.error('describeRpcError: unexpected error', err);
  return GENERIC_MESSAGE;
}

/** For messages shown through HTML (the alert component binds [innerHTML]). */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}
