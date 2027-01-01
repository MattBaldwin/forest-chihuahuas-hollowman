import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { keepSafe } from '../src/scenes/look-trial/safe-ground';

/** The mist gives way to the fire on exactly the ground the simulation keeps safe (#494). */
const fire = (safeRadius: number, x = 0, z = 0) => ({ x, z, safeRadius });
const run = (out: Vector3, safe: ReturnType<typeof fire> | null, seconds: number, fps = 30) => {
  let most = 0;
  for (let i = 0; i < seconds * fps; i++) {
    const was = out.z;
    keepSafe(out, safe, 1 / fps);
    most = Math.max(most, Math.abs(out.z - was));
  }
  return most;
};

describe('the ground the mist leaves to the fire', () => {
  it('is the simulation’s at once when the scene starts', () => {
    const out = new Vector3(0, 0, -1);
    keepSafe(out, fire(8.9, 3, -4), 1 / 30);
    expect(out.toArray()).toEqual([3, -4, 8.9]);
  });

  it('follows the fuel within a few centimetres, without a jump', () => {
    for (const fps of [20, 60]) {
      const out = new Vector3(0, 0, -1);
      keepSafe(out, fire(8.9), 1 / fps);
      // It is told in steps: each half metre is spread over many pictures.
      expect(run(out, fire(8.4), 3, fps), `${fps}`).toBeLessThan(0.05);
      expect(out.z).toBeCloseTo(8.4, 1);
    }
  });

  it('is nowhere once the fire is out, and never below nothing', () => {
    const out = new Vector3(0, 0, -1);
    keepSafe(out, fire(5), 1 / 30);
    run(out, null, 5);
    expect(out.z).toBeGreaterThanOrEqual(0);
    expect(out.z).toBeLessThan(0.01);
  });

  it('opens where another fire stands, and never slides there', () => {
    const out = new Vector3(0, 0, -1);
    keepSafe(out, fire(5), 1 / 30);
    keepSafe(out, fire(5, 40, 0), 1 / 30);
    expect(out.x).toBe(40);
    expect(out.z).toBeLessThan(0.5);
    run(out, fire(5, 40, 0), 4);
    expect(out.z).toBeCloseTo(5, 1);
  });
});
