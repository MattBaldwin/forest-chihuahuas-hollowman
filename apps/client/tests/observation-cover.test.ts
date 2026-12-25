import { FLAT_GROUND, createSim, initSim, type StaticPrimitive } from '@fch/sim';
import { beforeAll, describe, expect, it } from 'vitest';
import { ThirdPersonCamera } from '../src/camera/third-person-camera';

/**
 * Cover (#48, supervisor review of #45): the player sees from the camera, metres behind them and
 * over a shoulder, and a creature half behind a trunk still shows its sides. The sim must count a
 * creature as observed whenever the real camera could show any of it, or it would move in plain
 * sight. Each case checks its own geometry against the real camera rigs first (the premise), then
 * asks the sim.
 */

type P = { x: number; y: number; z: number };
const EYE: P = { x: 0, y: 1.6, z: 0 }; // the player stands at the origin facing -Z (yaw 0)

/** Whether the segment a→b passes within `radius` of a vertical trunk at (cx, cz). */
function throughTrunk(a: P, b: P, cx: number, cz: number, radius: number): boolean {
  const dx = b.x - a.x;
  const dz = b.z - a.z;
  const len2 = dx * dx + dz * dz;
  const t = Math.max(0, Math.min(1, ((cx - a.x) * dx + (cz - a.z) * dz) / len2));
  return Math.hypot(a.x + dx * t - cx, a.z + dz * t - cz) < radius;
}

/** The real camera's position for an upright or sideways phone, on either shoulder. */
function cameraAt(aspect: number, side: 1 | -1): P {
  const cam = new ThirdPersonCamera();
  cam.setAspect(aspect);
  const input = { focus: { x: 0, y: 0, z: 0 }, yaw: 0, pitch: 0, aiming: false, side };
  for (let i = 0; i < 400; i++) cam.update(input, 0.016);
  const { x, y, z } = cam.camera.position;
  return { x, y, z };
}

const trunk = (x: number, z: number, radius: number): StaticPrimitive => ({
  shape: { type: 'CYLINDER', halfHeight: 3, radius },
  position: { x, y: 3, z },
});

/** A sim with one player at the origin facing -Z and one observable creature. */
function scene(primitives: StaticPrimitive[], creature: P) {
  const sim = createSim({
    seed: 'cover',
    mode: 'SINGLE_PLAYER',
    staticWorld: { ...FLAT_GROUND, primitives },
  });
  sim.addPlayer('p', { displayName: 'P' });
  sim.setPlayerMotion('p', { ...sim.getPlayerMotion('p')!, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 });
  const eid = sim.spawnCombatant({ faction: 'HOLLOW', position: creature, healthMax: 50 });
  sim.observe(eid, { height: 1, radius: 0.4, top: 1 });
  for (let i = 0; i < 3; i++) {
    sim.applyInput('p', {
      seq: i + 1,
      tick: sim.tick + 1,
      moveX: 0,
      moveY: 0,
      yaw: 0,
      pitch: 0,
      buttons: 0,
    });
    sim.tickOnce();
  }
  const motion = sim.getPlayerMotion('p')!;
  expect(Math.hypot(motion.x, motion.z)).toBeLessThan(0.05);
  return { sim, eid };
}

const RIGS = [
  ['sideways phone, right shoulder', 844 / 390, 1],
  ['sideways phone, left shoulder', 844 / 390, -1],
  ['upright phone, right shoulder', 390 / 844, 1],
  ['upright phone, left shoulder', 390 / 844, -1],
] as const;

describe('observed from where the camera is, not only the eyes (#48)', () => {
  beforeAll(async () => {
    await initSim();
  });

  it.each(RIGS)(
    'a trunk by the player hides it from the eyes, not from the camera: %s',
    (_, aspect, side) => {
      const creature = { x: -6, y: 0, z: -8 };
      const centre = { ...creature, y: 1 };
      const t = { x: -0.75, z: -1, r: 0.3 };
      const cam = cameraAt(aspect, side);
      // Premise: every line from the eyes is blocked; the camera's line to its centre is clear.
      expect(cam.z).toBeGreaterThan(2);
      for (const target of [centre, { ...centre, y: 2 }]) {
        expect(throughTrunk(EYE, target, t.x, t.z, t.r)).toBe(true);
      }
      expect(throughTrunk(cam, centre, t.x, t.z, t.r)).toBe(false);
      const { sim, eid } = scene([trunk(t.x, t.z, t.r)], creature);
      expect(sim.observedBy(eid)).toEqual(['p']);
      sim.dispose();
    },
  );

  it.each(RIGS)('a thin trunk hides its centre, but its sides show: %s', (_, aspect, side) => {
    const creature = { x: 0, y: 0, z: -12 };
    const centre = { ...creature, y: 1 };
    const t = { x: 0, z: -11.3, r: 0.12 };
    const cam = cameraAt(aspect, side);
    // Premise: from the eyes and the camera, the centre is behind the trunk; a side is not.
    for (const from of [EYE, cam]) {
      expect(throughTrunk(from, centre, t.x, t.z, t.r)).toBe(true);
      expect(throughTrunk(from, { ...centre, x: 0.4 }, t.x, t.z, t.r)).toBe(false);
    }
    const { sim, eid } = scene([trunk(t.x, t.z, t.r)], creature);
    expect(sim.observedBy(eid)).toEqual(['p']);
    sim.dispose();
  });

  it('is not observed behind a rock that hides all of it from everywhere', () => {
    const rock: StaticPrimitive = {
      shape: { type: 'BOX', halfExtents: { x: 3, y: 3.5, z: 0.5 } },
      position: { x: 0, y: 3.5, z: -10 },
    };
    const { sim, eid } = scene([rock], { x: 0, y: 0, z: -12 });
    expect(sim.observedBy(eid)).toEqual([]);
    // The worst case: every line blocked, from the eyes and 6 camera places to 4 points.
    expect(sim.observationCost().rays).toBe(7 * 4);
    sim.dispose();
  });

  it('costs one ray for a creature in the open', () => {
    const { sim, eid } = scene([], { x: 0, y: 0, z: -12 });
    expect(sim.observedBy(eid)).toEqual(['p']);
    expect(sim.observationCost().rays).toBe(1);
    sim.dispose();
  });
});
