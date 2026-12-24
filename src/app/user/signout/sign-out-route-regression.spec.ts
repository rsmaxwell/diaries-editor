import { Component, ChangeDetectionStrategy } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { routes } from '../../app.routes';
import { AccessTokenService } from '../token/accessTokenService';
import { EditorSignOutService } from './editor-sign-out.service';

@Component({ standalone: true, changeDetection: ChangeDetectionStrategy.Eager,
 template: 'Route fixture' })
class RouteFixture {}

describe('0060 protected routes after sign-out', () => {
  it('rejects every protected route after teardown and permits a later sign-in', async () => {
    let token: string | null = 'old-session';
    TestBed.configureTestingModule({ providers: [
      // Keep the actual route definitions and guards, replace only the views.
      // 0083-DEF: the wildcard is a redirect (no component), so keep it as it is.
      provideRouter(routes.map(route => route.component ? { ...route, component: RouteFixture } : route)),
      { provide: AccessTokenService, useValue: { getCurrentToken: () => token } },
      { provide: EditorSignOutService, useValue: new EditorSignOutService() }
    ] });
    const harness = await RouterTestingHarness.create('/diaries');
    const router = TestBed.inject(Router);
    expect(router.url).toBe('/diaries');
    token = null;
    await harness.navigateByUrl('/signin');
    for (const url of ['/diaries', '/diary/1', '/diary/1/2', '/diary/1/2/3']) {
      await harness.navigateByUrl(url);
      expect(router.url).toBe('/signin?returnUrl=' + encodeURIComponent(url));
    }
    token = 'new-session';
    await harness.navigateByUrl('/diary/1/2/3');
    expect(router.url).toBe('/diary/1/2/3');
  });

  // 0083-DEF: an unknown address (such as a base-prefixed return address) goes to the start page.
  it('sends an unknown address to the start page', async () => {
    TestBed.configureTestingModule({ providers: [
      provideRouter(routes.map(route => route.component ? { ...route, component: RouteFixture } : route)),
      { provide: AccessTokenService, useValue: { getCurrentToken: () => 'session' } },
      { provide: EditorSignOutService, useValue: new EditorSignOutService() }
    ] });
    const harness = await RouterTestingHarness.create('/diaries-editor/diaries');
    expect(TestBed.inject(Router).url).toBe('/');
    await harness.navigateByUrl('/no/such/page');
    expect(TestBed.inject(Router).url).toBe('/');
  });
});
