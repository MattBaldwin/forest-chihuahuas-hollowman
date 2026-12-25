import { LightType, loadGameContent } from '@fch/content';
import { describe, expect, it } from 'vitest';
import { DEFAULT_LOOK } from '../src/engine/look/look-settings';

describe('the flashlight beam (#44)', () => {
  it('is drawn as wide as the sim lights: what a player sees lit is lit for creatures too', () => {
    // The sim counts a creature as lit inside the content cone (creatures that answer light,
    // #44); the client draws the beam from the look settings. Change both together.
    const def = loadGameContent().get(LightType, 'light.flashlight')!;
    expect(def.coneDegrees).toBe(DEFAULT_LOOK.flashlight.angleDeg * 2);
  });
});
