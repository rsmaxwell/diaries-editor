import { Component, Input, ChangeDetectionStrategy } from '@angular/core';
import { TopbarComponent } from '../headers/topbar/topbar.component';
import { FullfooterComponent } from "../headers/fullfooter/fullfooter.component";
import { AlertsComponent } from "../alerts/alerts.component";
import { AlertbuttonsComponent } from "../alertbuttons/alertbuttons.component";
import { MatSlideToggleModule } from '@angular/material/slide-toggle';

@Component({
  selector: 'app-thing',
  standalone: true,
  imports: [
    TopbarComponent,
    FullfooterComponent,
    AlertsComponent,
    AlertbuttonsComponent,
    MatSlideToggleModule,
  ],
  templateUrl: './thing.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './thing.component.scss'
})
export class ThingComponent {

  @Input() title?: string;
}
