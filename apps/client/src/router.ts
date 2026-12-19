import { JOIN_PATH_PREFIX, normalizeGameCode } from '@fch/protocol';

export type Route =
  { name: 'MENU' } | { name: 'JOIN'; code: string } | { name: 'NOT_FOUND'; path: string };

/** Client routes: `/` (menu) and `/join/:code` (join flow pre-filled with the normalized code). */
export function parseRoute(pathname: string): Route {
  const path = pathname.replace(/\/+$/, '') || '/';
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
  return { name: 'NOT_FOUND', path: pathname };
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

/** Push a route onto browser history without reloading. */
export function navigate(route: Route, replace = false): void {
  const path = routePath(route);
  if (location.pathname === path) return;
  if (replace) history.replaceState(null, '', path);
  else history.pushState(null, '', path);
}
