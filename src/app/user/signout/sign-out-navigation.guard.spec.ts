import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, RouterStateSnapshot } from '@angular/router';
import { EditorSignOutService } from './editor-sign-out.service';
import { preventNavigationDuringSignOut } from './sign-out-navigation.guard';

describe('sign-out navigation guard', () => {
  it('allows normal navigation but rejects it during sign-out', async () => {
    const service = new EditorSignOutService();
    TestBed.configureTestingModule({ providers: [{ provide: EditorSignOutService, useValue: service }] });
    const check = () => TestBed.runInInjectionContext(() => preventNavigationDuringSignOut(
      {}, {} as ActivatedRouteSnapshot, {} as RouterStateSnapshot, {} as RouterStateSnapshot));
    expect(check()).toBe(true);
    let decide!: (choice: 'cancel') => void;
    service.register({ freeze() {}, settle: async () => {}, hasUnsavedEdits: () => true,
      save: async () => {}, releaseLocks: async () => {}, resume() {} });
    const pending = service.signOut(() => new Promise(resolve => { decide = resolve; }), () => {});
    await Promise.resolve();
    expect(check()).toBe(false);
    decide('cancel');
    expect(await pending).toBe('cancelled');
    expect(check()).toBe(true);
  });
});
