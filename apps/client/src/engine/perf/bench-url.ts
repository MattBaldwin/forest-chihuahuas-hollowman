import type { QualityLevel } from '../quality';

export type BenchMode = 'path' | 'views';

/**
 * `?bench=` value → mode, or null when not benchmarking. Here, apart from the benchmark itself, so
 * the single-player transport can read it without loading the benchmark (#261).
 */
export function benchModeFromSearch(search: string): BenchMode | null {
  const v = new URLSearchParams(search).get('bench');
  if (v === '1' || v === 'path' || v === 'true') return 'path';
  if (v === 'views') return 'views';
  return null;
}

/**
 * The benchmark's URL at a preset (#156). Relative to the build's base URL, so it works on a
 * static host under a subpath (the GitHub Pages preview) as well as at `/`.
 */
export function benchUrl(quality: QualityLevel, base: string = import.meta.env.BASE_URL): string {
  const root = base.endsWith('/') ? base : `${base}/`;
  return `${root}?bench=1&quality=${quality.toLowerCase()}`;
}
