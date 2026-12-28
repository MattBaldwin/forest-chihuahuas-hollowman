import { expect } from 'vitest';

/** Eyes are dark by day and bright at night, and come up between by small steps (a hundredth of the daylight each). */
export function rises(brightness: (daylight: number) => number): void {
  const seen = Array.from({ length: 101 }, (_, i) => brightness(1 - i / 100));
  const steps = seen.slice(1).map((v, i) => v - seen[i]!);
  expect(seen[0]).toBe(0);
  expect(seen[35]).toBe(0);
  expect(seen[100]).toBeGreaterThan(0.9);
  expect(Math.min(...steps)).toBeGreaterThanOrEqual(0);
  expect(Math.max(...steps)).toBeLessThan(0.12);
}
