import type { QualityLevel } from '../quality';

export type BenchMode = 'path' | 'views' | 'parts' | 'clocks' | 'test5';

/**
 * `?bench=` value → mode, or null when not benchmarking. Here, apart from the benchmark itself, so
 * the single-player transport can read it without loading the benchmark (#261).
 */
export function benchModeFromSearch(search: string): BenchMode | null {
  const v = new URLSearchParams(search).get('bench');
  if (v === '1' || v === 'path' || v === 'true') return 'path';
  if (v === 'views') return 'views';
  // The speed test (#412): the game as it is, each part of the frame switched off in turn.
  if (v === 'parts') return 'parts';
  // The clock test (#412, speed test 3): the phone's fast and slow states.
  if (v === 'clocks') return 'clocks';
  // Speed test 5 (#412): the forest's cures for the slow state, in two halves.
  if (v === 'test5') return 'test5';
  return null;
}

/**
 * The benchmark's URL at a preset (#156). Relative to the build's base URL, so it works on a
 * static host under a subpath (the GitHub Pages preview) as well as at `/`.
 */
/**
 * The speed test's URL (#412): the player's preset, the render scale pinned at `scale` so every
 * case draws the same number of pixels.
 */
export function speedTestUrl(scale = 0.8, base: string = import.meta.env.BASE_URL): string {
  const root = base.endsWith('/') ? base : `${base}/`;
  return `${root}?bench=parts&dynres=${scale}`;
}

/** The speed test's options, for `startWith` (the menu's button: no new address needed). */
export const speedTestSearch = (scale = 0.8): string => `?bench=parts&dynres=${scale}`;

/** The clock test's options (#412, speed test 3), as the speed test's. */
export const clocksTestSearch = (scale = 0.8): string => `?bench=clocks&dynres=${scale}`;

export function benchUrl(quality: QualityLevel, base: string = import.meta.env.BASE_URL): string {
  const root = base.endsWith('/') ? base : `${base}/`;
  return `${root}?bench=1&quality=${quality.toLowerCase()}`;
}
