import { Component, Inject, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { Subscription } from 'rxjs';
import { DialogFrameComponent } from '../../dialogs/dialog-frame.component';
import { Signin } from '../../model/signin';
import { RpcService } from '../../mqtt/rpc.service';
import { AccessTokenService } from '../token/accessTokenService';
import { RefreshTokenService } from '../token/refreshTokenService';
import { TokenRequestor } from '../tokenRequestor';
import { alertText } from '../../utilities/rpc-reason';

export interface ReauthIdentity {
  userId: number;
  username: string;
  knownAs: string | null;
}

export type ReauthResult = 'signed-in' | 'other-user';

export const REAUTH_TITLE_ID = 'diaries-reauth-title';

/** 0070-FEAT E3: sign the same user in again without leaving the editor. */
@Component({
  selector: 'app-reauth-dialog',
  standalone: true,
  // 0061-FEAT: the CDK dialog and the shared dialog frame (was Angular Material's dialog).
  imports: [ReactiveFormsModule, MatFormFieldModule, MatInputModule, DialogFrameComponent],
  template: `
    <!-- [formGroup] makes Angular handle the submit; never a native (GET) form submission. -->
    <form [formGroup]="form" (ngSubmit)="submit()">
      <app-dialog-frame title="Sign in again" [titleId]="titleId">
        <p>Your session has ended. Sign in again as <strong>{{ data.knownAs || data.username }}</strong>
          to carry on. Your unsaved changes are kept.</p>
        <mat-form-field appearance="outline" class="reauth-password">
          <mat-label>Password for {{ data.username }}</mat-label>
          <input matInput formControlName="password" type="password"
            autocomplete="current-password" required />
        </mat-form-field>
        @if (error) { <p class="reauth-error" role="alert">{{ error }}</p> }
        <div dialogActions>
          <button class="diaries-dialog-button" type="button" [disabled]="busy" (click)="otherUser()">Sign in as someone else</button>
          <button class="diaries-dialog-button diaries-dialog-button--primary" type="submit" [disabled]="busy || password.invalid">
            {{ busy ? 'Signing in…' : 'Sign in' }}
          </button>
        </div>
      </app-dialog-frame>
    </form>
  `,
  changeDetection: ChangeDetectionStrategy.Eager,
  styles: [`.reauth-password { width: 100%; } .reauth-error { color: #a82020; font-weight: 600; }`]
})
export class ReauthDialogComponent implements OnDestroy {
  readonly password = new FormControl('', { nonNullable: true, validators: [Validators.required] });
  readonly form = new FormGroup({ password: this.password });
  busy = false;
  error: string | null = null;
  /** The dialog is labelled by its title (ReauthService passes REAUTH_TITLE_ID). */
  readonly titleId = REAUTH_TITLE_ID;
  private subscription?: Subscription;

  constructor(
    @Inject(DIALOG_DATA) readonly data: ReauthIdentity,
    private readonly ref: DialogRef<ReauthResult, ReauthDialogComponent>,
    private readonly rpc: RpcService,
    private readonly accessToken: AccessTokenService,
    private readonly refreshToken: RefreshTokenService,
    private readonly tokens: TokenRequestor
  ) {}

  submit(): void {
    if (this.busy || this.password.invalid) return;
    this.busy = true;
    this.error = null;
    this.tokens.stop();
    const generation = this.accessToken.beginAuthentication();
    // The tab keeps its session id (Signin reuses diaries.sessionId), so locks this
    // editor held before the session ended remain its own after signing in again.
    const request = new Signin(this.data.username, this.password.value);
    this.subscription?.unsubscribe();
    this.subscription = this.rpc.signin$(request).subscribe({
      next: reply => {
        if (generation !== this.accessToken.authenticationGeneration) return;
        if (reply.userId !== this.data.userId) {
          // Never hand one user's editing context to another.
          this.busy = false;
          this.error = 'That is a different account. Use "Sign in as someone else".';
          return;
        }
        this.accessToken.setToken(reply.accessToken);
        this.accessToken.setUserInfo(reply.userId, reply.username, reply.knownAs, reply.sessionId, reply.role);
        this.refreshToken.setToken(reply.refreshToken);
        this.tokens.start(reply.refreshPeriod);
        this.password.reset('');
        this.ref.close('signed-in');
      },
      error: err => {
        if (generation !== this.accessToken.authenticationGeneration) return;
        this.busy = false;
        this.password.reset('');
        this.error = alertText(err, 'Could not sign in');
      }
    });
  }

  otherUser(): void {
    this.ref.close('other-user');
  }

  ngOnDestroy(): void {
    this.subscription?.unsubscribe();
  }
}
