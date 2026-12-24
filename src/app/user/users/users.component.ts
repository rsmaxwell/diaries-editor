import { Component, OnDestroy, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatSelectModule } from '@angular/material/select';
import { MatFormFieldModule } from '@angular/material/form-field';
import { Subscription } from 'rxjs';
import { AlertService } from '../../alerts/alert.service';
import { FullfooterComponent } from '../../headers/fullfooter/fullfooter.component';
import { TopbarComponent } from '../../headers/topbar/topbar.component';
import { UpdateUserRequest, UserSummary } from '../../model/user-admin';
import { RpcService } from '../../mqtt/rpc.service';
import { alertText, decodeReason } from '../../utilities/rpc-reason';
import { AccessTokenService } from '../token/accessTokenService';

export type AssignableRole = 'READER' | 'EDITOR';

/**
 * 0086-FEAT: ADMIN-only list of users. Activate (with a role, READER by default), deactivate, or change
 * the role of other non-ADMIN users. ADMIN rows and your own row are read-only (M4). Each change
 * carries the row's version; a stale or failed change reloads the list.
 */
@Component({
  selector: 'app-users',
  standalone: true,
  imports: [FormsModule, MatButtonModule, MatSelectModule, MatFormFieldModule, TopbarComponent, FullfooterComponent],
  templateUrl: './users.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './users.component.scss'
})
export class UsersComponent implements OnInit, OnDestroy {

  title = 'Users';
  users: UserSummary[] = [];
  loading = false;
  busyId: number | null = null;
  /** The role chosen in each row's selector, by user id. */
  chosenRole: Record<number, AssignableRole> = {};
  readonly roles: AssignableRole[] = ['READER', 'EDITOR'];

  private subscriptions = new Subscription();

  constructor(
    private rpcService: RpcService,
    private accessTokenService: AccessTokenService,
    private alertService: AlertService
  ) { }

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.loading = true;
    this.subscriptions.add(this.rpcService.listUsers$().subscribe({
      next: users => {
        this.loading = false;
        this.users = users;
        this.chosenRole = {};
        for (const user of users) {
          this.chosenRole[user.id] = user.role === 'EDITOR' ? 'EDITOR' : 'READER';
        }
      },
      error: err => {
        this.loading = false;
        this.alertService.error(alertText(err, 'Could not list the users'));
      }
    }));
  }

  /** ADMIN rows and your own row cannot be changed here (M4). */
  isReadOnly(user: UserSummary): boolean {
    return user.role === 'ADMIN' || user.id === this.accessTokenService.userId;
  }

  readOnlyReason(user: UserSummary): string {
    if (user.id === this.accessTokenService.userId) return 'Your own account';
    if (user.role === 'ADMIN') return 'Administrator';
    return '';
  }

  canActivate(user: UserSummary): boolean {
    return !this.isReadOnly(user) && user.status !== 'ACTIVE';
  }

  canDeactivate(user: UserSummary): boolean {
    return !this.isReadOnly(user) && user.status === 'ACTIVE';
  }

  canChangeRole(user: UserSummary): boolean {
    return this.canDeactivate(user) && this.chosenRole[user.id] !== user.role;
  }

  activate(user: UserSummary): void {
    this.send(user, { id: user.id, version: user.version, status: 'ACTIVE', role: this.chosenRole[user.id] ?? 'READER' },
      `${user.username} activated as ${this.chosenRole[user.id] ?? 'READER'}`);
  }

  deactivate(user: UserSummary): void {
    this.send(user, { id: user.id, version: user.version, status: 'DISABLED' }, `${user.username} deactivated`);
  }

  changeRole(user: UserSummary): void {
    const role = this.chosenRole[user.id];
    this.send(user, { id: user.id, version: user.version, role }, `${user.username} is now ${role}`);
  }

  private send(user: UserSummary, request: UpdateUserRequest, done: string): void {
    if (this.busyId !== null) return;
    this.alertService.clear();
    this.busyId = user.id;
    this.subscriptions.add(this.rpcService.updateUser$(request).subscribe({
      next: updated => {
        this.busyId = null;
        this.users = this.users.map(u => u.id === updated.id ? updated : u);
        this.chosenRole[updated.id] = updated.role === 'EDITOR' ? 'EDITOR' : 'READER';
        this.alertService.info(done);
      },
      error: err => {
        this.busyId = null;
        this.alertService.error(alertText(err, `Could not change ${user.username}`));
        const code = decodeReason(err)?.code;
        if (code === 'staleVersion' || code === 'userNotFound') {
          this.load();
        }
      }
    }));
  }

  ngOnDestroy(): void {
    this.subscriptions.unsubscribe();
  }
}
