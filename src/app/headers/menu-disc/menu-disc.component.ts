import { Component, ElementRef, EventEmitter, Injector, Input, Output, ViewChild, inject, ChangeDetectionStrategy } from '@angular/core';
import { Dialog } from '@angular/cdk/dialog';
import { Router } from '@angular/router';
import { MatDividerModule } from '@angular/material/divider';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';

import { SignOutActionService } from '../../user/signout/sign-out-action.service';
import { AccessTokenService } from '../../user/token/accessTokenService';
import { AboutDialogComponent, AboutDialogData } from '../pageheader/about-dialog.component';

/** A page's own entry in the menu, listed above the common entries. */
export interface MenuDiscItem {
  label: string;
  /** Material ligature icon name, e.g. 'key'. */
  icon?: string;
  /** Registered SVG icon name, e.g. 'upload'. */
  svgIcon?: string;
  ariaLabel?: string;
  title?: string;
  disabled?: boolean;
  action: () => void;
}

/**
 * 0085-FEAT: the one menu of every Editor top bar — the Reader's ⋯ disc on the right. The page's own
 * entries come first; then Home, Change password, Users (ADMIN), About and Sign out for everyone.
 */
@Component({
  selector: 'app-menu-disc',
  standalone: true,
  imports: [MatMenuModule, MatIconModule, MatDividerModule],
  templateUrl: './menu-disc.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './menu-disc.component.scss'
})
export class MenuDiscComponent {
  @Input() items: MenuDiscItem[] = [];
  /** What the About box shows for the current diary and page. */
  @Input() about: AboutDialogData = { diaryName: null, pageName: null };
  @Input() ariaLabel = 'Open menu';
  @Output() opened = new EventEmitter<void>();
  @Output() closed = new EventEmitter<void>();

  private readonly injector = inject(Injector);
  private readonly accessTokens = inject(AccessTokenService);
  @ViewChild('menuButton', { read: ElementRef }) private menuButton?: ElementRef<HTMLButtonElement>;

  get isAdmin(): boolean {
    return this.accessTokens.isAdmin;
  }

  onHome(): void {
    void this.injector.get(Router).navigate(['/']);
  }

  onAccount(): void {
    void this.injector.get(Router).navigate(['/account']);
  }

  onUsers(): void {
    void this.injector.get(Router).navigate(['/users']);
  }

  onAbout(): void {
    this.injector.get(Dialog).open(AboutDialogComponent, {
      width: 'min(26rem, 92vw)',
      ariaLabel: 'About the Diaries Editor',
      autoFocus: 'first-tabbable',
      restoreFocus: true,
      data: this.about
    });
  }

  async onSignOut(): Promise<void> {
    const signedOut = await this.injector.get(SignOutActionService).requestSignOut();
    if (!signedOut) this.menuButton?.nativeElement.focus();
  }
}
