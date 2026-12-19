import { Router } from '@angular/router';

/**
 * 0083-DEF: return addresses for sign-in, always relative to the Editor's base path
 * (the form `router.url` uses), never the browser's full path such as `/diaries-editor/diaries`.
 */

/** The application's base path, always ending in `/` (for example `/` or `/diaries-editor/`). */
export function basePath(baseUri: string = document.baseURI): string {
  const path = new URL(baseUri).pathname;
  return path.endsWith('/') ? path : path + '/';
}

/** Converts a browser path (which includes the base path) and query into an app-relative URL. */
export function appRelativeUrl(pathname: string, search: string, base: string): string {
  let path = pathname || '/';
  if (base !== '/') {
    if (path.startsWith(base)) path = '/' + path.substring(base.length);
    else if (path + '/' === base) path = '/';
  }
  if (!path.startsWith('/')) path = '/' + path;
  return path + (search || '');
}

/**
 * Cleans a `returnUrl` query parameter before navigating to it: only an app path starting with a
 * single `/` is accepted (no full or protocol-relative URL); a leading base path is removed (old
 * links and bookmarks); the sign-in page itself, and anything unusable, becomes `/`.
 */
export function safeReturnUrl(raw: unknown, base: string): string {
  if (typeof raw !== 'string' || raw.length === 0) return '/';
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return '/';
  const cut = raw.search(/[?#]/);
  const path = cut < 0 ? raw : raw.substring(0, cut);
  const rest = cut < 0 ? '' : raw.substring(cut);
  const url = appRelativeUrl(path, rest, base);
  const target = url.split(/[?#]/)[0];
  if (target === '/signin' || target.startsWith('/signin/')) return '/';
  return url;
}

/** Navigates to the cleaned return address, falling back to `/` if that navigation fails. */
export function navigateAfterSignin(router: Router, raw: unknown, base: string = basePath()): Promise<boolean> {
  const url = safeReturnUrl(raw, base);
  return router.navigateByUrl(url).catch(() => url === '/' ? false : router.navigateByUrl('/'));
}
