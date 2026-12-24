import { of, throwError } from 'rxjs';
import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { RpcError, RpcService } from '../../mqtt/rpc.service';
import { AccessTokenService } from '../token/accessTokenService';
import { RefreshTokenService } from '../token/refreshTokenService';
import { TokenRequestor } from '../tokenRequestor';
import { ReauthDialogComponent } from './reauth-dialog.component';

describe('ReauthDialogComponent (0070 E3)', () => {
  const data = { userId: 7, username: 'richard', knownAs: 'Richard' };

  function create(reply$: any) {
    const ref = { close: vi.fn().mockName('close') };
    const rpc = { signin$: vi.fn().mockName('signin$').mockReturnValue(reply$) };
    let generation = 0;
    const access = {
      beginAuthentication: () => ++generation,
      get authenticationGeneration() { return generation; },
      setToken: vi.fn().mockName('setToken'),
      setUserInfo: vi.fn().mockName('setUserInfo')
    };
    const refresh = { setToken: vi.fn().mockName('setToken') };
    const tokens = { stop: vi.fn().mockName('stop'), start: vi.fn().mockName('start') };
    const component = new ReauthDialogComponent(data, ref as any, rpc as any, access as any, refresh as any, tokens as any);
    return { component, ref, rpc, access, refresh, tokens };
  }

  const reply = (userId: number) => ({
    accessToken: 'a', refreshToken: 'r', refreshPeriod: 30, userId, username: 'richard',
    knownAs: 'Richard', sessionId: 's', role: 'EDITOR'
  });

  it('signs the same user in again for the fixed username and closes', () => {
    const { component, ref, rpc, access, refresh, tokens } = create(of(reply(7)));
    component.password.setValue('pw');
    component.submit();
    expect(vi.mocked(rpc.signin$).mock.lastCall![0].username).toBe('richard');
    expect(access.setToken).toHaveBeenCalledWith('a');
    expect(access.setUserInfo).toHaveBeenCalledWith(7, 'richard', 'Richard', 's', 'EDITOR');
    expect(refresh.setToken).toHaveBeenCalledWith('r');
    expect(tokens.start).toHaveBeenCalledWith(30);
    expect(ref.close).toHaveBeenCalledWith('signed-in');
    expect(component.password.value).toBe('');
  });

  it('never accepts a different account', () => {
    const { component, ref, access } = create(of(reply(8)));
    component.password.setValue('pw');
    component.submit();
    expect(access.setToken).not.toHaveBeenCalled();
    expect(ref.close).not.toHaveBeenCalled();
    expect(component.error).toContain('different account');
  });

  it('shows a failed sign-in and stays open', () => {
    const { component, ref } = create(throwError(() => new RpcError(401, 'badCredentials')));
    component.password.setValue('wrong');
    component.submit();
    expect(ref.close).not.toHaveBeenCalled();
    expect(component.error).toBeTruthy();
    expect(component.busy).toBe(false);
    expect(component.password.value).toBe('');
  });

  it('submits through Angular, never as a native form that would put the password in the address', () => {
    TestBed.configureTestingModule({
      imports: [ReauthDialogComponent],
      providers: [
        provideNoopAnimations(),
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: { close: vi.fn().mockName('close') } },
        { provide: RpcService, useValue: { signin$: () => of(reply(7)) } },
        { provide: AccessTokenService, useValue: { beginAuthentication: () => 1, authenticationGeneration: 1, setToken: () => {}, setUserInfo: () => {} } },
        { provide: RefreshTokenService, useValue: { setToken: () => {} } },
        { provide: TokenRequestor, useValue: { stop: () => {}, start: () => {} } }
      ]
    });
    const fixture = TestBed.createComponent(ReauthDialogComponent);
    fixture.detectChanges();
    const form: HTMLFormElement = fixture.nativeElement.querySelector('form');
    const input: HTMLInputElement = fixture.nativeElement.querySelector('input[type=password]');
    expect(input.getAttribute('name')).toBeNull();
    const submit = vi.spyOn(fixture.componentInstance, 'submit').mockReturnValue(undefined);
    const event = new Event('submit', { cancelable: true });
    form.dispatchEvent(event);
    expect(submit).toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(true);
  });

  it('offers signing in as someone else', () => {
    const { component, ref } = create(of(reply(7)));
    component.otherUser();
    expect(ref.close).toHaveBeenCalledWith('other-user');
  });
});
