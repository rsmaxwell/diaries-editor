import { Component, DestroyRef, inject, ChangeDetectionStrategy } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { AlertsComponent } from '../../alerts/alerts.component';
import { AlertService } from '../../alerts/alert.service';

/**
 * 0085-FEAT: the fragment page footer is now only an alert bar. It slides up while an alert is
 * showing and hides when the alert closes (AlertService closes alerts after a few seconds).
 * Page navigation moved to the page header; the version moved to the About box.
 */
@Component({
  selector: 'app-pagefooter',
  standalone: true,
  imports: [AlertsComponent],
  templateUrl: './pagefooter.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './pagefooter.component.scss'
})
export class PagefooterComponent {
  visible = false;

  constructor() {
    inject(AlertService).getAlerts()
      .pipe(takeUntilDestroyed(inject(DestroyRef)))
      .subscribe(alerts => this.visible = (alerts?.length ?? 0) > 0);
  }
}
