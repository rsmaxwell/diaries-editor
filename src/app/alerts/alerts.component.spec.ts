import { ComponentFixture, TestBed } from '@angular/core/testing';

import { AlertsComponent } from './alerts.component';
import { AlertType } from './alert.model';
import { AlertBuilder } from './alert.builder';
import { AlertService } from './alert.service';

describe('AlertsComponent', () => {
  let component: AlertsComponent;
  let fixture: ComponentFixture<AlertsComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AlertsComponent]
    })
    .compileComponents();

    fixture = TestBed.createComponent(AlertsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  // 0101-CHG: the alert is a status message; it no longer links to the removed alert details page.
  it('renders the latest alert as a status message, not a control', () => {
    const alertService = TestBed.inject(AlertService);
    alertService.publish(new AlertBuilder().type(AlertType.Info).message('Ready').build());
    fixture.detectChanges();

    const message = fixture.nativeElement.querySelector('.alert-message') as HTMLElement;
    expect(message.tagName).toBe('DIV');
    expect(fixture.nativeElement.querySelector('button')).toBeNull();
    expect(message.closest('[role="status"]')).not.toBeNull();
    expect(message.querySelector('.alert-kind')?.textContent?.trim()).toBe('Information');
    expect(message.querySelector('.alert-text')?.textContent).toBe('Ready');
  });
});
