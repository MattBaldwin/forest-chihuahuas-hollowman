import { CampPropType, loadGameContent, worldContent } from '@fch/content';
import {
  INPUT_BUTTON,
  INTERACTION_REACH,
  MAX_PLAYERS,
  buttonsOf,
  emptyInput,
  type InputButton,
  type InputCommand,
} from '@fch/protocol';
import { campPropCollider, generateWorld, type CampProp } from '@fch/worldgen';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND } from '../src/physics/static-world';
import { runPredictionHarness, type InputRecording } from './prediction-harness';
import { createSim } from '../src/sim';
import { DEFAULT_STASH } from '../src/stash/config';

/**
 * The camp's props collide (#280): nobody walks through the fire or the lantern post, nobody
 * spawns inside them, a player can still get within reach of the fire from every side, and a
 * jump at the fire never leaves anyone standing in or on the flames.
 */

const registry = loadGameContent();
// The real props, on flat ground at y = 0 (the camp clearing is flat).
const props: CampProp[] = registry.all(CampPropType).map((d) => ({
  id: d.id,
  x: d.offset[0],
  y: 0,
  z: d.offset[1],
  yaw: d.yaw,
  collider: d.collider,
  visual: d.visual,
}));
const fire = props.find((p) => p.collider.standable === false)!;
/** Every prop but the fire. */
const others = props.filter((p) => p !== fire);
const CAPSULE_RADIUS = 0.35;

function cmd(
  seq: number,
  patch: Partial<Omit<InputCommand, 'buttons'>> & { buttons?: InputButton[] } = {},
): InputCommand {
  const { buttons = [], ...rest } = patch;
  return { ...emptyInput(seq, seq), ...rest, buttons: buttonsOf(...buttons) };
}

/** One player at `start`, facing `yaw`; `drive` sends one command per tick and returns its feet. */
function camp(start: { x: number; z: number }, yaw: number) {
  const sim = createSim({
    seed: 'camp',
    mode: 'SINGLE_PLAYER',
    staticWorld: { ...FLAT_GROUND, primitives: props.map(campPropCollider) },
  });
  sim.addPlayer('p', { displayName: 'P' });
  const m = sim.getPlayerMotion('p')!;
  sim.setPlayerMotion('p', { ...m, x: start.x, y: 0.05, z: start.z, yaw });
  for (let i = 0; i < 10; i++) sim.tickOnce();
  let seq = 0;
  const feet = () => sim.getPlayerMotion('p')!;
  const drive = (ticks: number, patch: Parameters<typeof cmd>[1] = {}, each?: () => void) => {
    for (let i = 0; i < ticks; i++) {
      sim.applyInput('p', cmd(++seq, { yaw, ...patch }));
      sim.tickOnce();
      each?.();
    }
    return feet();
  };
  return { sim, feet, drive };
}

/** The yaw whose forward (−sin yaw, −cos yaw) points from (x, z) at the fire. */
const yawToFire = (x: number, z: number) => Math.atan2(x - fire.x, z - fire.z);
const fromFire = (p: { x: number; z: number }) => Math.hypot(p.x - fire.x, p.z - fire.z);

describe('camp props collide (#280)', () => {
  it(`spawns ${MAX_PLAYERS} players clear of every prop, apart, on the ground, the same every time`, () => {
    const world = generateWorld({
      seed: 'camp-spawn',
      ...worldContent(registry),
      vegetation: false,
    });
    const spawn = () => {
      const sim = createSim({ seed: 'camp-spawn', mode: 'MULTIPLAYER', world });
      for (let i = 0; i < MAX_PLAYERS; i++) sim.addPlayer(`p${i}`, { displayName: `P${i}` });
      return Array.from({ length: MAX_PLAYERS }, (_, i) => ({
        sim,
        m: sim.getPlayerMotion(`p${i}`)!,
      }));
    };
    const a = spawn();
    expect(a.map(({ m }) => [m.x, m.y, m.z])).toEqual(spawn().map(({ m }) => [m.x, m.y, m.z]));
    for (const { sim, m } of a) {
      for (const p of world.campProps) {
        expect(Math.hypot(m.x - p.x, m.z - p.z)).toBeGreaterThanOrEqual(
          p.collider.radius + CAPSULE_RADIUS,
        );
      }
      expect(m.y).toBeCloseTo(sim.physics.terrainHeightAt(m.x, m.z)! + 0.05, 3);
    }
    for (let i = 0; i < a.length; i++) {
      for (let j = i + 1; j < a.length; j++) {
        expect(Math.hypot(a[i]!.m.x - a[j]!.m.x, a[i]!.m.z - a[j]!.m.z)).toBeGreaterThan(
          2 * CAPSULE_RADIUS,
        );
      }
    }
  });

  it('stops a player walking into the fire from every side, within reach of its edge', () => {
    for (let k = 0; k < 16; k++) {
      const angle = (k / 16) * Math.PI * 2;
      const start = { x: fire.x + Math.cos(angle) * 4, z: fire.z + Math.sin(angle) * 4 };
      // Skip a side another prop (the lantern post, the stash) stands on: it blocks the walk first.
      const { drive } = camp(start, yawToFire(start.x, start.z));
      const end = drive(60, { moveY: 1 });
      const d = fromFire(end);
      // A walk that starts inside another prop, or ends against one, isn't about the fire.
      const near = (q: { x: number; z: number }) =>
        others.some(
          (p) => Math.hypot(q.x - p.x, q.z - p.z) < p.collider.radius + CAPSULE_RADIUS + 0.3,
        );
      const blocked = near(start) || near(end);
      if (blocked) continue;
      expect(d).toBeGreaterThanOrEqual(fire.collider.radius + CAPSULE_RADIUS - 0.02);
      // Reach is measured from the target's edge (#280's fire, any later use of it).
      expect(d - fire.collider.radius).toBeLessThan(INTERACTION_REACH);
      expect(end.y).toBeLessThan(0.1);
    }
  });

  it('slides a player who jumps onto the fire off it, whether they stop or keep pushing at it', () => {
    // `stop`: walk, jump from 1.7 m and let go of the stick. `push`: sprint, jump from 2 m and
    // keep steering at the fire's centre. Without the slide-off both stand on the flames for the
    // whole run (59 to 66 of 80 ticks, measured when this test was written).
    const runs = [
      { mode: 'stop', from: 1.7 },
      { mode: 'push', from: 2.0 },
    ] as const;
    for (const { mode, from } of runs) {
      for (let k = 0; k < 8; k++) {
        const angle = (k / 8) * Math.PI * 2 + 0.3;
        const start = { x: fire.x + Math.cos(angle) * 3.6, z: fire.z + Math.sin(angle) * 3.6 };
        const { drive, feet } = camp(start, yawToFire(start.x, start.z));
        const top = fire.y + fire.collider.height;
        let jumped = false;
        let overFire = false;
        let onTop = 0;
        for (let t = 0; t < 80; t++) {
          const m = feet();
          const jump = !jumped && fromFire(m) < from;
          if (jump) jumped = true;
          const steer = mode === 'push' || !jumped || jump;
          drive(1, {
            yaw: yawToFire(m.x, m.z),
            moveY: steer ? 1 : 0,
            buttons: [
              ...(mode === 'push' ? (['SPRINT'] as const) : []),
              ...(jump ? (['JUMP'] as const) : []),
            ],
          });
          const n = feet();
          // The jump does carry them over the fire (else this would test nothing) ...
          // Over the top: the capsule's round bottom reaches past the rim.
          const over = fromFire(n) < fire.collider.radius + CAPSULE_RADIUS;
          if (over && n.y > top) overFire = true;
          if (over && n.y > fire.y + 0.1 && n.grounded) onTop++;
        }
        expect(jumped).toBe(true);
        expect(overFire).toBe(true);
        // ... and they are never grounded above the flames for more than a few ticks.
        // Off a 1.25 m footprint at SLIDE_OFF_SPEED (5 m/s) takes at most 0.25 s: 5 ticks.
        expect(onTop).toBeLessThanOrEqual(5);
        // They end on the ground beside the stones, not perched on the rim.
        const end = feet();
        expect(fromFire(end)).toBeGreaterThanOrEqual(fire.collider.radius + CAPSULE_RADIUS - 0.02);
        expect(end.y).toBeLessThan(0.1);
      }
    }
  });
});

describe('prediction across the slide-off (#280)', () => {
  const world = { ...FLAT_GROUND, primitives: props.map(campPropCollider) };

  /**
   * Run at the fire on the authority alone, steering as the jump test does (`stop`: walk, jump
   * from 1.7 m, let go; `push`: sprint, jump from 2 m, keep steering at it), and record the
   * inputs. Returns them, and whether the jump carried the player over the fire's top.
   */
  function recordJump(start: { x: number; z: number }, mode: 'stop' | 'push') {
    const { sim, feet } = camp(start, yawToFire(start.x, start.z));
    const inputs: InputRecording = [];
    let jumped = false;
    let overFire = false;
    for (let t = 0; t < 90; t++) {
      const m = feet();
      const jump = !jumped && fromFire(m) < (mode === 'stop' ? 1.7 : 2.0);
      if (jump) jumped = true;
      const steer = mode === 'push' || !jumped || jump;
      const input = {
        moveX: 0,
        moveY: steer && t < 70 ? 1 : 0,
        yaw: yawToFire(m.x, m.z),
        pitch: 0,
        buttons: (mode === 'push' ? INPUT_BUTTON.SPRINT : 0) | (jump ? INPUT_BUTTON.JUMP : 0),
      };
      inputs.push(input);
      sim.applyInput('p', { ...input, seq: t + 1, tick: t + 1 });
      sim.tickOnce();
      const n = feet();
      if (
        fromFire(n) < fire.collider.radius + CAPSULE_RADIUS &&
        n.y > fire.y + fire.collider.height
      )
        overFire = true;
    }
    return { inputs, overFire };
  }

  // The same world with the rule off: the fire as an ordinary (standable) cylinder.
  const ruleOff = {
    ...FLAT_GROUND,
    primitives: props.map(campPropCollider).map(({ standable: _, ...p }) => p),
  };
  const maxOf = (v: number[]) => Math.max(0, ...v);

  it('predicts the slide off the fire exactly, and adds no corrections on a delayed link', () => {
    for (const mode of ['stop', 'push'] as const) {
      for (let k = 0; k < 8; k++) {
        const angle = (k / 8) * Math.PI * 2 + 0.3;
        const start = { x: fire.x + Math.cos(angle) * 3.6, z: fire.z + Math.sin(angle) * 3.6 };
        const { inputs, overFire } = recordJump(start, mode);
        // The jump does carry them over the fire, where the slide-off acts (else this would
        // test nothing).
        expect(overFire).toBe(true);
        const at = { ...start, yaw: yawToFire(start.x, start.z) };
        // No delay: the predictor runs the same rule from the same data, tick for tick.
        const now = runPredictionHarness(inputs, {
          upTicks: 0,
          downTicks: 0,
          staticWorld: world,
          start: at,
        });
        expect(maxOf(now.corrections)).toBeLessThan(1e-3);
        expect(now.finalError).toBeLessThan(1e-3);
        // A 200 ms round trip: no correction either (the first step from standing is reliable
        // since #294, ADR 0064), and none more than the same world without the rule.
        const link = { upTicks: 2, downTicks: 2, start: at };
        const on = runPredictionHarness(inputs, { ...link, staticWorld: world });
        const off = runPredictionHarness(inputs, { ...link, staticWorld: ruleOff });
        expect(on.serverAck).toBe(on.sent);
        expect(maxOf(on.corrections)).toBeLessThan(0.01);
        expect(maxOf(on.corrections)).toBeLessThanOrEqual(maxOf(off.corrections) + 1e-6);
        expect(on.finalError).toBeLessThan(1e-3);
      }
    }
  });
});

describe('the camp stash is a camp prop (#280)', () => {
  it('stands where its prop does, on the terrain, in the sim and for arenas alike', () => {
    const world = generateWorld({
      seed: 'camp-props-stash',
      ...worldContent(registry),
      vegetation: false,
    });
    const prop = world.campProps.find((p) => p.role === 'STASH')!;
    expect(prop).toBeDefined();
    expect(world.campProps.filter((p) => p.role === 'STASH')).toHaveLength(1);
    const sim = createSim({ seed: 'stash', mode: 'MULTIPLAYER', world });
    const { x, y, z } = sim.stash.position;
    expect({ x, z }).toEqual({ x: prop.x, z: prop.z });
    // On the ground under the crate, not on its lid.
    expect(y).toBeCloseTo(prop.y, 1);
    // Worlds without camp props (test arenas) use DEFAULT_STASH: the same place and size.
    expect({ x: DEFAULT_STASH.x, z: DEFAULT_STASH.z, radius: DEFAULT_STASH.radius }).toEqual({
      x: prop.x,
      z: prop.z,
      radius: prop.collider.radius,
    });
  });
});
