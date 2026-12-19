import { RpcError } from '../../mqtt/rpc.service';
import { Insert } from '../../mqtt/status';
import { describeRegistrationError, escapeHtml } from './registration-reason';

function refused(status: number, reason: string, inserts: Insert[] = []): RpcError {
  return new RpcError(status, reason, undefined, inserts);
}

describe('registration reasons (0084-DEF, 0088-FEAT, 0090-CHG)', () => {
  it('words a code and inserts the field label and the limit', () => {
    expect(describeRegistrationError(refused(400, 'fieldTooShort', ['knownas', 3])))
      .toEqual({ message: 'Known as must be at least 3 characters', field: 'knownas' });
  });

  it('names the field at fault for every field code', () => {
    expect(describeRegistrationError(refused(400, 'fieldBadPhone', ['phone'])))
      .toEqual({ message: 'Phone is not a valid phone number', field: 'phone' });
    expect(describeRegistrationError(refused(400, 'fieldTooLong', ['password', 64])))
      .toEqual({ message: 'Password must be at most 64 characters', field: 'password' });
    expect(describeRegistrationError(refused(400, 'fieldMissing', ['lastname'])))
      .toEqual({ message: 'Last Name is required', field: 'lastname' });
  });

  it('has no field for codes about the whole registration', () => {
    expect(describeRegistrationError(refused(400, 'alreadyRegistered')))
      .toEqual({ message: 'That username is already registered' });
    expect(describeRegistrationError(refused(500, 'registrationFailed')))
      .toEqual({ message: 'Registration could not be completed. Please try again later.' });
  });

  it('has no field when the insert is not a form field', () => {
    expect(describeRegistrationError(refused(400, 'fieldInvalid', ['nickname'])))
      .toEqual({ message: 'nickname is not valid' });
  });

  it('uses the shared wording for library and unknown codes', () => {
    expect(describeRegistrationError(refused(400, 'argumentNull', ['password'])).message)
      .toBe("The request has no value for 'password'.");
    expect(describeRegistrationError(refused(400, 'somethingNew', ['x'])).message)
      .toBe('The request was refused (code: somethingNew).');
  });

  it('escapes text for HTML', () => {
    expect(escapeHtml(`<b>"x" & 'y'</b>`)).toBe('&lt;b&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/b&gt;');
  });
});
