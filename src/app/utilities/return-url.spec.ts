import type { MockedObject } from 'vitest';
import { Router } from '@angular/router';

import { routes } from '../app.routes';
import { appRelativeUrl, basePath, navigateAfterSignin, safeReturnUrl } from './return-url';

/** 0083-DEF: sign-in return addresses are relative to the Editor's base path. */
describe('return-url', () => {

  describe('basePath', () => {
    it('reads the base path from a base URI', () => {
      expect(basePath('https://pluto.rsmaxwell.co.uk/diaries-editor/')).toBe('/diaries-editor/');
      expect(basePath('http://localhost:4200/')).toBe('/');
      expect(basePath('https://host/diaries-editor')).toBe('/diaries-editor/');
    });
  });

  describe('appRelativeUrl (duplicate-tab redirect)', () => {
    it('removes the deployed base path and keeps the query', () => {
      expect(appRelativeUrl('/diaries-editor/diaries', '', '/diaries-editor/')).toBe('/diaries');
      expect(appRelativeUrl('/diaries-editor/diary/1/692/85', '?x=1', '/diaries-editor/')).toBe('/diary/1/692/85?x=1');
      expect(appRelativeUrl('/diaries-editor/', '', '/diaries-editor/')).toBe('/');
      expect(appRelativeUrl('/diaries-editor', '', '/diaries-editor/')).toBe('/');
    });

    it('leaves paths unchanged under the root base', () => {
      expect(appRelativeUrl('/diaries', '', '/')).toBe('/diaries');
      expect(appRelativeUrl('/diary/1/692', '?a=b', '/')).toBe('/diary/1/692?a=b');
    });

    it('does not strip a path that only starts with the same letters', () => {
      expect(appRelativeUrl('/diaries-editorial/x', '', '/diaries-editor/')).toBe('/diaries-editorial/x');
    });
  });

  describe('safeReturnUrl (sign-in page)', () => {
    const base = '/diaries-editor/';

    it('accepts app-relative paths', () => {
      expect(safeReturnUrl('/diaries', base)).toBe('/diaries');
      expect(safeReturnUrl('/diary/1/692/85?x=1', base)).toBe('/diary/1/692/85?x=1');
    });

    it('removes a leading base path (the 0083 address and old bookmarks)', () => {
      expect(safeReturnUrl('/diaries-editor/diaries', base)).toBe('/diaries');
      expect(safeReturnUrl('/diaries-editor/', base)).toBe('/');
    });

    it('refuses full, protocol-relative, relative and backslash addresses', () => {
      for (const bad of ['https://evil.example/x', '//evil.example/x', 'diaries', '/\\evil.example', '/a\\b', ''])
        expect(safeReturnUrl(bad, base), bad).toBe('/');
      expect(safeReturnUrl(undefined, base)).toBe('/');
      expect(safeReturnUrl(['/diaries'], base)).toBe('/');
    });

    it('never returns to the sign-in page', () => {
      expect(safeReturnUrl('/signin', base)).toBe('/');
      expect(safeReturnUrl('/signin?returnUrl=%2Fdiaries', base)).toBe('/');
      expect(safeReturnUrl('/diaries-editor/signin', base)).toBe('/');
    });
  });

  describe('navigateAfterSignin', () => {
    it('navigates to the cleaned address', async () => {
      const router = {
        navigateByUrl: vi.fn().mockName('Router.navigateByUrl')
      } as unknown as MockedObject<Router>;
      router.navigateByUrl.mockResolvedValue(true);
      await navigateAfterSignin(router, '/diaries-editor/diaries', '/diaries-editor/');
      expect(router.navigateByUrl).toHaveBeenCalledExactlyOnceWith('/diaries');
    });

    it('falls back to the start page when navigation fails', async () => {
      const router = {
        navigateByUrl: vi.fn().mockName('Router.navigateByUrl')
      } as unknown as MockedObject<Router>;
      router.navigateByUrl.mockImplementation((url: any) => url === '/' ? Promise.resolve(true) : Promise.reject(new Error('NG04002')));
      await expect(navigateAfterSignin(router, '/nowhere', '/')).resolves.toEqual(true);
      expect(vi.mocked(router.navigateByUrl).mock.calls).toEqual([['/nowhere'], ['/']]);
    });
  });

  describe('routes', () => {
    it('ends with a wildcard that goes to the start page', () => {
      const last = routes[routes.length - 1];
      expect(last.path).toBe('**');
      expect(last.redirectTo).toBe('');
      expect(routes.filter(r => r.path === '**').length).toBe(1);
    });
  });
});
