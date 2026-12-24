import { Component, ChangeDetectionStrategy } from '@angular/core';
import { AlertService } from '../alerts/alert.service';
import { FormsModule } from '@angular/forms';
import { AlertType } from '../alerts/alert.model';
import { AlertBuilder } from '../alerts/alert.builder';

@Component({
  selector: 'app-alertbuttons',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './alertbuttons.component.html',
  changeDetection: ChangeDetectionStrategy.Eager,
  styleUrl: './alertbuttons.component.scss'
})
export class AlertbuttonsComponent {

  options = {
    autoClose: true
  };

  constructor(public alertService: AlertService
  ) { }

  success() {
    this.alertService.publish(new AlertBuilder()
      .type(AlertType.Success)
      .message('Success!!')
      .autoClose(this.options.autoClose)
      .build());
  }

  error() {
    this.alertService.publish(new AlertBuilder()
      .type(AlertType.Error)
      .message('Error....')
      .autoClose(this.options.autoClose)
      .build());
  }

  info() {
    this.alertService.publish(new AlertBuilder()
      .type(AlertType.Info)
      .message('Some info....')
      .autoClose(this.options.autoClose)
      .build());
  }

  warning() {
    this.alertService.publish(new AlertBuilder()
      .type(AlertType.Warning)
      .message('Warning: ...')
      .autoClose(this.options.autoClose)
      .build());
  }

  clear() {
    this.alertService.clear();
  }

}
