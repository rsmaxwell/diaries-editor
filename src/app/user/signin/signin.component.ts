import { Component, Input, OnDestroy, ChangeDetectionStrategy } from '@angular/core';

import { FormControl, FormGroup, FormsModule, Validators, ReactiveFormsModule } from '@angular/forms';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatIconModule } from '@angular/material/icon';
import { MatCardModule } from '@angular/material/card';
import { MatButtonModule } from '@angular/material/button';
import { PlainfooterComponent } from "../../headers/plainfooter/plainfooter.component";
import { TopbarComponent } from '../../headers/topbar/topbar.component';
import { ActivatedRoute, Router } from '@angular/router';
import { AlertService } from '../../alerts/alert.service';
import { Signin, SigninReply, SigninRequest } from '../../model/signin';
import { RpcService } from '../../mqtt/rpc.service';
import { AccessTokenService } from '../token/accessTokenService';
import { TokenRequestor } from '../tokenRequestor';
import { RefreshTokenService } from '../token/refreshTokenService';
import { forkJoin, Observable, switchMap, Subscription } from 'rxjs';
import { ConfigService } from '../../config/config.service';
import { MqttService } from '../../mqtt/mqtt.service';
import { ReplyHandler } from '../../utilities/replyHandler';
import { Constants } from '../../utilities/constants';
import { alertText } from '../../utilities/rpc-reason';
import { navigateAfterSignin } from '../../utilities/return-url';

@Component({
  selector: 'app-signin.page',
  standalone: true,
  imports: [
    FormsModule,
    ReactiveFormsModule,
    MatFormFieldModule,
    MatInputModule,
    MatCardModule,
    MatIconModule,
    MatButtonModule,
    PlainfooterComponent,
    TopbarComponent
],
  templateUrl: './signin.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './signin.component.scss'
})
export class SigninComponent implements OnDestroy {

  @Input() title?: string;

  hide = true;
  private signinSubscription?: Subscription;

  usernameFormControl = new FormControl('', [
    Validators.required,
    Validators.minLength(3),
    Validators.maxLength(20),
  ])
  passwordFormControl = new FormControl('', [
    Validators.required
  ]);

  form = new FormGroup({
    username: this.usernameFormControl,
    password: this.passwordFormControl
  });

  constructor(
    private rpcService: RpcService,
    private route: ActivatedRoute,
    private router: Router,
    private accessTokenService: AccessTokenService,
    private refreshTokenService: RefreshTokenService,
    private tokenRequestor: TokenRequestor,
    private alertService: AlertService
  ) { }


  get userId(): number | null { return this.accessTokenService.userId; }
  get username(): string | null { return this.accessTokenService.username; }
  get knownas(): string | null { return this.accessTokenService.knownAs; }

  onSubmit(): void {
    console.log("SigninComponent.onSubmit")

    // reset alerts on submit
    this.alertService.clear();

    // Stop here if form is invalid
    if (this.form.invalid) {
      return;
    }

    let value: Signin = Signin.fromFormGroup(this.form)

    console.log(`SigninComponent - using RpcService`)
    this.signinSubscription?.unsubscribe();
    this.tokenRequestor.stop();
    const generation = this.accessTokenService.beginAuthentication();
    this.signinSubscription = this.rpcService.signin$(value).subscribe({
      next: (reply) => {
        if (generation !== this.accessTokenService.authenticationGeneration) return;
        console.log(`SigninComponent.onSubmit: success: userId: ${reply.userId}, username: ${reply.username}, knownas: ${reply.knownAs}, sessionId: ${reply.sessionId}`)
        this.accessTokenService.setToken(reply.accessToken);
        this.accessTokenService.setUserInfo(reply.userId, reply.username, reply.knownAs, reply.sessionId, reply.role);

        this.refreshTokenService.setToken(reply.refreshToken);
        this.tokenRequestor.start(reply.refreshPeriod);
        this.alertService.info(`${value.username} signed in`);
        // 0083-DEF: only a cleaned, app-relative address; fall back to the start page.
        navigateAfterSignin(this.router, this.route.snapshot.queryParams['returnUrl']);
      },
      error: (err) => {
        if (generation !== this.accessTokenService.authenticationGeneration) return;
        console.log(`SigninComponent.onSubmit: error: ${err}`)
        this.alertService.error(alertText(err));
      }
    });
  }

  ngOnDestroy(): void {
    this.signinSubscription?.unsubscribe();
    console.log("SigninComponent.ngOnDestroy")
  }

  onRegister(): void {
    console.log(`RegisterComponent.onRegister()`);
    this.router.navigateByUrl('register');
  }

  getErrorMessage(formControl: FormControl) {
    if (formControl.hasError('required')) {
      return "This field is required";
    }

    return '';
  }
}
