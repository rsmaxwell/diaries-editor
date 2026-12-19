import { Component, Input, Injector, ViewChild, ElementRef, inject } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { MatButtonModule } from '@angular/material/button';
import { MatMenuModule } from '@angular/material/menu';
import { SignOutActionService } from '../../user/signout/sign-out-action.service';
import { AccessTokenService } from '../../user/token/accessTokenService';
import { Router } from '@angular/router';
import { MatToolbarModule } from '@angular/material/toolbar';


@Component({
  selector: 'app-fullheader',
  standalone: true,
  imports: [MatToolbarModule, MatButtonModule, MatIconModule, MatMenuModule],
  templateUrl: './fullheader.component.html',
  styleUrl: './fullheader.component.scss'
})
export class FullHeaderComponent {

  @Input() title?: string | null;

  private readonly injector = inject(Injector);
  @ViewChild('menuButton', { read: ElementRef }) private menuButton?: ElementRef<HTMLButtonElement>;

  // 0086-FEAT: account and (ADMIN only) user administration. The Responder checks every request.
  private readonly accessTokens = inject(AccessTokenService);

  get isAdmin(): boolean {
    return this.accessTokens.isAdmin;
  }

  onAccount(): void {
    void this.injector.get(Router).navigate(['/account']);
  }

  onUsers(): void {
    void this.injector.get(Router).navigate(['/users']);
  }

  async onSignOut(): Promise<void> {
    const signedOut = await this.injector.get(SignOutActionService).requestSignOut();
    if (!signedOut) this.menuButton?.nativeElement.focus();
  }
}
