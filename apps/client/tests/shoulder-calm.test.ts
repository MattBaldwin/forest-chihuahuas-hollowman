import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { shoulderCalm } from '../src/scenes/look-trial/shoulder-calm';

/**
 * #421: the camera goes over the other shoulder for a trunk (#412) only while calm. In a fight
 * (the fight room's own camera) and while aiming it stays on the player's own side. How the
 * shoulder answers `calm` is the look lane's (look-trial-boom.test); this is what the game asks.
 */
describe('the trunk camera and the fight (#421)', () => {
  it('is calm only out of a fight and not aiming', () => {
    expect(shoulderCalm({ fighting: false, aiming: false })).toBe(true);
    expect(shoulderCalm({ fighting: true, aiming: false })).toBe(false);
    expect(shoulderCalm({ fighting: false, aiming: true })).toBe(false);
    expect(shoulderCalm({ fighting: true, aiming: true })).toBe(false);
  });

  it('the scene asks with the fight room’s answer for this frame and the aim', () => {
    const scene = readFileSync(new URL('../src/scenes/game-scene.ts', import.meta.url), 'utf8');
    const room = scene.indexOf('cameraInput.fighting = fighting(local, dt);');
    const asked = scene.indexOf('calm: shoulderCalm({ fighting: cameraInput.fighting, aiming })');
    expect(room).toBeGreaterThan(0);
    // After the fight room has answered for this frame, in the shoulder call.
    expect(asked).toBeGreaterThan(room);
    expect(scene.slice(asked - 300, asked)).toContain('trial.shoulder(');
  });
});
