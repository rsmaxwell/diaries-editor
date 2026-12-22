import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { AlertService } from '../../alerts/alert.service';
import { FullfooterComponent } from './fullfooter.component';

describe('FullfooterComponent', () => {
  let fixture: ComponentFixture<FullfooterComponent>;
  let alerts: AlertService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [FullfooterComponent],
      providers: [{ provide: Router, useValue: jasmine.createSpyObj<Router>('Router', ['navigate']) }]
    }).compileComponents();
    alerts = TestBed.inject(AlertService);
    alerts.clear();
    fixture = TestBed.createComponent(FullfooterComponent);
    fixture.detectChanges();
  });

  const bar = () => fixture.nativeElement.querySelector('.alert-bar') as HTMLElement;

  it('is the common self-hiding alert bar: no buttons, no versions (0085)', () => {
    expect(fixture.nativeElement.querySelector('app-pagefooter')).not.toBeNull();
    expect(fixture.nativeElement.querySelectorAll('button').length).toBe(0);
    expect(fixture.nativeElement.querySelector('app-version-info')).withContext('versions are in About').toBeNull();
    expect(bar().classList).withContext('hidden with no alert').not.toContain('is-visible');
  });

  it('pops up while an alert is showing, then hides (0085)', () => {
    jasmine.clock().install();
    try {
      alerts.warning('Something to note');
      fixture.detectChanges();
      expect(bar().classList).toContain('is-visible');
      jasmine.clock().tick(3001);
      fixture.detectChanges();
      expect(bar().classList).not.toContain('is-visible');
    } finally {
      jasmine.clock().uninstall();
    }
  });
});
