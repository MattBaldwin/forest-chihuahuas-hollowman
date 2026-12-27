import { INPUT_BUTTON } from '@fch/protocol';
import { createRng } from '@fch/shared';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND, type StaticWorldData } from '../src/physics/static-world';
import { createSim } from '../src/sim';
import { runPredictionHarness, type InputRecording } from './prediction-harness';

/**
 * #294: a first step from standing was sometimes stopped dead on flat ground, or sank the feet
 * 5 cm into it. Rapier's character controller, asked for one sweep that also presses down into the
 * ground (gravity), did either at random sub-millimetre rest heights. The client's prediction, a
 * tick off in that rest height, took the other path, and was corrected by up to half a metre when
 * the server's state arrived (ADR 0064).
 */
describe('a step from standing (#294)', () => {
  it('is never stalled by the ground it stands on', () => {
    const rng = createRng('ground-stall');
    let stalled = 0;
    for (let i = 0; i < 300; i++) {
      const sim = createSim({ seed: `stall-${i}`, mode: 'MULTIPLAYER', staticWorld: FLAT_GROUND });
      sim.addPlayer('p', { displayName: 'p' });
      const x = (rng.next() - 0.5) * 40;
      const z = (rng.next() - 0.5) * 40;
      const yaw = (rng.next() - 0.5) * Math.PI * 2;
      sim.setPlayerMotion('p', { ...sim.getPlayerMotion('p')!, x, y: 0.05, z, yaw });
      // Stand still for a while: the rest height settles (and used to flicker by 0.1 mm).
      const idle = 4 + Math.floor(rng.next() * 8);
      for (let t = 0; t < idle; t++) sim.tickOnce();
      const before = sim.getPlayerMotion('p')!;
      sim.applyInput('p', { moveX: 0, moveY: 1, yaw, pitch: 0, buttons: 0, seq: 1, tick: 1 });
      sim.tickOnce();
      const after = sim.getPlayerMotion('p')!;
      // The first tick of a walk moves 0.1 m; a stall moved (almost) nothing.
      if (Math.hypot(after.x - before.x, after.z - before.z) < 0.09) stalled++;
    }
    expect(stalled).toBe(0);
  });
});

describe('prediction at a low solid (#294)', () => {
  /** A plain 0.5 m cylinder (a low rock, or the camp fire's stones) at the origin. */
  const rock: StaticWorldData = {
    ...FLAT_GROUND,
    primitives: [
      {
        shape: { type: 'CYLINDER', radius: 0.9, halfHeight: 0.25 },
        position: { x: 0, y: 0.25, z: 0 },
      },
    ],
  };
  const yawTo = (x: number, z: number) => Math.atan2(x, z);

  /**
   * Run at the rock and jump onto it, on the authority alone, and record the inputs: `stop` walks,
   * jumps from 1.7 m and lets go; `push` sprints, jumps from 2 m and keeps pushing.
   */
  function record(start: { x: number; z: number }, mode: 'stop' | 'push'): InputRecording {
    const sim = createSim({ seed: 'record', mode: 'MULTIPLAYER', staticWorld: rock });
    sim.addPlayer('p', { displayName: 'p' });
    const m0 = sim.getPlayerMotion('p')!;
    sim.setPlayerMotion('p', { ...m0, ...start, y: 0.05, yaw: yawTo(start.x, start.z) });
    const inputs: InputRecording = [];
    let jumped = false;
    for (let t = 0; t < 90; t++) {
      const m = sim.getPlayerMotion('p')!;
      const jump = !jumped && Math.hypot(m.x, m.z) < (mode === 'stop' ? 1.7 : 2.0);
      if (jump) jumped = true;
      const steer = mode === 'push' || !jumped || jump;
      const input = {
        moveX: 0,
        moveY: steer && t < 70 ? 1 : 0,
        yaw: yawTo(m.x, m.z),
        pitch: 0,
        buttons: (mode === 'push' ? INPUT_BUTTON.SPRINT : 0) | (jump ? INPUT_BUTTON.JUMP : 0),
      };
      inputs.push(input);
      sim.applyInput('p', { ...input, seq: t + 1, tick: t + 1 });
      sim.tickOnce();
    }
    return inputs;
  }

  // One test per delay and approach, so each has the time limit to itself on a busy machine
  // (#334); together they are every case the single test ran.
  const CASES = [1, 2, 4].flatMap((delay) =>
    (['stop', 'push'] as const).map((mode) => ({ delay, mode })),
  );
  it.each(CASES)(
    'needs no correction above 1 cm at $delay tick(s) of delay, from 8 directions ($mode)',
    ({ delay, mode }) => {
      let worst = 0;
      for (let k = 0; k < 8; k++) {
        const angle = (k / 8) * Math.PI * 2 + 0.3;
        const start = { x: Math.cos(angle) * 3.6, z: Math.sin(angle) * 3.6 };
        const inputs = record(start, mode);
        for (const quantize of [false, true]) {
          const r = runPredictionHarness(inputs, {
            upTicks: delay,
            downTicks: delay,
            quantize,
            staticWorld: rock,
            start: { ...start, yaw: yawTo(start.x, start.z) },
          });
          expect(r.serverAck).toBe(r.sent);
          expect(r.finalError).toBeLessThan(0.002);
          worst = Math.max(worst, ...r.corrections);
        }
      }
      // Up to 0.45 m before the fix.
      expect(worst).toBeLessThan(0.01);
    },
  );
});
