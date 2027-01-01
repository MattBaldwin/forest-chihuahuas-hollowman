import type { MovementMode } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { StepDown } from '../src/characters/step-down';

const GRAVITY = 20;
const TICK = 1 / 20;

/** The modes drawn, picture by picture, for someone who leaves the ground at `up` m/s. */
function leaves(fps: number, height: number, up = 0): MovementMode[] {
  const step = new StepDown();
  const out: MovementMode[] = [];
  let [y, vy, tick] = [height, up, -1];
  const ends = (up + Math.sqrt(up * up + 2 * GRAVITY * height)) / GRAVITY + 0.4;
  for (let t = -0.2; t < ends; t += 1 / fps) {
    // The simulation speaks in ticks, and says in the one after that they stand.
    while (t >= (tick + 1) * TICK) {
      tick++;
      vy -= GRAVITY * TICK;
      y += vy * TICK;
    }
    const mode = tick < 0 || y <= 0 ? 'WALK' : 'AIRBORNE';
    out.push(step.drawn({ mode, speed: 2, vy: mode === 'WALK' ? 0 : vy }, 1 / fps).mode);
  }
  return out;
}

describe.each([20, 60])('stepping down from something, at %i pictures a second', (fps) => {
  it.each([0.2, 0.42, 0.53, 0.6])('goes on walking off one %f m high', (height) => {
    expect(new Set(leaves(fps, height))).toEqual(new Set(['WALK']));
  });

  it('is in the air from the first picture of a jump to the last', () => {
    const modes = leaves(fps, 0.01, 6.5);
    const first = modes.indexOf('AIRBORNE');
    const last = modes.lastIndexOf('AIRBORNE');
    expect((last - first + 1) / fps).toBeGreaterThan(0.5);
    expect(modes.slice(first, last + 1)).not.toContain('WALK');
  });

  it('is in the air in a longer drop', () => {
    const modes = leaves(fps, 2);
    expect(modes).toContain('AIRBORNE');
    expect(modes.slice(modes.indexOf('AIRBORNE'), -0.5 * fps)).not.toContain('WALK');
  });
});
