import { Component, Input, ChangeDetectionStrategy } from '@angular/core';

export type NavPillIcon = 'double-left' | 'left' | 'up' | 'right' | 'double-right' | 'home';

export interface NavPillButton {
  label: string;
  title?: string;
  icon: NavPillIcon;
  action: () => void;
}

/**
 * 0085-FEAT: the Reader's navigation pill, shared by the Editor's top bars. Each slot is a button
 * or null; a null slot leaves a gap so the other buttons keep their places (as in the Reader).
 */
@Component({
  selector: 'app-nav-pill',
  standalone: true,
  templateUrl: './nav-pill.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './nav-pill.component.scss'
})
export class NavPillComponent {
  @Input() buttons: (NavPillButton | null)[] = [];
  @Input() ariaLabel = 'Navigation';

  static readonly PATHS: Record<NavPillIcon, string> = {
    'double-left': 'M11.5 6l-6 6 6 6M18.5 6l-6 6 6 6',
    'left': 'M15 6l-6 6 6 6',
    'up': 'M12 19V5M6 11l6-6 6 6',
    'right': 'M9 6l6 6-6 6',
    'double-right': 'M5.5 6l6 6-6 6M12.5 6l6 6-6 6',
    'home': 'M4 11.5l8-7 8 7M6.5 9.5V19.5h11V9.5'
  };

  path(icon: NavPillIcon): string {
    return NavPillComponent.PATHS[icon];
  }
}
