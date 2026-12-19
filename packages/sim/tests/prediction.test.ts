import { emptyInput } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { Predictor } from '../src/prediction';
import { createSim, type PlayerMotionState } from '../src/sim';
import { FLAT_GROUND } from '../src/physics/static-world';
import { testStaticWorld } from '../src/test-arena';
import { recordedSession, runPredictionHarness } from './prediction-harness';

const max = (xs: number[]) => xs.reduce((m, x) => Math.max(m, x), 0);
/**
 * Rapier keeps positions in f32 while snapshots carry the f64 the sim computed, so a rewind
 * can differ from continuous prediction by float rounding: well under a millimetre.
 */
const FLOAT_TOLERANCE_M = 1e-3;

describe('Sim player motion state', () => {
  it('round-trips through get/setPlayerMotion and teleports the capsule', () => {
    const sim = createSim({ seed: 's', mode: 'SINGLE_PLAYER', staticWorld: FLAT_GROUND });
    sim.addPlayer('p', { displayName: 'P' });
    for (let i = 0; i < 5; i++) sim.tickOnce();
    const state = sim.getPlayerMotion('p') as PlayerMotionState;
    const moved = { ...state, x: 10, z: -4, vx: 1, stamina: 40, lastSeq: 7, prevButtons: 1 };
    sim.setPlayerMotion('p', moved);
    expect(sim.getPlayerMotion('p')).toEqual(moved);
    expect(sim.lastProcessedInput('p')).toBe(7);
    // Movement continues from the new position on the very next tick.
    sim.applyInput('p', { ...emptyInput(8, 1), moveY: 1 });
    sim.tickOnce();
    const after = sim.getPlayerMotion('p') as PlayerMotionState;
    expect(Math.hypot(after.x - 10, after.z + 4)).toBeLessThan(0.5);
    expect(sim.getPlayerMotion('nobody')).toBeUndefined();
    sim.setPlayerMotion('nobody', moved); // ignored
    sim.dispose();
  });
});

describe('Predictor', () => {
  it('predicts exactly what the authority computes for the same inputs', () => {
    const staticWorld = testStaticWorld();
    const server = createSim({ seed: 's', mode: 'MULTIPLAYER', staticWorld });
    server.addPlayer('p', { displayName: 'P' });
    for (let i = 0; i < 5; i++) server.tickOnce();
    const s0 = server.getPlayerMotion('p') as PlayerMotionState;
    const predictor = new Predictor({ staticWorld }, s0);
    recordedSession(120).forEach((rec, i) => {
      const cmd = { ...rec, seq: i + 1, tick: i + 1 };
      server.applyInput('p', cmd);
      server.tickOnce();
      const predicted = predictor.predict(cmd);
      const truth = server.getPlayerMotion('p') as PlayerMotionState;
      expect(predicted.x).toBeCloseTo(truth.x, 5);
      expect(predicted.y).toBeCloseTo(truth.y, 5);
      expect(predicted.z).toBeCloseTo(truth.z, 5);
      expect(predicted.stamina).toBeCloseTo(truth.stamina, 5);
    });
    predictor.dispose();
    server.dispose();
  });
});

describe('prediction convergence (recorded inputs)', () => {
  const recording = recordedSession();

  it('needs no corrections on a steady 150 ms+ link', () => {
    // 2 ticks each way = 200 ms round trip.
    const r = runPredictionHarness(recording, { upTicks: 2, downTicks: 2 });
    expect(r.serverAck).toBe(r.sent);
    expect(max(r.corrections)).toBeLessThan(FLOAT_TOLERANCE_M);
    expect(r.finalError).toBeLessThan(FLOAT_TOLERANCE_M);
  });

  it('converges despite lost input messages (resends cover them)', () => {
    const r = runPredictionHarness(recording, {
      upTicks: 2,
      downTicks: 2,
      inputLoss: 0.2,
      seed: 'loss',
    });
    expect(r.serverAck).toBe(r.sent);
    expect(r.finalError).toBeLessThan(FLOAT_TOLERANCE_M);
  });

  it('corrects mispredictions from jitter and still converges', () => {
    const r = runPredictionHarness(recording, {
      upTicks: 2,
      downTicks: 1,
      jitterChance: 0.15,
      inputLoss: 0.05,
      settleTicks: 30,
      seed: 'jitter',
    });
    expect(r.serverAck).toBe(r.sent);
    // Late inputs make the server repeat a command for a tick, so some corrections happen;
    // each stays small enough to smooth rather than snap.
    expect(max(r.corrections)).toBeLessThan(1);
    expect(r.finalError).toBeLessThan(FLOAT_TOLERANCE_M);
  });
});
