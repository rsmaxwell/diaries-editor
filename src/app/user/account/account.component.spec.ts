import type { MockedObject } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { Router } from '@angular/router';
import { of, throwError } from 'rxjs';

import { AlertService } from '../../alerts/alert.service';
import { ClientBuildInfoService } from '../../build-info/client-build-info.service';
import { RpcError, RpcService } from '../../mqtt/rpc.service';
import { AccessTokenService } from '../token/accessTokenService';
import { RefreshTokenService } from '../token/refreshTokenService';
import { TokenRequestor } from '../tokenRequestor';
import { AccountComponent } from './account.component';

/** 0086-FEAT: change your own password. Canary values only; no real credentials. */
describe('AccountComponent', () => {
  let fixture: ComponentFixture<AccountComponent>;
  let component: AccountComponent;
  let rpc: MockedObject<RpcService>;
  let alerts: MockedObject<AlertService>;
  let access: MockedObject<AccessTokenService>;
  let refresh: MockedObject<RefreshTokenService>;
  let requestor: MockedObject<TokenRequestor>;

  const CURRENT = 'Canary-Current-1!';
  const NEXT = 'Canary-NewPass-2!';

  beforeEach(async () => {
    rpc = {
      changePassword$: vi.fn().mockName('RpcService.changePassword$'), getResponderVersion$: vi.fn().mockName('RpcService.getResponderVersion$')
    } as unknown as MockedObject<RpcService>;
    rpc.getResponderVersion$.mockReturnValue(of({ name: 'r', version: 'v', buildID: 'b', builddate: '', gitCommit: '', gitBranch: '', gitURL: '' }));
    alerts = {
      clear: vi.fn().mockName('AlertService.clear'), info: vi.fn().mockName('AlertService.info'), error: vi.fn().mockName('AlertService.error'), getAlerts: vi.fn().mockName('AlertService.getAlerts')
    } as unknown as MockedObject<AlertService>;
    alerts.getAlerts.mockReturnValue(of([]));
    access = {
      setToken: vi.fn().mockName('AccessTokenService.setToken'), username: 'alice', isAdmin: false } as unknown as MockedObject<AccessTokenService>;
    refresh = {
      setToken: vi.fn().mockName('RefreshTokenService.setToken')
    } as unknown as MockedObject<RefreshTokenService>;
    requestor = {
      start: vi.fn().mockName('TokenRequestor.start')
    } as unknown as MockedObject<TokenRequestor>;

    await TestBed.configureTestingModule({
      imports: [AccountComponent],
      providers: [
        provideNoopAnimations(),
        { provide: Router, useValue: {
            navigate: vi.fn().mockName('Router.navigate'), navigateByUrl: vi.fn() .mockName('Router.navigateByUrl')
          } },
        { provide: RpcService, useValue: rpc },
        { provide: AlertService, useValue: alerts },
        { provide: AccessTokenService, useValue: access },
        { provide: RefreshTokenService, useValue: refresh },
        { provide: TokenRequestor, useValue: requestor },
        { provide: ClientBuildInfoService, useValue: { getBuildInfo: () => of({ version: 'client-test' }) } }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(AccountComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  function fill(current: string, next: string, confirm = next): void {
    component.currentPassword.setValue(current);
    component.newPassword.setValue(next);
    component.confirmPassword.setValue(confirm);
  }

  it('applies the shared password rule and the confirmation check before sending', () => {
    fill(CURRENT, 'Aa1!short');
    expect(component.form.invalid).toBe(true);
    fill(CURRENT, NEXT, NEXT + 'x');
    expect(component.form.hasError('mismatch')).toBe(true);
    fill(CURRENT, 'A' + 'a1!'.repeat(22));
    expect(component.newPassword.hasError('maxlength')).toBe(true);
    component.onSubmit();
    expect(rpc.changePassword$).not.toHaveBeenCalled();
  });

  it('keeps this session signed in with the new tokens', () => {
    rpc.changePassword$.mockReturnValue(of({ accessToken: 'new-access', refreshToken: 'new-refresh', refreshPeriod: 36000 }));
    fill(CURRENT, NEXT);
    component.onSubmit();

    expect(rpc.changePassword$).toHaveBeenCalledTimes(1);

    expect(rpc.changePassword$).toHaveBeenCalledWith(CURRENT, NEXT);
    expect(access.setToken).toHaveBeenCalledWith('new-access');
    expect(refresh.setToken).toHaveBeenCalledWith('new-refresh');
    expect(requestor.start).toHaveBeenCalledWith(36000);
    expect(alerts.info).toHaveBeenCalled();
    expect(component.currentPassword.value).toBeFalsy();
  });

  it('marks the current password when the Responder says it is wrong', () => {
    rpc.changePassword$.mockReturnValue(throwError(() => new RpcError(400, 'currentPasswordWrong')));
    fill(CURRENT, NEXT);
    component.onSubmit();

    expect(alerts.error).toHaveBeenCalledWith(expect.stringMatching('Your current password is not correct.'));
    expect(component.currentPassword.hasError('server')).toBe(true);
    expect(access.setToken).not.toHaveBeenCalled();
  });

  it('marks the new password for a field refusal about it', () => {
    rpc.changePassword$.mockReturnValue(throwError(() => new RpcError(400, 'fieldTooManyBytes', undefined, ['newPassword', 72])));
    fill(CURRENT, NEXT);
    component.onSubmit();

    expect(component.newPassword.errors?.['server']).toBe('New password is too long (at most 72 bytes)');
  });

  it('never shows a password in an alert', () => {
    rpc.changePassword$.mockReturnValue(throwError(() => new RpcError(400, 'currentPasswordWrong')));
    fill(CURRENT, NEXT);
    component.onSubmit();
    const shown = [...vi.mocked(alerts.error).mock.calls, ...vi.mocked(alerts.info).mock.calls].flat().join(' ');
    expect(shown).not.toContain(CURRENT);
    expect(shown).not.toContain(NEXT);
  });
});
