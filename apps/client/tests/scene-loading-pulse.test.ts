import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(
  new URL('../src/ui/screens/SceneLoading.module.css', import.meta.url),
  'utf8',
);

describe('the mark of the step under way (#388)', () => {
  it('pulses between at least 45% lit and nearly lit, never down to the unlit grey', () => {
    const frames = /@keyframes warming \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
    const at = (key: string) =>
      Number(new RegExp(`${key} \\{\\s*opacity: ([\\d.]+)`).exec(frames)?.[1] ?? NaN);
    expect(at('from')).toBeGreaterThanOrEqual(0.45);
    expect(at('to')).toBeGreaterThan(at('from'));
    // Without the animation (reduced motion, or before it starts) it rests at a lit level too.
    const rest = /\.step\[data-current='true'\]::after \{[^}]*?opacity: ([\d.]+)/.exec(css)?.[1];
    expect(Number(rest)).toBeGreaterThanOrEqual(0.45);
  });

  it('at its peak stays plainly short of a mark that is done: at most two thirds lit, no glow', () => {
    const frames = /@keyframes warming \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
    const to = Number(/to \{\s*opacity: ([\d.]+)/.exec(frames)?.[1] ?? NaN);
    expect(to).toBeLessThanOrEqual(0.67);
    const running = /\.step\[data-current='true'\]::after \{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(running).toMatch(/box-shadow: none;/);
    // A mark that is done is fully lit and glows.
    const done = /\.step\[data-done='true'\] \{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(done).toMatch(/box-shadow: 0 0 \d+px/);
  });
});
