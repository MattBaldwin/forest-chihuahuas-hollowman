import { INPUT_BUTTON } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND, axisAngle, type StaticWorldData } from '../src/physics/static-world';
import { createSim } from '../src/sim';

/**
 * #294 changed every grounded step (ADR 0064: level first, the full move when that leaves the
 * ground). These pin down what it must not change, through the sim (the motor), with numbers
 * measured on main before the change.
 */
const deg = Math.PI / 180;
/** Yaw that faces (dx, dz). */
const yawFor = (dx: number, dz: number) => Math.atan2(-dx, -dz);

/** A plateau with its top at `h` over x in [-10, 0], and (`angle` > 0) a ramp down to +x. */
function hill(h: number, angle = 0): StaticWorldData {
  const primitives: StaticWorldData['primitives'] = [
    {
      shape: { type: 'BOX', halfExtents: { x: 5, y: h / 2, z: 5 } },
      position: { x: -5, y: h / 2, z: 0 },
    },
  ];
  if (angle > 0) {
    const length = h / Math.sin(angle) + 1;
    const mid = { x: (length / 2) * Math.cos(angle), y: h - (length / 2) * Math.sin(angle) };
    primitives.push({
      shape: { type: 'BOX', halfExtents: { x: length / 2, y: 0.5, z: 5 } },
      position: { x: mid.x - 0.5 * Math.sin(angle), y: mid.y - 0.5 * Math.cos(angle), z: 0 },
      rotation: axisAngle(0, 0, 1, -angle),
    });
  }
  return { ...FLAT_GROUND, primitives };
}

interface Run {
  start: { x: number; y: number; z: number };
  dir: { x: number; z: number };
  buttons: number;
  ticks: number;
  settle?: number;
}

/** Hold the stick in `dir` from a standing start; the feet each tick. */
function walk(world: StaticWorldData, run: Run) {
  const sim = createSim({ seed: 'grounded-move', mode: 'MULTIPLAYER', staticWorld: world });
  sim.addPlayer('p', { displayName: 'p' });
  const yaw = yawFor(run.dir.x, run.dir.z);
  sim.setPlayerMotion('p', { ...sim.getPlayerMotion('p')!, ...run.start, yaw });
  for (let t = 0; t < (run.settle ?? 6); t++) sim.tickOnce();
  const trace: { x: number; y: number; z: number; grounded: boolean }[] = [];
  for (let t = 0; t < run.ticks; t++) {
    const cmd = {
      moveX: 0,
      moveY: 1,
      yaw,
      pitch: 0,
      buttons: run.buttons,
      seq: t + 1,
      tick: t + 1,
    };
    sim.applyInput('p', cmd);
    sim.tickOnce();
    const m = sim.getPlayerMotion('p')!;
    trace.push({ x: m.x, y: m.y, z: m.z, grounded: m.grounded });
  }
  return trace;
}

const GAITS = [
  ['walk', 0],
  ['sprint', INPUT_BUTTON.SPRINT],
  ['crouch', INPUT_BUTTON.CROUCH],
] as const;

describe('a grounded move (#294) keeps', () => {
  // Speed along the slope (m/s) on main, over the crest and down a 3 m hill.
  const DOWNHILL: Record<number, Record<(typeof GAITS)[number][0], number>> = {
    44: { walk: 4.93, sprint: 8.67, crouch: 2.27 },
    30: { walk: 4.15, sprint: 7.36, crouch: 1.96 },
  };

  it('walking, sprinting and crouching downhill over a crest grounded, at the speed it had', () => {
    for (const angle of [44, 30]) {
      for (const [gait, buttons] of GAITS) {
        const trace = walk(hill(3, angle * deg), {
          start: { x: -3, y: 3.05, z: 0 },
          dir: { x: 1, z: 0 },
          buttons,
          ticks: 50,
        });
        // From the crest down: never in the air (no hopping), the steepest walkable slope included.
        expect(trace.filter((p) => p.x > -0.5 && !p.grounded)).toEqual([]);
        let distance = 0;
        let ticks = 0;
        for (let i = 1; i < trace.length; i++) {
          const [a, b] = [trace[i - 1]!, trace[i]!];
          if (b.x <= 0 || b.y <= 0.1) continue;
          distance += Math.hypot(b.x - a.x, b.y - a.y);
          ticks++;
        }
        const speed = (distance / ticks) * 20;
        expect(Math.abs(speed - DOWNHILL[angle]![gait]) / DOWNHILL[angle]![gait]).toBeLessThan(
          0.02,
        );
      }
    }
  });

  /**
   * Off a ledge: how many ticks in the air, and from the edge to landing, over 12 starts each
   * (where the stride meets the edge varies). On main, a sprint off 0.35 m snapped down or fell
   * for 3 ticks depending on that alone, so ranges are compared, not single runs.
   */
  function offLedge(h: number, buttons: number) {
    const air = new Set<number>();
    const toLand = new Set<number>();
    for (let i = 0; i < 12; i++) {
      const trace = walk(hill(h), {
        start: { x: -2 - i * 0.037, y: h + 0.05, z: 0.13 * i },
        dir: { x: 1, z: 0 },
        buttons,
        ticks: 40,
        settle: 6 + (i % 3),
      });
      const edge = trace.findIndex((p) => p.x > -0.35);
      const land = trace.findIndex((p) => p.y < 0.05 && p.grounded);
      air.add(trace.filter((p) => !p.grounded).length);
      toLand.add(land - edge);
    }
    const range = (s: Set<number>) => [Math.min(...s), Math.max(...s)];
    return { air: range(air), toLand: range(toLand) };
  }

  it('stepping off 0.25, 0.35 and 0.6 m ledges as it did', () => {
    // [air ticks min, max], [edge to landing min, max] on main.
    expect(offLedge(0.25, 0)).toEqual({ air: [0, 0], toLand: [3, 4] });
    expect(offLedge(0.35, 0)).toEqual({ air: [0, 0], toLand: [4, 4] });
    const sprint25 = offLedge(0.25, INPUT_BUTTON.SPRINT);
    expect(sprint25.air[1]).toBeLessThanOrEqual(2);
    expect(sprint25.toLand[1]).toBeLessThanOrEqual(5);
    // Snaps down or falls for 3 ticks, landing 2 to 5 ticks after the edge.
    const sprint35 = offLedge(0.35, INPUT_BUTTON.SPRINT);
    expect(sprint35.air[1]).toBeLessThanOrEqual(3);
    expect(sprint35.toLand[0]).toBeGreaterThanOrEqual(2);
    expect(sprint35.toLand[1]).toBeLessThanOrEqual(5);
    // 0.6 m: past the snap. A fall of 3 ticks (or a snap over the corner), landing 4 to 8 ticks
    // after the edge walking, 5 to 6 sprinting, as on main.
    const walk60 = offLedge(0.6, 0);
    expect(walk60.air[1]).toBe(3);
    expect(walk60.toLand[0]).toBeGreaterThanOrEqual(4);
    expect(walk60.toLand[1]).toBeLessThanOrEqual(8);
    const sprint60 = offLedge(0.6, INPUT_BUTTON.SPRINT);
    expect(sprint60.air[0]).toBeGreaterThanOrEqual(3);
    expect(sprint60.air[1]).toBeLessThanOrEqual(4);
    expect(sprint60.toLand).toEqual([5, 6]);
  });

  it('every slope too steep to climb, and a trunk, as they were', () => {
    for (const [gait, buttons] of GAITS) {
      for (const angle of [46, 50, 60]) {
        const trace = walk(hill(3, angle * deg), {
          start: { x: 6, y: 0.05, z: 0 },
          dir: { x: -1, z: 0 },
          buttons,
          ticks: 60,
        });
        // Main: up to 0.039 m (resting at 0.02 m, a few millimetres of give).
        expect(Math.max(...trace.map((p) => p.y)), `${gait} ${angle}°`).toBeLessThan(0.05);
      }
      // The steepest walkable slope is walked up and over. (On main a crouch stalled halfway
      // up at 1.65 m, and a walk at the crest: the same stall, #294.)
      const up44 = walk(hill(3, 44 * deg), {
        start: { x: 6, y: 0.05, z: 0 },
        dir: { x: -1, z: 0 },
        buttons,
        ticks: 120,
      });
      expect(Math.max(...up44.map((p) => p.y)), gait).toBeGreaterThan(2.9);
      const trunk: StaticWorldData = {
        ...FLAT_GROUND,
        primitives: [
          {
            shape: { type: 'CYLINDER', radius: 0.3, halfHeight: 4 },
            position: { x: 0, y: 4, z: 0 },
          },
        ],
      };
      for (const offset of [0, 0.2]) {
        const trace = walk(trunk, {
          start: { x: -3, y: 0.05, z: offset },
          dir: { x: 1, z: 0 },
          buttons,
          ticks: 60,
        });
        // Around it, never up it (main: up to 0.034 m).
        expect(Math.max(...trace.map((p) => p.y)), `${gait} trunk`).toBeLessThan(0.06);
      }
    }
  });
});
