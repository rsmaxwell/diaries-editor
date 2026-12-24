import type { MockedObject } from 'vitest';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Dialog } from '@angular/cdk/dialog';
import { MatMenuHarness } from '@angular/material/menu/testing';
import { TestbedHarnessEnvironment } from '@angular/cdk/testing/testbed';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { Router } from '@angular/router';

import { SignOutActionService } from '../../user/signout/sign-out-action.service';
import { AccessTokenService } from '../../user/token/accessTokenService';
import { MenuDiscComponent } from './menu-disc.component';

describe('MenuDiscComponent (0085)', () => {
  let fixture: ComponentFixture<MenuDiscComponent>;
  const access = { isAdmin: false };
  let router: MockedObject<Router>;
  let dialog: MockedObject<Dialog>;

  beforeEach(async () => {
    access.isAdmin = false;
    router = {
      navigate: vi.fn().mockName('Router.navigate')
    } as unknown as MockedObject<Router>;
    router.navigate.mockResolvedValue(true);
    dialog = {
      open: vi.fn().mockName('Dialog.open')
    } as unknown as MockedObject<Dialog>;
    await TestBed.configureTestingModule({
      imports: [MenuDiscComponent],
      providers: [provideNoopAnimations(),
        { provide: SignOutActionService, useValue: { requestSignOut: vi.fn().mockName('requestSignOut').mockResolvedValue(true) } },
        { provide: AccessTokenService, useValue: access },
        { provide: Router, useValue: router },
        { provide: Dialog, useValue: dialog }]
    }).compileComponents();
    fixture = TestBed.createComponent(MenuDiscComponent);
  });

  async function openMenu(): Promise<MatMenuHarness> {
    fixture.detectChanges();
    const menu = await TestbedHarnessEnvironment.loader(fixture).getHarness(MatMenuHarness);
    await menu.open();
    return menu;
  }

  async function texts(menu: MatMenuHarness): Promise<string[]> {
    return Promise.all((await menu.getItems()).map(i => i.getText()));
  }

  it('is the Reader-style disc with the common entries', async () => {
    const button = fixture.nativeElement.querySelector('button.menu-disc') as HTMLButtonElement;
    expect(button).not.toBeNull();
    const items = await texts(await openMenu());
    expect(items.join('|')).toContain('Home');
    expect(items.join('|')).toContain('Change password');
    expect(items.join('|')).not.toContain('Users');
    expect(items.join('|')).toContain('About');
    expect(items.join('|')).toContain('Sign out');
  });

  it('lists the page entries first and runs them', async () => {
    const action = vi.fn().mockName('action');
    fixture.componentRef.setInput('items', [{ label: 'Files', icon: 'folder', action }]);
    const menu = await openMenu();
    expect((await texts(menu))[0]).toContain('Files');
    await menu.clickItem({ text: /Files/ });
    expect(action).toHaveBeenCalledTimes(1);
  });

  it('goes home, offers Users to an ADMIN, and opens About with the page details', async () => {
    access.isAdmin = true;
    fixture.componentRef.setInput('about', { diaryName: 'diary-1830', pageName: 'img2839.jpg' });
    let menu = await openMenu();
    await menu.clickItem({ text: /Home/ });
    expect(router.navigate).toHaveBeenCalledWith(['/']);
    menu = await openMenu();
    expect((await texts(menu)).join('|')).toContain('Users');
    await menu.clickItem({ text: /About/ });
    expect(vi.mocked(dialog.open).mock.lastCall![1]?.data).toEqual({ diaryName: 'diary-1830', pageName: 'img2839.jpg' });
  });
});
