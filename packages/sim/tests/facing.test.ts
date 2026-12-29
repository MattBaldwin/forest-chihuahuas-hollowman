/**
 * Turn-to-move facing and strafe mode (#231, ADR 0053): the body turns towards the direction the
 * stick points, moves at full speed every way, and faces the camera's aim only while blocking or
 * winding up an attack.
 */
import {
  INPUT_BUTTON,
  SERVER_TICK_HZ,
  buttonsOf,
  emptyInput,
  fromWire,
  toWire,
  type InputButton,
  type InputCommand,
} from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { idleCombat, type CombatMotion, type ResolvedAttack } from '../src/combat/combat';
import { DEFAULT_COMBAT } from '../src/combat/config';
import {
  DEFAULT_MOVEMENT,
  angleDelta,
  facingFor,
  forwardFromYaw,
  stepMover,
  turnTowards,
  yawFromDirection,
  type MoverState,
} from '../src/movement';
import { FLAT_GROUND } from '../src/physics/static-world';
import { Predictor, type AuthoritativeMotion } from '../src/prediction';
import { createSim, type PlayerMotionState } from '../src/sim';
import { testStaticWorld } from '../src/test-arena';

const DT = 1 / SERVER_TICK_HZ;
const TURN_PER_TICK = DEFAULT_MOVEMENT.turnRate * DT;
const AIM_TURN_PER_TICK = DEFAULT_MOVEMENT.aimTurnRate * DT;
/** Facing +X (stick right with the camera at yaw 0). */
const RIGHT = -Math.PI / 2;

function cmd(
  seq: number,
  patch: Partial<Omit<InputCommand, 'buttons'>> & { buttons?: InputButton[] } = {},
): InputCommand {
  const { buttons = [], ...rest } = patch;
  return { ...emptyInput(seq, seq), ...rest, buttons: buttonsOf(...buttons) };
}

/** A player settled on flat ground, facing yaw 0; `drive` sends one command per tick. */
function setup() {
  const sim = createSim({ seed: 'facing', mode: 'SINGLE_PLAYER', staticWorld: FLAT_GROUND });
  sim.addPlayer('p', { displayName: 'P' });
  let seq = 0;
  for (let i = 0; i < 10; i++) sim.tickOnce();
  const motion = () => sim.getPlayerMotion('p') as PlayerMotionState;
  const drive = (ticks: number, patch: Parameters<typeof cmd>[1] = {}) => {
    const trail: PlayerMotionState[] = [];
    for (let i = 0; i < ticks; i++) {
      sim.applyInput('p', cmd(++seq, patch));
      sim.tickOnce();
      trail.push(motion());
    }
    return trail;
  };
  return { sim, motion, drive };
}

const speed = (m: { vx: number; vz: number }) => Math.hypot(m.vx, m.vz);

describe('angles', () => {
  it('turns the short way round and wraps', () => {
    expect(angleDelta(3, -3)).toBeCloseTo(2 * Math.PI - 6);
    expect(turnTowards(3, -3, 0.1)).toBeCloseTo(3.1);
    expect(turnTowards(Math.PI - 0.05, -Math.PI + 0.05, 1)).toBeCloseTo(-Math.PI + 0.05);
    expect(turnTowards(0, 0.2, 0.5)).toBe(0.2);
  });

  it('inverts forwardFromYaw', () => {
    for (const yaw of [0, 1, -2, 3]) {
      const f = forwardFromYaw(yaw);
      expect(angleDelta(yawFromDirection(f.x, f.z), yaw)).toBeCloseTo(0, 12);
    }
  });
});

describe('turn to move (default)', () => {
  it('turns towards the push at the turn rate, without snapping', () => {
    const { drive } = setup();
    const trail = drive(6, { moveX: 1 });
    let prev = 0;
    for (const m of trail) {
      expect(Math.abs(angleDelta(prev, m.yaw))).toBeLessThanOrEqual(TURN_PER_TICK + 1e-9);
      prev = m.yaw;
    }
    expect(trail[0]!.yaw).toBeCloseTo(-TURN_PER_TICK, 9);
    // A quarter turn at 720°/s takes 2.5 ticks.
    expect(trail[2]!.yaw).toBeCloseTo(RIGHT, 9);
  });

  it('moves at full speed in every direction (no backpedal or strafe slowdown)', () => {
    for (const [moveX, moveY] of [
      [0, 1],
      [0, -1],
      [1, 0],
      [-1, 0],
      [Math.SQRT1_2, -Math.SQRT1_2],
    ] as const) {
      const { drive } = setup();
      const m = drive(20, { moveX, moveY, yaw: 0.4 }).at(-1)!;
      expect(speed(m)).toBeCloseTo(DEFAULT_MOVEMENT.walkSpeed, 6);
      // Along the camera-relative push, facing it.
      const fwd = forwardFromYaw(0.4);
      const right = { x: Math.cos(0.4), z: -Math.sin(0.4) };
      const want = yawFromDirection(
        fwd.x * moveY + right.x * moveX,
        fwd.z * moveY + right.z * moveX,
      );
      expect(angleDelta(m.yaw, want)).toBeCloseTo(0, 9);
      expect(angleDelta(yawFromDirection(m.vx, m.vz), want)).toBeCloseTo(0, 6);
    }
  });

  it('scales speed with how far the stick is pushed', () => {
    const { drive } = setup();
    const m = drive(20, { moveX: 0.5 }).at(-1)!;
    expect(speed(m)).toBeCloseTo(DEFAULT_MOVEMENT.walkSpeed * 0.5, 6);
  });

  it('pivots on a reversal: eases speed while turning, then runs the other way', () => {
    const { drive } = setup();
    drive(20, { moveY: 1 });
    const trail = drive(12, { moveY: -1 });
    // While the body is more than a quarter turn away it moves slowly, never at full speed.
    for (const m of trail.slice(0, 2)) {
      expect(speed(m)).toBeLessThan(DEFAULT_MOVEMENT.walkSpeed * 0.75);
    }
    for (let i = 1; i < trail.length; i++) {
      expect(Math.abs(angleDelta(trail[i - 1]!.yaw, trail[i]!.yaw))).toBeLessThanOrEqual(
        TURN_PER_TICK + 1e-9,
      );
    }
    const end = trail.at(-1)!;
    expect(Math.abs(angleDelta(end.yaw, Math.PI))).toBeLessThan(1e-9);
    expect(end.vz).toBeCloseTo(DEFAULT_MOVEMENT.walkSpeed, 6); // yaw PI faces +Z
  });

  it('keeps its last facing when the stick is released, while the camera orbits (light off)', () => {
    const { sim, drive } = setup();
    sim.handleIntent('p', { type: 'TOGGLE_FLASHLIGHT', on: false });
    drive(10, { moveX: 1 });
    const trail = drive(10, { yaw: 2 });
    for (const m of trail) expect(m.yaw).toBeCloseTo(RIGHT, 9);
  });

  it('sprints along the stick in any direction', () => {
    const { drive } = setup();
    const m = drive(30, { moveX: -1, buttons: ['SPRINT'] }).at(-1)!;
    expect(speed(m)).toBeCloseTo(DEFAULT_MOVEMENT.sprintSpeed, 6);
    expect(m.mode).toBe('SPRINT');
    expect(m.yaw).toBeCloseTo(Math.PI / 2, 9);
  });
});

describe('strafe mode (combat)', () => {
  it('blocking faces the camera and strafes sideways at the backpedal and block speed', () => {
    const { drive } = setup();
    const trail = drive(20, { moveX: 1, yaw: 0.8, buttons: ['BLOCK'] });
    // Squares up to the aim at the aim turn rate.
    expect(trail[0]!.yaw).toBeCloseTo(AIM_TURN_PER_TICK > 0.8 ? 0.8 : AIM_TURN_PER_TICK, 9);
    const m = trail.at(-1)!;
    expect(m.combat.action).toBe('BLOCK');
    expect(m.yaw).toBeCloseTo(0.8, 9);
    expect(speed(m)).toBeCloseTo(
      DEFAULT_MOVEMENT.walkSpeed *
        DEFAULT_MOVEMENT.backpedalFactor *
        DEFAULT_COMBAT.blockMoveFactor,
      6,
    );
    // Sideways: the velocity is along the camera's right vector.
    expect(angleDelta(yawFromDirection(m.vx, m.vz), 0.8 - Math.PI / 2)).toBeCloseTo(0, 6);
  });

  it('turns back to moving once the block drops', () => {
    const { drive } = setup();
    drive(10, { moveX: 1, buttons: ['BLOCK'] });
    const m = drive(10, { moveX: 1 }).at(-1)!;
    expect(m.yaw).toBeCloseTo(RIGHT, 9);
    expect(speed(m)).toBeCloseTo(DEFAULT_MOVEMENT.walkSpeed, 6);
  });

  it('an attack turns the body to the aim during the wind-up, and strikes along the body', () => {
    const { drive } = setup();
    // Running right, then attack with the camera looking the other way, as far as a quick blow's
    // two ticks turn it (right behind it: `fists.test.ts`).
    drive(10, { moveX: 1 });
    const aim = RIGHT + 1.95 * AIM_TURN_PER_TICK;
    const trail = drive(6, { yaw: aim, buttons: ['ATTACK_LIGHT'] });
    const first = trail[0]!;
    expect(first.combat.action).toBe('LIGHT_ATTACK');
    const attack = first.combat.attack as ResolvedAttack;
    // Wind-up ticks: turning to the aim, never faster than the aim turn rate.
    let prev = RIGHT;
    for (const m of trail.slice(0, attack.windup)) {
      expect(Math.abs(angleDelta(prev, m.yaw))).toBeLessThanOrEqual(AIM_TURN_PER_TICK + 1e-9);
      prev = m.yaw;
    }
    // By the first active tick the body faces the aim, and the strike sweeps around the body.
    const active = trail[attack.windup]!;
    expect(angleDelta(active.yaw, aim)).toBeCloseTo(0, 9);
    expect(angleDelta(active.combat.attackYaw, active.yaw)).toBeCloseTo(0, 9);
  });

  it('holds the facing of a swing through its active and recovery ticks', () => {
    const { drive } = setup();
    const trail = drive(8, { yaw: 0, buttons: ['ATTACK_LIGHT'] });
    const attack = trail[0]!.combat.attack as ResolvedAttack;
    // The look swings away once the strike is out: the body stays put.
    const after = drive(attack.active + attack.recovery - 1, { yaw: 2, moveX: 1 });
    for (const m of after) {
      if (m.combat.action === 'NONE') break;
      expect(m.yaw).toBeCloseTo(0, 9);
    }
  });

  it('comes out of a dodge on guard: facing the aim, whichever way it moves', () => {
    const toTicks = (ms: number) => Math.round((ms * SERVER_TICK_HZ) / 1000);
    const dodge = toTicks(DEFAULT_COMBAT.dodgeMs);
    for (const moveX of [1, 0]) {
      const { drive } = setup();
      drive(1, { moveX: 1, buttons: ['DODGE'] });
      // The aim swings round to the left while it is in the air.
      const trail = drive(dodge + toTicks(DEFAULT_COMBAT.dodgeGuardMs) + 8, { moveX, yaw: 1.2 });
      const settled = trail.slice(dodge, dodge + toTicks(DEFAULT_COMBAT.dodgeGuardMs) - 1);
      for (const m of settled) expect(m.yaw).toBeCloseTo(1.2, 9);
      // Then it turns to where it walks again; standing, it stays.
      expect(trail.at(-1)!.yaw).toBeCloseTo(moveX ? 1.2 - Math.PI / 2 : 1.2, 9);
    }
  });

  it('running off drops the guard at once', () => {
    const { drive } = setup();
    drive(1, { moveX: 1, buttons: ['DODGE'] });
    const m = drive(14, { moveX: 1, buttons: ['SPRINT'] }).at(-1)!;
    expect(m.yaw).toBeCloseTo(RIGHT, 9);
    expect(m.mode).toBe('SPRINT');
  });

  it('picks the facing rule from the combat action', () => {
    const c = (patch: Partial<CombatMotion>): CombatMotion => ({ ...idleCombat(), ...patch });
    const attack = { windup: 3, active: 2, recovery: 4 } as ResolvedAttack;
    expect(facingFor(undefined)).toBe('TURN_TO_MOVE');
    expect(facingFor(c({}))).toBe('TURN_TO_MOVE');
    expect(facingFor(c({ action: 'BLOCK' }))).toBe('STRAFE');
    expect(facingFor(c({ action: 'LIGHT_ATTACK', attack, elapsed: 2 }))).toBe('STRAFE');
    expect(facingFor(c({ action: 'HEAVY_ATTACK', attack, elapsed: 3 }))).toBe('HOLD');
    expect(facingFor(c({ action: 'DODGE', elapsed: 3, duration: 8 }))).toBe('HOLD');
    expect(facingFor(c({ action: 'DODGE', elapsed: 4, duration: 8 }))).toBe('GUARD');
    expect(facingFor(c({ guardLeft: 1 }))).toBe('GUARD');
    expect(facingFor(c({ action: 'STAGGER' }))).toBe('HOLD');
    expect(facingFor(c({ action: 'DEFEATED' }))).toBe('HOLD');
  });

  it('only sprints forward in strafe mode (pure)', () => {
    const base: MoverState = {
      yaw: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      grounded: true,
      stamina: 100,
      sinceDrain: 0,
      exhausted: false,
      prevButtons: 0,
    };
    const back = cmd(1, { moveY: -1, buttons: ['SPRINT'] });
    const r = stepMover(base, back, DEFAULT_MOVEMENT, DT, undefined, 'STRAFE');
    expect(r.stamina).toBe(100);
    expect(r.yaw).toBe(0);
    const free = stepMover(base, back, DEFAULT_MOVEMENT, DT);
    expect(free.stamina).toBeLessThan(100);
  });

  it('without a body facing, takes the look yaw (callers that track none)', () => {
    const r = stepMover(
      {
        vx: 0,
        vy: 0,
        vz: 0,
        grounded: true,
        stamina: 1,
        sinceDrain: 0,
        exhausted: false,
        prevButtons: 0,
      },
      cmd(1, { yaw: 1.2 }),
      DEFAULT_MOVEMENT,
      DT,
    );
    expect(r.yaw).toBe(1.2);
  });
});

describe('prediction with turning', () => {
  /** Stick sweeps, reversals and a block: every facing path. */
  function turningSession(ticks: number): Omit<InputCommand, 'seq' | 'tick'>[] {
    const out: Omit<InputCommand, 'seq' | 'tick'>[] = [];
    for (let t = 0; t < ticks; t++) {
      const a = t * 0.11;
      const phase = Math.floor(t / 25) % 4;
      const moveX = phase === 3 ? 0 : Math.cos(a);
      const moveY = phase === 1 ? -1 : phase === 3 ? 0 : Math.sin(a);
      const buttons = phase === 2 && t % 25 > 12 ? INPUT_BUTTON.BLOCK : 0;
      out.push({ moveX, moveY, yaw: 0.5 * Math.sin(t * 0.05), pitch: 0, buttons });
    }
    return out;
  }

  const authoritative = (m: PlayerMotionState): AuthoritativeMotion => ({ ...m });

  it('predicts the body facing exactly as the authority turns it', () => {
    const staticWorld = testStaticWorld();
    const server = createSim({ seed: 's', mode: 'MULTIPLAYER', staticWorld });
    server.addPlayer('p', { displayName: 'P' });
    for (let i = 0; i < 5; i++) server.tickOnce();
    const predictor = new Predictor({ staticWorld }, authoritative(server.getPlayerMotion('p')!));
    turningSession(200).forEach((rec, i) => {
      const c = { ...rec, seq: i + 1, tick: i + 1 };
      server.applyInput('p', c);
      server.tickOnce();
      const predicted = predictor.predict(c);
      const truth = server.getPlayerMotion('p')!;
      expect(predicted.yaw).toBeCloseTo(truth.yaw, 9);
      expect(predicted.x).toBeCloseTo(truth.x, 5);
      expect(predicted.z).toBeCloseTo(truth.z, 5);
    });
    predictor.dispose();
    server.dispose();
  });

  it('reconciles a turn from a rounded snapshot and replays to the same facing', () => {
    const staticWorld = FLAT_GROUND;
    const server = createSim({ seed: 's', mode: 'MULTIPLAYER', staticWorld });
    const eid = server.addPlayer('p', { displayName: 'P' });
    for (let i = 0; i < 5; i++) server.tickOnce();
    const predictor = new Predictor({ staticWorld }, authoritative(server.getPlayerMotion('p')!));
    const cmds = turningSession(120).map((r, i) => ({ ...r, seq: i + 1, tick: i + 1 }));
    const lag = 4;
    for (let i = 0; i < cmds.length; i++) {
      predictor.predict(cmds[i]!);
      if (i < lag) continue;
      const ack = i + 1 - lag;
      server.applyInput('p', cmds[ack - 1]!);
      server.tickOnce();
      const wire = fromWire(toWire(server.snapshot().entities[eid]!, ack), undefined);
      const t = wire.transform!;
      const v = wire.velocity!;
      const server0: AuthoritativeMotion = {
        x: t.x,
        y: t.y,
        z: t.z,
        yaw: t.yaw,
        pitch: wire.player!.pitch,
        vx: v.x,
        vy: v.y,
        vz: v.z,
        grounded: wire.player!.grounded,
        stamina: wire.player!.stamina ?? 0,
      };
      const before = predictor.state;
      const after = predictor.reconcile(server0, ack, cmds.slice(ack, i + 1));
      // A right prediction is kept; at most, wire rounding nudges it (no visible snap).
      expect(Math.abs(angleDelta(before.yaw, after.yaw))).toBeLessThan(0.01);
      expect(Math.hypot(after.x - before.x, after.z - before.z)).toBeLessThan(0.01);
    }
    // Drain: the server catches up, then the predictor agrees with it.
    for (let ack = cmds.length - lag + 1; ack <= cmds.length; ack++) {
      server.applyInput('p', cmds[ack - 1]!);
      server.tickOnce();
    }
    const truth = server.getPlayerMotion('p')!;
    predictor.reconcile(authoritative(truth), cmds.length, [], true);
    expect(angleDelta(predictor.state.yaw, truth.yaw)).toBeCloseTo(0, 9);
    expect(Math.hypot(predictor.state.x - truth.x, predictor.state.z - truth.z)).toBeLessThan(1e-6);
    predictor.dispose();
    server.dispose();
  });
});
