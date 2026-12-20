/**
 * Manifest URLs are relative to the site root (`/assets/...`). The client can be built for a
 * sub-path (`FCH_BASE_PATH`, e.g. the GitHub Pages preview at `/<repo>/`, #163), so every
 * root-relative URL is resolved against the build's base path before it is fetched.
 */
export function resolveAssetUrl(url: string, base: string = import.meta.env.BASE_URL): string {
  if (!url.startsWith('/') || url.startsWith('//')) return url;
  return `${base.replace(/\/+$/, '')}${url}`;
}
