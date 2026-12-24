import { Component, ChangeDetectionStrategy } from '@angular/core';
import { PagefooterComponent } from '../pagefooter/pagefooter.component';

/**
 * Bottom bar of the Editor's list pages. 0085-FEAT: the same self-hiding alert bar as the
 * page-editing screen (PagefooterComponent); no navigation buttons and no versions (in About).
 */
@Component({
  selector: 'app-fullfooter',
  standalone: true,
  imports: [PagefooterComponent],
  templateUrl: './fullfooter.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './fullfooter.component.scss'
})
export class FullfooterComponent {}
