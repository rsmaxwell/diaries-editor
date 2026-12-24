import {
  ChangeDetectorRef, Component, ElementRef, HostBinding, Input, OnDestroy, OnInit, inject,
  ChangeDetectionStrategy
} from '@angular/core';
import { MatToolbarModule } from '@angular/material/toolbar';

import { environment } from '../../../environments/environment';
import { AutoHideBar } from '../auto-hide-bar';
import { MenuDiscComponent, MenuDiscItem } from '../menu-disc/menu-disc.component';
import { NavPillButton, NavPillComponent } from '../nav-pill/nav-pill.component';
import { AboutDialogData } from '../pageheader/about-dialog.component';

/**
 * 0085-FEAT: the one top bar of every Editor page (sign-in included): optional title on the left,
 * optional navigation pill (NavPillComponent) and the ⋯ menu (MenuDiscComponent) on the right.
 * On a short screen it hides and a tap shows it for a few seconds (AutoHideBar), as the Reader.
 */
@Component({
  selector: 'app-topbar',
  standalone: true,
  imports: [MatToolbarModule, MenuDiscComponent, NavPillComponent],
  templateUrl: './topbar.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './topbar.component.scss'
})
export class TopbarComponent implements OnInit, OnDestroy {
  /** Title on the left; the application title when not given; '' for none. */
  @Input() title?: string | null;
  @Input() navButtons: (NavPillButton | null)[] | null = null;
  @Input() navLabel = 'Navigation';
  /** False where nobody is signed in (sign-in, register): no menu. */
  @Input() showMenu = true;
  @Input() menuLabel = 'Open menu';
  @Input() menuItems: MenuDiscItem[] = [];
  @Input() about: AboutDialogData = { diaryName: null, pageName: null };
  /** Hide on short screens and show on a tap. */
  @Input() autoHide = true;

  @HostBinding('class.bar-auto') barAuto = false;
  @HostBinding('class.is-bar-visible') barVisible = false;

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly changeDetector = inject(ChangeDetectorRef);
  private bar?: AutoHideBar;

  get shownTitle(): string {
    return this.title === undefined || this.title === null ? environment.title : this.title;
  }

  ngOnInit(): void {
    if (!this.autoHide) return;
    this.bar = new AutoHideBar({
      bar: this.host.nativeElement,
      changed: ({ auto, visible }) => {
        this.barAuto = auto;
        this.barVisible = visible;
        this.changeDetector.markForCheck();
      }
    });
    this.bar.start();
  }

  ngOnDestroy(): void {
    this.bar?.stop();
  }

  onMenuOpened(): void { this.bar?.menuOpened(); }
  onMenuClosed(): void { this.bar?.menuClosed(); }
}
