import { Buffer } from 'buffer';
import { RpcError } from '../../mqtt/rpc.service';
import { describeRegistrationError, decodeRefusal, escapeHtml, formatTemplate } from './registration-reason';

function refused(status: number, payload: unknown): RpcError {
  return new RpcError(status, status === 500 ? 'internal error' : 'bad request',
    Buffer.from(JSON.stringify(payload)));
}

describe('registration reasons (0084-DEF)', () => {
  it('words a code and inserts the field label and the limit', () => {
    expect(describeRegistrationError(refused(400, { code: 'tooShort', values: ['knownas', '3'] })))
      .toEqual({ message: 'Known as must be at least 3 characters', field: 'knownas' });
  });

  it('names the field at fault for every field code', () => {
    expect(describeRegistrationError(refused(400, { code: 'badPhone', values: ['phone'] })))
      .toEqual({ message: 'Phone is not a valid phone number', field: 'phone' });
    expect(describeRegistrationError(refused(400, { code: 'tooLong', values: ['password', '64'] })))
      .toEqual({ message: 'Password must be at most 64 characters', field: 'password' });
    expect(describeRegistrationError(refused(400, { code: 'missing', values: ['lastname'] })))
      .toEqual({ message: 'Last Name is required', field: 'lastname' });
  });

  it('has no field for codes about the whole registration', () => {
    expect(describeRegistrationError(refused(400, { code: 'alreadyRegistered', values: [] })))
      .toEqual({ message: 'That username is already registered' });
    expect(describeRegistrationError(refused(500, { code: 'registrationFailed', values: [] })))
      .toEqual({ message: 'Registration failed. Please try again later' });
  });

  it('lets a template put the values in any order', () => {
    expect(formatTemplate('{1} characters at least for {0}', ['knownas', '3'])).toBe('3 characters at least for Known as');
  });

  it('shows ? for a missing value and ignores extra values', () => {
    spyOn(console, 'warn');
    expect(formatTemplate('{0} must be at least {1} characters', ['knownas'], 'tooShort'))
      .toBe('Known as must be at least ? characters');
    expect(console.warn).toHaveBeenCalled();
    expect(formatTemplate('{0} is required', ['email', 'extra'])).toBe('Email is required');
  });

  it('reports an unknown code with the code', () => {
    expect(describeRegistrationError(refused(400, { code: 'somethingNew', values: ['x'] })))
      .toEqual({ message: 'Registration was refused (code: somethingNew)' });
  });

  it('shows a plain string reason from an older Responder as it is', () => {
    expect(describeRegistrationError(refused(400, "'phone' bad format")))
      .toEqual({ message: "'phone' bad format" });
  });

  it('falls back to the error text when there is no usable payload', () => {
    expect(describeRegistrationError(new RpcError(400, 'bad request')).message)
      .toBe('Registration failed: Status 400: bad request');
    expect(decodeRefusal(new RpcError(400, 'bad request', Buffer.from('not json')))).toBeNull();
    expect(decodeRefusal(refused(400, { code: 7, values: [] }))).toBeNull();
    expect(describeRegistrationError(new Error('timeout')).message).toBe('Registration failed: timeout');
  });

  it('escapes text for HTML', () => {
    expect(escapeHtml(`<b>"x" & 'y'</b>`)).toBe('&lt;b&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/b&gt;');
  });
});
