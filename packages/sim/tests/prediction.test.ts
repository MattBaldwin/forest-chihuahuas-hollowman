import { EnemyType, loadGameContent } from '@fch/content';
import { INPUT_BUTTON, emptyInput, type EquipmentState } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { Predictor } from '../src/prediction';
import { createSim, type PlayerMotionState } from '../src/sim';
import { FLAT_GROUND } from '../src/physics/static-world';
import { testStaticWorld } from '../src/test-arena';
import { recordedSession, runPredictionHarness, type InputRecording } from './prediction-harness';

const max = (xs: number[]) => xs.reduce((m, x) => Math.max(m, x), 0);
/**
 * Rapier keeps positions in f32 while snapshots carry the f64 the sim computed, so a rewind
 * can differ from continuous prediction by float rounding: well under a millimetre.
 */
const FLOAT_TOLERANCE_M = 1e-3;

/** Stands where it is put, on the players' side: a body in the way and no more. */
const posts = () =>
  loadGameContent().register([
    EnemyType.define({
      id: 'enemy.test-post',
      name: 'Post',
      model: 'models/test',
      faction: 'PLAYERS',
      healthMax: 50,
      xpTier: 1,
      ai: { patrolRadius: 0 },
    }),
  ]);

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
  /**
   * Each harness run replays a whole session through the physics (hundreds of ms, several times
   * that on a loaded CI runner). Tests that compare with a full-precision run share it.
   */
  const runs = new Map<string, ReturnType<typeof runPredictionHarness>>();
  const run = (options: Parameters<typeof runPredictionHarness>[1]) => {
    const key = JSON.stringify(options);
    let r = runs.get(key);
    if (!r) runs.set(key, (r = runPredictionHarness(recording, options)));
    return r;
  };
  const steady = { upTicks: 2, downTicks: 2 };
  const jittery = {
    upTicks: 2,
    downTicks: 1,
    jitterChance: 0.15,
    inputLoss: 0.05,
    settleTicks: 30,
    seed: 'jitter',
  };

  it('needs no corrections on a steady 150 ms+ link', () => {
    // 2 ticks each way = 200 ms round trip.
    const r = run(steady);
    expect(r.serverAck).toBe(r.sent);
    expect(max(r.corrections)).toBeLessThan(FLOAT_TOLERANCE_M);
    expect(r.finalError).toBeLessThan(FLOAT_TOLERANCE_M);
  });

  it('predicts an attack tapped early in a dodge, at 0 and 200 ms (#310)', () => {
    const tapped: InputRecording = Array.from({ length: 40 }, (_, t) => ({
      moveX: t < 12 ? 1 : 0,
      moveY: 0,
      yaw: 0,
      pitch: 0,
      buttons: t === 5 ? INPUT_BUTTON.DODGE : t === 7 ? INPUT_BUTTON.ATTACK_LIGHT : 0,
    }));
    for (const ticks of [0, 2]) {
      const r = runPredictionHarness(tapped, { upTicks: ticks, downTicks: ticks });
      expect(max(r.corrections)).toBeLessThan(FLOAT_TOLERANCE_M);
      expect(r.finalError).toBeLessThan(FLOAT_TOLERANCE_M);
    }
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

  it('stays grounded and still through quantized server states (10 s standing)', () => {
    const still: InputRecording = Array.from({ length: 200 }, () => ({
      moveX: 0,
      moveY: 0,
      yaw: 0,
      pitch: 0,
      buttons: 0,
    }));
    const r = runPredictionHarness(still, { upTicks: 2, downTicks: 2, quantize: true });
    expect(r.groundedChanges).toBe(0);
    // Positions arrive rounded to 1/512 m: corrections stay within that, never a visible step.
    expect(max(r.corrections)).toBeLessThan(0.002);
    expect(r.finalError).toBeLessThan(0.002);
  });

  it('converges through quantized server states with movement and jumps', () => {
    const plain = run(steady);
    const r = run({ ...steady, quantize: true });
    expect(r.serverAck).toBe(r.sent);
    expect(r.groundedChanges).toBe(plain.groundedChanges); // no extra landings or take-offs
    // Without MOTION/RESYNC, replaying from 2 mm-rounded states drifts at contacts by up to
    // 0.5 m. With it, corrections stay at the size of the wire's rounding, and a resync is rare
    // (the predictor's sub-millimetre float differences from the authority, now and then).
    expect(r.resyncs).toBeLessThanOrEqual(3);
    expect(max(r.corrections)).toBeLessThan(0.005);
    expect(r.finalError).toBeLessThan(0.002);
  });

  it('corrects mispredictions from jitter and still converges', () => {
    const r = run(jittery);
    expect(r.serverAck).toBe(r.sent);
    // Late inputs make the server repeat a command for a tick, so some corrections happen;
    // each stays small enough to smooth rather than snap.
    expect(max(r.corrections)).toBeLessThan(1);
    expect(r.finalError).toBeLessThan(FLOAT_TOLERANCE_M);
  });

  it('corrects real mispredictions through quantized server states and converges', () => {
    const r = run({ ...jittery, quantize: true });
    const plain = run(jittery);
    expect(r.serverAck).toBe(r.sent);
    // A resync after each real misprediction, and no more corrections than at full precision.
    expect(r.resyncs).toBeGreaterThan(0);
    expect(r.corrections.filter((c) => c > 0.002).length).toBeLessThanOrEqual(
      plain.corrections.filter((c) => c > 0.002).length + r.resyncs,
    );
    expect(max(r.corrections)).toBeLessThan(1);
    expect(r.finalError).toBeLessThan(0.002);
  });

  it('shoulders past enemies with corrections under 8 cm at 200 ms, 5 cm at 100, none at 0 (#331)', () => {
    // Enemies standing on the player's path, on the player's side so they never fight: what is
    // left is their bodies, which give way a little and which the client knows only late.
    // It ends short of the arena's wall, where the motor drifts for reasons of its own (sooner than
    // it did: walking round them is quicker than shoving, #310).
    const sprint: InputRecording = Array.from({ length: 75 }, (_, t) => ({
      moveX: t > 60 && t < 70 ? 1 : 0,
      moveY: 1,
      yaw: Math.PI,
      pitch: 0,
      buttons: t < 60 ? INPUT_BUTTON.SPRINT : 0,
    }));
    for (const [ticks, limit] of [
      [0, FLOAT_TOLERANCE_M],
      [1, 0.05],
      [2, 0.08],
    ] as const) {
      const r = runPredictionHarness(sprint, {
        upTicks: ticks,
        downTicks: ticks,
        quantize: true,
        content: posts(),
        start: { x: 0, z: -8, yaw: Math.PI },
        enemies: [
          { id: 'enemy.test-post', dx: 0, dz: 2 },
          { id: 'enemy.test-post', dx: 0.3, dz: 4 },
          { id: 'enemy.test-post', dx: -0.4, dz: 7 },
        ],
      });
      // On the way past them; standing by them afterwards is the next test.
      expect(max(r.corrections.slice(0, sprint.length))).toBeLessThan(limit);
      expect(r.finalError).toBeLessThan(0.01);
    }
  });

  it.each([
    ['right by an enemy', [{ id: 'enemy.test-post', dx: 0, dz: 2 }]],
    ['between two', [-0.45, 0.45].map((dx) => ({ id: 'enemy.test-post', dx, dz: 2 }))],
    ['with nobody around', []],
  ])(
    'standing still %s, only the rounding of the wire is left: under 2 mm (#310)',
    (_, enemies) => {
      const steps = 14;
      const walk: InputRecording = Array.from({ length: steps }, () => ({
        moveX: 0,
        moveY: 1,
        yaw: Math.PI,
        pitch: 0,
        buttons: 0,
      }));
      for (const ticks of [0, 1, 2]) {
        const r = runPredictionHarness(walk, {
          upTicks: ticks,
          downTicks: ticks,
          quantize: true,
          settleTicks: 100,
          content: posts(),
          start: { x: 0, z: -8, yaw: Math.PI },
          enemies,
        });
        // Stopped, and every answer to the walk is in.
        const still = r.corrections.slice(steps + 10);
        expect(still.length).toBeGreaterThan(50);
        expect(max(still), `${ticks} ticks each way`).toBeLessThan(0.002);
        expect(r.finalError).toBeLessThan(0.002);
      }
    },
  );
});

describe('previewAttack (#310)', () => {
  it('names the attack a press would start, and changes nothing', () => {
    const sim = createSim({ seed: 's', mode: 'SINGLE_PLAYER', staticWorld: FLAT_GROUND });
    sim.addPlayer('p', { displayName: 'P' });
    for (let i = 0; i < 5; i++) sim.tickOnce();
    const before = sim.getPlayerMotion('p') as PlayerMotionState;
    const preview = sim.previewAttack('p', INPUT_BUTTON.ATTACK_LIGHT);
    expect(preview).not.toBeNull();
    expect(sim.previewAttack('p', 0)).toBeNull();
    expect(sim.previewAttack('nobody', INPUT_BUTTON.ATTACK_LIGHT)).toBeNull();
    expect(sim.getPlayerMotion('p')).toEqual(before);
    // The press then starts exactly that attack.
    sim.applyInput('p', { ...emptyInput(1, 1), buttons: INPUT_BUTTON.ATTACK_LIGHT });
    sim.tickOnce();
    expect((sim.getPlayerMotion('p') as PlayerMotionState).combat.attack).toEqual(preview);
    // While it runs, a press cannot start another at once.
    expect(sim.previewAttack('p', INPUT_BUTTON.ATTACK_LIGHT)).toBeNull();
    sim.dispose();
  });
});

describe('a chain cut short by a blow (#372)', () => {
  it.each([true, false])('begins again, as on the authority (exact state: %s)', (exact) => {
    const sim = createSim({ seed: 's', mode: 'SINGLE_PLAYER', staticWorld: FLAT_GROUND });
    sim.addPlayer('p', { displayName: 'P' });
    for (let i = 0; i < 5; i++) sim.tickOnce();
    const spawn = sim.getPlayerMotion('p') as PlayerMotionState;
    sim.dispose();
    const predictor = new Predictor({ staticWorld: FLAT_GROUND }, spawn);
    const stick = { instanceId: 'i', itemId: 'item.stick', count: 1 };
    predictor.setEquipment({ MAIN_HAND: stick } as unknown as EquipmentState);
    const tap = (seq: number) => ({
      ...emptyInput(seq, seq),
      buttons: seq === 1 ? INPUT_BUTTON.ATTACK_LIGHT : 0,
    });
    for (let seq = 1; seq <= 3; seq++) predictor.predict(tap(seq));
    expect(predictor.state.combat.chainNext).toBe(1);
    const { combat: _, ...where } = predictor.state;
    const struck = exact
      ? { ...where, combat: { action: 'STAGGER' as const, elapsed: 0, duration: 5 } }
      : { ...where, combatAction: 'STAGGER' as const };
    predictor.reconcile(struck, 3, [], exact);
    expect(predictor.state.combat).toMatchObject({ action: 'STAGGER', chainNext: 0, chainLeft: 0 });
    predictor.dispose();
  });
});

describe('awaitsStamina (#310)', () => {
  it('is up from the press the player cannot pay for until the held attack starts', () => {
    const sim = createSim({ seed: 's', mode: 'SINGLE_PLAYER', staticWorld: FLAT_GROUND });
    sim.addPlayer('p', { displayName: 'P' });
    const p = new Predictor({ staticWorld: FLAT_GROUND }, sim.getPlayerMotion('p')!);
    sim.dispose();
    let seq = 0;
    const tick = (buttons: number) => p.predict({ ...emptyInput(++seq, seq), buttons });
    for (let i = 0; i < 5; i++) tick(0);
    // Heavy after heavy until one cannot be paid for.
    let ticks = 0;
    while (!p.awaitsStamina && ticks++ < 2000) tick(ticks % 12 < 6 ? INPUT_BUTTON.ATTACK_HEAVY : 0);
    expect(p.awaitsStamina).toBe(true);
    expect(p.state.combat.action).toBe('NONE');
    ticks = 0;
    while (p.awaitsStamina && ticks++ < 400) tick(INPUT_BUTTON.ATTACK_HEAVY);
    expect(p.state.combat.action).toBe('HEAVY_ATTACK');
    expect(p.awaitsStamina).toBe(false);
    p.dispose();
  });
});
