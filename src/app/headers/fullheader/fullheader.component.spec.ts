import { MatMenuHarness } from '@angular/material/menu/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { SignOutActionService } from '../../user/signout/sign-out-action.service';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { FullHeaderComponent } from './fullheader.component';
import { AccessTokenService } from '../../user/token/accessTokenService';
import { Router } from '@angular/router';

describe('FullHeaderComponent', () => {
  let component: FullHeaderComponent;
  let fixture: ComponentFixture<FullHeaderComponent>;
  const access = { isAdmin: false };
  let router: jasmine.SpyObj<Router>;

  beforeEach(async () => {
    access.isAdmin = false;
    router = jasmine.createSpyObj<Router>('Router', ['navigate']);
    router.navigate.and.resolveTo(true);
    await TestBed.configureTestingModule({
      imports: [FullHeaderComponent],
      providers: [provideNoopAnimations(),
        { provide: SignOutActionService, useValue: { requestSignOut: jasmine.createSpy('requestSignOut').and.resolveTo(false) } },
        { provide: AccessTokenService, useValue: access },
        { provide: Router, useValue: router }]
    })
    .compileComponents();

    fixture = TestBed.createComponent(FullHeaderComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('gives every icon button an accessible name', () => {
    const buttons = Array.from(fixture.nativeElement.querySelectorAll('button')) as HTMLButtonElement[];
    const labels = buttons.map(button => button.getAttribute('aria-label'));

    expect(labels).toEqual(['Open application menu', 'Favourite diary', 'Share diary']);
  });
  it('offers Sign out in the menu and delegates to the shared action', async () => {
    const loader = TestbedHarnessEnvironment.loader(fixture);
    const menu = await loader.getHarness(MatMenuHarness);
    await menu.open();
    await menu.clickItem({ text: /Sign out/ });
    expect(TestBed.inject(SignOutActionService).requestSignOut).toHaveBeenCalledTimes(1);
  });

  // 0086-FEAT
  async function menuItems(): Promise<string[]> {
    const loader = TestbedHarnessEnvironment.loader(fixture);
    const menu = await loader.getHarness(MatMenuHarness);
    await menu.open();
    const items = await menu.getItems();
    return Promise.all(items.map(item => item.getText()));
  }

  it('offers Change password to everyone but Users only to an ADMIN', async () => {
    const items = (await menuItems()).join('|');
    expect(items).toContain('Change password');
    expect(items).not.toContain('Users');
  });

  it('offers Users to an ADMIN and opens the pages', async () => {
    access.isAdmin = true;
    fixture.detectChanges();
    const loader = TestbedHarnessEnvironment.loader(fixture);
    const menu = await loader.getHarness(MatMenuHarness);
    await menu.open();
    await menu.clickItem({ text: /Users/ });
    expect(router.navigate).toHaveBeenCalledWith(['/users']);
    await menu.open();
    await menu.clickItem({ text: /Change password/ });
    expect(router.navigate).toHaveBeenCalledWith(['/account']);
  });
});
