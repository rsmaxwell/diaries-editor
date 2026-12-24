import { Component, OnDestroy, ChangeDetectionStrategy } from '@angular/core';
import { AbstractControl, FormControl, FormGroup, ReactiveFormsModule, ValidationErrors, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { Subscription } from 'rxjs';
import { AlertService } from '../../alerts/alert.service';
import { FullfooterComponent } from '../../headers/fullfooter/fullfooter.component';
import { TopbarComponent } from '../../headers/topbar/topbar.component';
import { RpcService } from '../../mqtt/rpc.service';
import { PasswordStrength } from '../../utilities/passwordStrength';
import { alertText, decodeReason, describeRpcError } from '../../utilities/rpc-reason';
import { AccessTokenService } from '../token/accessTokenService';
import { RefreshTokenService } from '../token/refreshTokenService';
import { TokenRequestor } from '../tokenRequestor';

/** The new password and its confirmation must match. */
function passwordsMatch(group: AbstractControl): ValidationErrors | null {
  const next = group.get('newPassword')?.value;
  const confirm = group.get('confirmPassword')?.value;
  return next && confirm && next !== confirm ? { mismatch: true } : null;
}

/**
 * 0086-FEAT: change your own password (every signed-in user, ADMIN included). On success this session
 * keeps working with the new tokens; the user's other sessions must sign in again at their next
 * token refresh (M2).
 */
@Component({
  selector: 'app-account',
  standalone: true,
  imports: [ReactiveFormsModule, MatFormFieldModule, MatInputModule, MatIconModule, MatButtonModule,
    TopbarComponent, FullfooterComponent],
  templateUrl: './account.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './account.component.scss'
})
export class AccountComponent implements OnDestroy {

  title = 'Account';
  hide = true;
  busy = false;
  private subscription?: Subscription;

  currentPassword = new FormControl('', [Validators.required]);
  newPassword = new FormControl('', [Validators.required, Validators.maxLength(64), PasswordStrength.createValidator()]);
  confirmPassword = new FormControl('', [Validators.required]);

  form = new FormGroup({
    currentPassword: this.currentPassword,
    newPassword: this.newPassword,
    confirmPassword: this.confirmPassword
  }, { validators: passwordsMatch });

  constructor(
    private rpcService: RpcService,
    private accessTokenService: AccessTokenService,
    private refreshTokenService: RefreshTokenService,
    private tokenRequestor: TokenRequestor,
    private alertService: AlertService
  ) { }

  get username(): string | null {
    return this.accessTokenService.username;
  }

  onSubmit(): void {
    this.alertService.clear();
    if (this.form.invalid || this.busy) {
      return;
    }
    this.busy = true;
    this.subscription?.unsubscribe();
    this.subscription = this.rpcService.changePassword$(this.currentPassword.value ?? '', this.newPassword.value ?? '').subscribe({
      next: reply => {
        this.busy = false;
        this.accessTokenService.setToken(reply.accessToken);
        this.refreshTokenService.setToken(reply.refreshToken);
        this.tokenRequestor.start(reply.refreshPeriod);
        this.form.reset();
        this.alertService.info('Your password has been changed. Your other sessions will need to sign in again.');
      },
      error: err => {
        this.busy = false;
        this.alertService.error(alertText(err, 'Could not change your password'));
        const reason = decodeReason(err);
        if (reason?.code === 'currentPasswordWrong') {
          this.markServerError(this.currentPassword, describeRpcError(err));
        } else if (reason && reason.inserts[0] === 'newPassword') {
          this.markServerError(this.newPassword, describeRpcError(err));
        }
      }
    });
  }

  private markServerError(control: FormControl, message: string): void {
    control.setErrors({ ...(control.errors ?? {}), server: message });
    control.markAsTouched();
  }

  errorFor(control: FormControl): string {
    if (control.hasError('server')) return control.errors!['server'];
    if (control.hasError('required')) return 'You must enter a value';
    if (control.hasError('maxlength')) return `The maximum length for this field is ${control.errors!['maxlength'].requiredLength} characters.`;
    if (control.hasError('passwordStrength')) return PasswordStrength.getErrorMessage(control.errors!['passwordStrength']);
    return '';
  }

  ngOnDestroy(): void {
    this.subscription?.unsubscribe();
  }
}
