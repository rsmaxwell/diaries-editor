import { Buffer } from 'buffer';
import { of, throwError } from 'rxjs';

import { RpcError } from '../../mqtt/rpc.service';
import { RegisterComponent } from './register.component';

describe('RegisterComponent', () => {
  function createComponent(rpcService: any = {}, alertService: any = {}): RegisterComponent {
    return new RegisterComponent(
      {} as any,
      {} as any,
      {} as any,
      rpcService,
      {} as any,
      { clear: jasmine.createSpy('clear'), ...alertService } as any
    );
  }

  function fillValidForm(component: RegisterComponent): void {
    component.form.setValue({
      firstname: 'Some',
      lastname: 'Body',
      username: 'someone',
      email: 'someone@example.com',
      knownas: 'Som',
      phone: '01256 456789',
      password: 'Abcdefgh1234!'
    });
  }

  it('starts with an invalid registration form', () => {
    expect(createComponent().form.valid).toBeFalse();
  });

  // 0084-DEF F3: the form's rules match the Responder's.
  it('needs at least 3 characters for Known as', () => {
    const component = createComponent();
    component.knownas.setValue('Al');
    expect(component.knownas.hasError('minlength')).toBeTrue();
    component.knownas.setValue('Als');
    expect(component.knownas.valid).toBeTrue();
  });

  it('allows a password of at most 64 characters', () => {
    const component = createComponent();
    component.password.setValue('Aa1!' + 'x'.repeat(60));
    expect(component.password.valid).toBeTrue();
    component.password.setValue('Aa1!' + 'x'.repeat(61));
    expect(component.password.hasError('maxlength')).toBeTrue();
  });

  // 0084-DEF F1/F2: the Responder's reason is worded and shown on the field at fault.
  it('shows the reason and marks the field at fault, keeping the entries', () => {
    const error = jasmine.createSpy('error');
    const refusal = new RpcError(400, 'bad request',
      Buffer.from(JSON.stringify({ code: 'badPhone', values: ['phone'] })));
    const component = createComponent({ register$: () => throwError(() => refusal) }, { error });
    fillValidForm(component);

    component.onSubmit();

    expect(error).toHaveBeenCalledWith('Phone is not a valid phone number');
    expect(component.phone.hasError('server')).toBeTrue();
    expect(component.phone.touched).toBeTrue();
    expect(component.getErrorMessage(component.phone)).toBe('Phone is not a valid phone number');
    expect(component.form.value.username).toBe('someone');

    component.phone.setValue('01256 456780');
    expect(component.phone.hasError('server')).toBeFalse();
  });

  // 0084-DEF: the Responder replies with the new id as a bare number.
  it('reports the new id and goes to sign-in after registering', () => {
    const info = jasmine.createSpy('info');
    const router = { navigateByUrl: jasmine.createSpy('navigateByUrl') };
    const component = new RegisterComponent(
      {} as any, {} as any, {} as any,
      { register$: () => of(42) } as any,
      router as any,
      { clear: jasmine.createSpy('clear'), info } as any
    );
    fillValidForm(component);

    component.onSubmit();

    expect(info).toHaveBeenCalledWith("username: &#39;someone&#39; registered with id: &#39;42&#39;");
    expect(router.navigateByUrl).toHaveBeenCalledWith('signin');
  });

  it('shows a reason without a field in the alert only', () => {
    const error = jasmine.createSpy('error');
    const refusal = new RpcError(400, 'bad request',
      Buffer.from(JSON.stringify({ code: 'alreadyRegistered', values: [] })));
    const component = createComponent({ register$: () => throwError(() => refusal) }, { error });
    fillValidForm(component);

    component.onSubmit();

    expect(error).toHaveBeenCalledWith('That username is already registered');
    expect(component.form.valid).toBeTrue();
  });
});
