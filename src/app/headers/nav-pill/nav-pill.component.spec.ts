import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NavPillComponent } from './nav-pill.component';

describe('NavPillComponent (0085)', () => {
  let fixture: ComponentFixture<NavPillComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({ imports: [NavPillComponent] }).compileComponents();
    fixture = TestBed.createComponent(NavPillComponent);
  });

  it('draws a button per slot and a gap for an empty slot, and runs the action', () => {
    const home = jasmine.createSpy('home');
    fixture.componentRef.setInput('ariaLabel', 'Diary navigation');
    fixture.componentRef.setInput('buttons', [null, { label: 'Home', icon: 'home', action: home }, null]);
    fixture.detectChanges();

    const nav = fixture.nativeElement.querySelector('nav.editor-nav') as HTMLElement;
    expect(nav.getAttribute('aria-label')).toBe('Diary navigation');
    expect(Array.from(nav.children).map(c => c.getAttribute('aria-label') ?? 'gap')).toEqual(['gap', 'Home', 'gap']);
    (nav.querySelector('[aria-label="Home"]') as HTMLButtonElement).click();
    expect(home).toHaveBeenCalledTimes(1);
  });
});
