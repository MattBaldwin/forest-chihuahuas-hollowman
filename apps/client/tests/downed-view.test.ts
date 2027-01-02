import { describe, expect, it } from 'vitest';
import { DOWNED_MAX_PITCH, downedView } from '../src/camera/downed-view';

describe('the camera while down (#393: it looked up at the sky from below the body)', () => {
  it('drops the fight, crouch and aim framing', () => {
    const input = {
      pitch: 0.4,
      aiming: true,
      crouched: true,
      fighting: true,
      foe: { x: 1, y: 0, z: 1 },
      other: { x: 2, y: 0, z: 2 },
      striking: true,
      sprinting: true,
      past: 1 as 1 | -1 | 0,
    };
    downedView(input);
    expect(input).toEqual({
      pitch: DOWNED_MAX_PITCH,
      aiming: false,
      crouched: false,
      fighting: false,
      foe: null,
      other: null,
      striking: false,
      sprinting: false,
      past: 0,
    });
  });
  it('never looks up, but may look further down', () => {
    const up = { pitch: 0.9, aiming: false };
    downedView(up);
    expect(up.pitch).toBe(DOWNED_MAX_PITCH);
    const down = { pitch: -0.7, aiming: false };
    downedView(down);
    expect(down.pitch).toBe(-0.7);
    expect('fighting' in down).toBe(false);
  });
});
