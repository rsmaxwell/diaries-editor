import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { Router } from '@angular/router';

import { environment } from '../../../environments/environment';
import { AccessTokenService } from '../../user/token/accessTokenService';
import { SignOutActionService } from '../../user/signout/sign-out-action.service';
import { TopbarComponent } from './topbar.component';

describe('TopbarComponent (0085)', () => {
  let fixture: ComponentFixture<TopbarComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TopbarComponent],
      providers: [provideNoopAnimations(),
        { provide: Router, useValue: {
            navigate: vi.fn() .mockName('Router.navigate')
          } },
        { provide: AccessTokenService, useValue: { isAdmin: false } },
        { provide: SignOutActionService, useValue: { requestSignOut: () => Promise.resolve(true) } }]
    }).compileComponents();
    fixture = TestBed.createComponent(TopbarComponent);
  });

  const el = () => fixture.nativeElement as HTMLElement;

  it('shows the application title and the ⋯ menu by default', () => {
    fixture.detectChanges();
    expect(el().querySelector('.shell-title')?.textContent?.trim()).toBe(environment.title);
    expect(el().querySelector('app-menu-disc button.menu-disc')).not.toBeNull();
    expect(el().querySelector('app-nav-pill')).toBeNull();
  });

  it('has no menu where nobody is signed in (sign-in, register)', () => {
    fixture.componentRef.setInput('showMenu', false);
    fixture.detectChanges();
    expect(el().querySelector('app-menu-disc')).toBeNull();
    expect(el().querySelectorAll('button').length).toBe(0);
  });

  it('shows a page title, or none, and the navigation pill before the menu', () => {
    fixture.componentRef.setInput('title', '');
    fixture.componentRef.setInput('navLabel', 'Diary navigation');
    fixture.componentRef.setInput('navButtons', [null, { label: 'Home', icon: 'home', action: () => {} }, null]);
    fixture.detectChanges();
    expect(el().querySelector('.shell-title')).toBeNull();
    const inner = el().querySelector('.shell-inner')!;
    expect(Array.from(inner.children).map(c => c.tagName.toLowerCase())).toEqual(['app-nav-pill', 'app-menu-disc']);
    expect(el().querySelector('nav.editor-nav')?.getAttribute('aria-label')).toBe('Diary navigation');
  });
});
