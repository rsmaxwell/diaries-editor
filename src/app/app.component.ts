import { Component, OnInit, ChangeDetectionStrategy } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { InstallHintComponent } from './install-hint/install-hint.component';
import { AccessTokenService } from './user/token/accessTokenService';
import { RefreshTokenService } from './user/token/refreshTokenService';
import { TokenRequestor } from './user/tokenRequestor';
import { take } from 'rxjs';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    RouterOutlet,
    InstallHintComponent
],
  templateUrl: './app.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './app.component.scss'
})
export class AppComponent implements OnInit {
  constructor(
    private accessToken: AccessTokenService,
    private refreshToken: RefreshTokenService,
    private tokenRequestor: TokenRequestor
  ) {}

  ngOnInit() {
    const token = this.accessToken.getCurrentToken();
    const refreshToken = this.refreshToken.getCurrentToken();

    if (refreshToken) {
      this.tokenRequestor.sendRefreshRequest()
        .pipe(take(1))
        .subscribe();
    }
  }
}
