import { decodeReason, describeReason, describeRpcError, escapeHtml, FIELD_LABELS } from '../../utilities/rpc-reason';

/**
 * 0084-DEF, 0088-FEAT: why the Responder refused a registration. The reply's status carries a
 * reason code and values, for example {"code":400,"reason":"fieldTooShort","values":["knownas","3"]};
 * the shared helper (utilities/rpc-reason.ts) words it. This file adds the form field at fault (F2).
 */

export { escapeHtml, FIELD_LABELS };

export const REGISTRATION_FIELDS = [
  'username', 'password', 'firstname', 'lastname', 'knownas', 'email', 'phone'
] as const;

export type RegistrationField = typeof REGISTRATION_FIELDS[number];

/** Codes whose first value is the field at fault. */
const FIELD_CODES = new Set([
  'fieldMissing', 'fieldInvalid', 'fieldTooShort', 'fieldTooLong', 'fieldBadFormat', 'fieldBadEmail', 'fieldBadPhone'
]);

export function isRegistrationField(value: unknown): value is RegistrationField {
  return typeof value === 'string' && (REGISTRATION_FIELDS as readonly string[]).includes(value);
}

export interface RegistrationProblem {
  /** Plain text. */
  message: string;
  /** The form field at fault, when the reason names one. */
  field?: RegistrationField;
}

/** Turns a failed register$ call into a message and, where the reason names one, the field at fault. */
export function describeRegistrationError(err: unknown): RegistrationProblem {
  const reason = decodeReason(err);
  if (reason && FIELD_CODES.has(reason.code)) {
    const first = reason.values[0];
    const message = describeReason(reason);
    return isRegistrationField(first) ? { message, field: first } : { message };
  }
  return { message: describeRpcError(err) };
}
