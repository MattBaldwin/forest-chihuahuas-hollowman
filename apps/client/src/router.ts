import { JOIN_PATH_PREFIX, normalizeGameCode } from '@fch/protocol';
import { pageSearch } from './page-search';

export type Route =
  { name: 'MENU' } | { name: 'JOIN'; code: string } | { name: 'NOT_FOUND'; path: string };

/** The build's base path without its trailing slash (`''` when served at the root). */
function baseDir(base: string): string {
  return base.replace(/\/+$/, '');
}

/**
 * The app path of a page path: the build's base path (`FCH_BASE_PATH`, e.g. `/<repo>/` on the
 * GitHub Pages preview, #163) removed. Paths outside the base are returned unchanged.
 */
export function appPath(pathname: string, base: string = import.meta.env.BASE_URL): string {
  const dir = baseDir(base);
  if (!dir) return pathname;
  if (pathname === dir) return '/';
  return pathname.startsWith(`${dir}/`) ? pathname.slice(dir.length) : pathname;
}

/** The page path of an app path: the build's base path prepended. */
export function pagePath(path: string, base: string = import.meta.env.BASE_URL): string {
  return `${baseDir(base)}${path}`;
}

/**
 * Client routes: `/` (menu) and `/join/:code` (join flow pre-filled with the normalized code),
 * under the build's base path.
 */
export function parseRoute(pathname: string, base: string = import.meta.env.BASE_URL): Route {
  const path = appPath(pathname, base).replace(/\/+$/, '') || '/';
  if (path === '/') return { name: 'MENU' };
  if (path.startsWith(JOIN_PATH_PREFIX)) {
    const raw = path.slice(JOIN_PATH_PREFIX.length);
    if (!raw.includes('/')) {
      let decoded = raw;
      try {
        decoded = decodeURIComponent(raw);
      } catch {
        // keep raw
      }
      return { name: 'JOIN', code: normalizeGameCode(decoded) };
    }
  }
  return { name: 'NOT_FOUND', path: appPath(pathname, base) };
}

export function routePath(route: Route): string {
  switch (route.name) {
    case 'MENU':
      return '/';
    case 'JOIN':
      return `${JOIN_PATH_PREFIX}${route.code}`;
    case 'NOT_FOUND':
      return route.path;
  }
}

/**
 * The page's query string when it loaded. Navigating between routes drops the query string, so
 * options read when a game starts (the network simulator's `?lag=`) come from here.
 */
export const INITIAL_SEARCH: string = pageSearch();

/** Push a route onto browser history without reloading. */
export function navigate(route: Route, replace = false): void {
  const path = pagePath(routePath(route));
  if (location.pathname === path) return;
  if (replace) history.replaceState(null, '', path);
  else history.pushState(null, '', path);
}
