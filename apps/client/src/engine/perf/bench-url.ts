import type { QualityLevel } from '../quality';

/**
 * The benchmark's URL at a preset (#156). Relative to the build's base URL, so it works on a
 * static host under a subpath (the GitHub Pages preview) as well as at `/`.
 */
export function benchUrl(quality: QualityLevel, base: string = import.meta.env.BASE_URL): string {
  const root = base.endsWith('/') ? base : `${base}/`;
  return `${root}?bench=1&quality=${quality.toLowerCase()}`;
}
