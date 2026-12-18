import { RpcError } from '../../mqtt/rpc.service';

/**
 * 0084-DEF: why the Responder refused a registration. The Responder sends a short code and zero
 * or more string values, for example {"code": "tooShort", "values": ["knownas", "3"]}; the Editor
 * words the message.
 *
 * Message standard (owner decision 2026-12-18):
 * - one template per code, with ICU-style zero-based positional placeholders {0}, {1}, ... so a
 *   future translation can reorder the values;
 * - a value that is a registration field key is replaced by that field's label;
 * - a placeholder without a value shows "?" (with a console warning); extra values are ignored;
 * - the result is plain text (escape it before any HTML use, see escapeHtml).
 */
export interface RefusalReason {
  code: string;
  values: string[];
}

export const REGISTRATION_FIELDS = [
  'username', 'password', 'firstname', 'lastname', 'knownas', 'email', 'phone'
] as const;

export type RegistrationField = typeof REGISTRATION_FIELDS[number];

/** Labels as shown on the register form. */
export const FIELD_LABELS: Record<RegistrationField, string> = {
  username: 'Username',
  password: 'Password',
  firstname: 'First Name',
  lastname: 'Last Name',
  knownas: 'Known as',
  email: 'Email',
  phone: 'Phone'
};

/** Templates by code. */
export const REFUSAL_MESSAGES: Record<string, string> = {
  missing: '{0} is required',
  invalid: '{0} is not valid',
  tooShort: '{0} must be at least {1} characters',
  tooLong: '{0} must be at most {1} characters',
  badEmail: '{0} is not a valid email address',
  badPhone: '{0} is not a valid phone number',
  badFormat: '{0} is not in the expected format',
  alreadyRegistered: 'That username is already registered',
  registrationFailed: 'Registration failed. Please try again later'
};

/** Codes whose first value is the field at fault. */
const FIELD_CODES = new Set(['missing', 'invalid', 'tooShort', 'tooLong', 'badEmail', 'badPhone', 'badFormat']);

export function isRegistrationField(value: unknown): value is RegistrationField {
  return typeof value === 'string' && (REGISTRATION_FIELDS as readonly string[]).includes(value);
}

/** Inserts values into an ICU-style positional template ({0}, {1}, ...). */
export function formatTemplate(template: string, values: readonly string[], code = ''): string {
  return template.replace(/\{(\d+)\}/g, (_placeholder, index: string) => {
    const value = values[Number(index)];
    if (value === undefined) {
      console.warn(`Registration reason '${code}': no value for {${index}}`);
      return '?';
    }
    return isRegistrationField(value) ? FIELD_LABELS[value] : value;
  });
}

/** The reason in an RpcError's payload, if it holds one; a plain string payload is returned as text. */
export function decodeRefusal(err: unknown): RefusalReason | string | null {
  const payload = (err as RpcError | undefined)?.payload;
  if (!payload) {
    return null;
  }
  let decoded: unknown;
  try {
    decoded = JSON.parse(payload.toString());
  } catch {
    return null;
  }
  if (typeof decoded === 'string') {
    return decoded;
  }
  const candidate = decoded as Partial<RefusalReason> | null;
  if (candidate && typeof candidate.code === 'string'
      && (candidate.values === undefined
        || (Array.isArray(candidate.values) && candidate.values.every(v => typeof v === 'string')))) {
    return { code: candidate.code, values: candidate.values ?? [] };
  }
  return null;
}

export interface RegistrationProblem {
  /** Plain text. */
  message: string;
  /** The form field at fault, when the reason names one. */
  field?: RegistrationField;
}

/** Turns a failed register$ call into a message and, where the reason names one, the field at fault. */
export function describeRegistrationError(err: unknown): RegistrationProblem {
  const reason = decodeRefusal(err);
  if (typeof reason === 'string') {
    return { message: reason };
  }
  if (reason) {
    const template = REFUSAL_MESSAGES[reason.code];
    if (!template) {
      return { message: `Registration was refused (code: ${reason.code})` };
    }
    const message = formatTemplate(template, reason.values, reason.code);
    const first = reason.values[0];
    return FIELD_CODES.has(reason.code) && isRegistrationField(first) ? { message, field: first } : { message };
  }
  const fallback = (err as Error | undefined)?.message ?? String(err);
  return { message: `Registration failed: ${fallback}` };
}

/** For messages shown through HTML (the alert component binds [innerHTML]). */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
}
