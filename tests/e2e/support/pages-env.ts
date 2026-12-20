/**
 * Where the Pages preview smoke test (#163) serves the build. `FCH_BASE_PATH` is the sub-path
 * (the workflow passes `/<repository name>/`); the default is any non-root path, which is what
 * the test is about.
 */
function normalizeBase(raw: string): string {
  return `/${raw.replace(/^\/+|\/+$/g, '')}/`;
}

export const PAGES_BASE = normalizeBase(process.env.FCH_BASE_PATH ?? '/fch-preview/');
export const PAGES_PORT = Number(process.env.E2E_PAGES_PORT ?? 5373);
export const PAGES_ORIGIN = `http://localhost:${PAGES_PORT}`;
