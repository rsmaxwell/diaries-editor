import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { AlertService } from '../../alerts/alert.service';
import { PagefooterComponent } from './pagefooter.component';

// 0085-FEAT: the footer is a self-hiding alert bar.
describe('PagefooterComponent', () => {
  let component: PagefooterComponent;
  let fixture: ComponentFixture<PagefooterComponent>;
  let alerts: AlertService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [PagefooterComponent],
      providers: [
        { provide: Router, useValue: {
            navigate: vi.fn() .mockName('Router.navigate')
          } }
      ]
    }).compileComponents();

    alerts = TestBed.inject(AlertService);
    alerts.clear();
    fixture = TestBed.createComponent(PagefooterComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  const bar = () => fixture.nativeElement.querySelector('.alert-bar') as HTMLElement;

  it('is hidden when there is no alert', () => {
    expect(component.visible).toBe(false);
    expect(bar().classList).not.toContain('is-visible');
    expect(bar().getAttribute('aria-hidden')).toBe('true');
  });

  it('shows itself while an alert is showing and hides when it closes', () => {
    vi.useFakeTimers();
    try {
      alerts.warning('Something to note');
      fixture.detectChanges();
      expect(component.visible).toBe(true);
      expect(bar().classList).toContain('is-visible');
      expect(bar().getAttribute('aria-hidden')).toBeNull();

      vi.advanceTimersByTime(3001); // AlertService closes alerts after 3 s
      fixture.detectChanges();
      expect(component.visible).toBe(false);
      expect(bar().classList).not.toContain('is-visible');
    } finally {
      vi.useRealTimers();
    }
  });

  it('no longer holds page navigation or the version (0085: header and About box)', () => {
    expect(fixture.nativeElement.querySelector('[aria-label="Previous page"]')).toBeNull();
    expect(fixture.nativeElement.querySelector('app-version-info')).toBeNull();
  });
});
