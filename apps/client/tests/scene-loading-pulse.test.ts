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
});
