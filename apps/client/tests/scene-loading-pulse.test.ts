import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(
  new URL('../src/ui/screens/SceneLoading.module.css', import.meta.url),
  'utf8',
);
const current = /\.step\[data-current='true'\]::after \{([^}]*)\}/.exec(css)?.[1] ?? '';
const frames = /@keyframes warming \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
const at = (key: string) =>
  Number(new RegExp(`${key} \\{\\s*opacity: ([\\d.]+)`).exec(frames)?.[1] ?? NaN);

describe('the mark of the step under way (#388)', () => {
  it('breathes, so a long step is not frozen', () => {
    expect(current).toMatch(/animation: warming [\d.]+s ease-in-out infinite alternate/);
    expect(at('to')).toBeGreaterThan(at('from'));
  });

  it('never in ember: the marks light one at a time, whole (#388 round 2: "one to two and a half")', () => {
    // The step under way breathes in the unlit dash's own bone, never the lit marks' ember.
    expect(current).not.toMatch(/ember/);
    expect(current).toMatch(/background: #e6dccb;/);
    expect(current).toMatch(/box-shadow: none;/);
    // Its brightest is well short of white: at most half again over the unlit dash.
    expect(at('to')).toBeLessThanOrEqual(0.5);
    // A mark that is done is ember, and glows.
    const done = /\.step\[data-done='true'\] \{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(done).toMatch(/background: var\(--color-ember\)/);
    expect(done).toMatch(/box-shadow: 0 0 \d+px/);
  });
});
