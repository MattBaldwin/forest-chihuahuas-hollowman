import { LightType, loadGameContent } from '@fch/content';
import { describe, expect, it } from 'vitest';
import { DEFAULT_LOOK } from '../src/engine/look/look-settings';

/*
 * The sim counts a creature as lit inside the content cone (creatures that answer light, #44); the
 * client draws the beam from the look settings, with a wider `upright` twin on a phone held
 * upright, as the owner plays. Every look setting with an `upright` twin is checked both ways.
 */
describe('the flashlight beam (#44)', () => {
  const def = loadGameContent().get(LightType, 'light.flashlight')!;
  const beams = {
    sideways: DEFAULT_LOOK.flashlight.angleDeg,
    upright: DEFAULT_LOOK.flashlight.upright.angleDeg,
  };

  it.each(Object.entries(beams))(
    'counts as lit everything the %s beam draws lit',
    (_, halfAngle) => {
      expect(def.coneDegrees).toBeGreaterThanOrEqual(halfAngle * 2);
    },
  );

  it('is no wider than the widest beam drawn: nothing in the dark counts as lit', () => {
    expect(def.coneDegrees).toBe(Math.max(...Object.values(beams)) * 2);
  });
});
