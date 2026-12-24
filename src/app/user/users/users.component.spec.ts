import type { MockedObject } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { Router } from '@angular/router';
import { of, throwError } from 'rxjs';

import { AlertService } from '../../alerts/alert.service';
import { ClientBuildInfoService } from '../../build-info/client-build-info.service';
import { UserSummary } from '../../model/user-admin';
import { RpcError, RpcService } from '../../mqtt/rpc.service';
import { AccessTokenService } from '../token/accessTokenService';
import { UsersComponent } from './users.component';

/** 0086-FEAT: ADMIN user administration. */
describe('UsersComponent', () => {
  let fixture: ComponentFixture<UsersComponent>;
  let component: UsersComponent;
  let rpc: MockedObject<RpcService>;
  let alerts: MockedObject<AlertService>;

  const user = (id: number, username: string, status: string, role: string | null, version = 1): UserSummary =>
    ({ id, version, username, firstName: 'F', lastName: 'L', knownas: username, email: `${username}@example.test`, status, role });

  const USERS = [
    user(5, 'richard', 'ACTIVE', 'ADMIN'),
    user(7, 'alice', 'ACTIVE', 'EDITOR', 3),
    user(9, 'bob', 'PENDING', null, 0),
    user(11, 'carol', 'ACTIVE', 'ADMIN')
  ];

  beforeEach(async () => {
    rpc = {
      listUsers$: vi.fn().mockName('RpcService.listUsers$'), updateUser$: vi.fn().mockName('RpcService.updateUser$'), getResponderVersion$: vi.fn().mockName('RpcService.getResponderVersion$')
    } as unknown as MockedObject<RpcService>;
    rpc.listUsers$.mockReturnValue(of(USERS));
    rpc.getResponderVersion$.mockReturnValue(of({ name: 'r', version: 'v', buildID: 'b', builddate: '', gitCommit: '', gitBranch: '', gitURL: '' }));
    alerts = {
      clear: vi.fn().mockName('AlertService.clear'), info: vi.fn().mockName('AlertService.info'), error: vi.fn().mockName('AlertService.error'), getAlerts: vi.fn().mockName('AlertService.getAlerts')
    } as unknown as MockedObject<AlertService>;
    alerts.getAlerts.mockReturnValue(of([]));

    await TestBed.configureTestingModule({
      imports: [UsersComponent],
      providers: [
        provideNoopAnimations(),
        { provide: Router, useValue: {
            navigate: vi.fn().mockName('Router.navigate'), navigateByUrl: vi.fn() .mockName('Router.navigateByUrl')
          } },
        { provide: RpcService, useValue: rpc },
        { provide: AlertService, useValue: alerts },
        { provide: AccessTokenService, useValue: { userId: 5, isAdmin: true, username: 'richard' } },
        { provide: ClientBuildInfoService, useValue: { getBuildInfo: () => of({ version: 'client-test' }) } }
      ]
    }).compileComponents();

    fixture = TestBed.createComponent(UsersComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  const row = (id: number) => fixture.nativeElement.querySelector(`tr[data-user-id="${id}"]`) as HTMLElement;

  it('lists the users and makes ADMIN rows and your own row read-only', () => {
    expect(fixture.nativeElement.querySelectorAll('tbody tr').length).toBe(4);
    expect(row(5).querySelector('button')).toBeNull();
    expect(row(5).textContent).toContain('Your own account');
    expect(row(11).querySelector('button')).toBeNull();
    expect(row(11).textContent).toContain('Administrator');
    expect(row(9).querySelector('button.activate')).not.toBeNull();
    expect(row(7).querySelector('button.deactivate')).not.toBeNull();
    expect(row(7).querySelector('button.activate')).toBeNull();
  });

  it('never offers ADMIN as a role', () => {
    const options = Array.from(row(9).querySelectorAll('option')).map(o => (o as HTMLOptionElement).value);
    expect(options).toEqual(['READER', 'EDITOR']);
  });

  it('activates a pending user as READER by default, sending the version', () => {
    rpc.updateUser$.mockReturnValue(of(user(9, 'bob', 'ACTIVE', 'READER', 1)));
    (row(9).querySelector('button.activate') as HTMLButtonElement).click();
    fixture.detectChanges();

    expect(rpc.updateUser$).toHaveBeenCalledTimes(1);

    expect(rpc.updateUser$).toHaveBeenCalledWith({ id: 9, version: 0, status: 'ACTIVE', role: 'READER' });
    expect(row(9).querySelector('.status')?.textContent).toContain('ACTIVE');
    expect(alerts.info).toHaveBeenCalled();
  });

  it('changes a role only when a different role is chosen', () => {
    expect(component.canChangeRole(USERS[1])).toBe(false);
    component.chosenRole[7] = 'READER';
    expect(component.canChangeRole(USERS[1])).toBe(true);
    rpc.updateUser$.mockReturnValue(of(user(7, 'alice', 'ACTIVE', 'READER', 4)));
    component.changeRole(USERS[1]);
    expect(rpc.updateUser$).toHaveBeenCalledExactlyOnceWith({ id: 7, version: 3, role: 'READER' });
  });

  it('deactivates without a role', () => {
    rpc.updateUser$.mockReturnValue(of(user(7, 'alice', 'DISABLED', 'EDITOR', 4)));
    component.deactivate(USERS[1]);
    expect(rpc.updateUser$).toHaveBeenCalledExactlyOnceWith({ id: 7, version: 3, status: 'DISABLED' });
  });

  it('reloads the list after a stale-version refusal', () => {
    rpc.updateUser$.mockReturnValue(throwError(() => new RpcError(409, 'staleVersion', undefined, [3, 4])));
    component.deactivate(USERS[1]);
    expect(alerts.error).toHaveBeenCalledWith(expect.stringMatching('changed by someone else'));
    expect(rpc.listUsers$).toHaveBeenCalledTimes(2);
  });

  it('shows the Responder reason for a refused change', () => {
    rpc.updateUser$.mockReturnValue(throwError(() => new RpcError(403, 'cannotChangeAdmin')));
    component.activate(USERS[2]);
    expect(alerts.error).toHaveBeenCalledWith(expect.stringMatching('Administrator accounts cannot be changed here.'));
    expect(rpc.listUsers$).toHaveBeenCalledTimes(1);
  });
});
