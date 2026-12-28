import {
  SERVER_TICK_HZ,
  buttonsOf,
  emptyInput,
  type InputButton,
  type InputCommand,
} from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MOVEMENT,
  forwardFromYaw,
  rightFromYaw,
  stepMover,
  type MoverState,
} from '../src/movement';
import { createSim } from '../src/sim';

const DT = 1 / SERVER_TICK_HZ;

function cmd(
  seq: number,
  patch: Partial<Omit<InputCommand, 'buttons'>> & { buttons?: InputButton[] } = {},
): InputCommand {
  const { buttons = [], ...rest } = patch;
  return { ...emptyInput(seq, seq), ...rest, buttons: buttonsOf(...buttons) };
}

/** A sim with one grounded player; `drive` sends one command per tick. */
function setup(config?: Parameters<typeof createSim>[0]['config']) {
  const sim = createSim({ seed: 'move', mode: 'SINGLE_PLAYER', ...(config ? { config } : {}) });
  const eid = sim.addPlayer('p', { displayName: 'P' });
  let seq = 0;
  // Settle onto the ground.
  for (let i = 0; i < 10; i++) sim.tickOnce();
  const state = () => sim.snapshot().entities[eid]!;
  const drive = (ticks: number, patch: Parameters<typeof cmd>[1] = {}) => {
    for (let i = 0; i < ticks; i++) {
      seq++;
      sim.applyInput('p', cmd(seq, patch));
      sim.tickOnce();
    }
    return state();
  };
  return { sim, eid, state, drive };
}

const speedOf = (s: { velocity?: { x: number; z: number } }) =>
  Math.hypot(s.velocity!.x, s.velocity!.z);

describe('yaw conventions', () => {
  it('yaw 0 faces -Z and right is +X', () => {
    expect(forwardFromYaw(0).x).toBeCloseTo(0);
    expect(forwardFromYaw(0).z).toBeCloseTo(-1);
    expect(rightFromYaw(0).x).toBeCloseTo(1);
    expect(forwardFromYaw(Math.PI / 2).x).toBeCloseTo(-1);
  });
});

describe('player movement in the sim', () => {
  it('walks forward relative to look yaw at walk speed', () => {
    const { drive } = setup();
    const start = drive(1, {});
    const s = drive(40, { moveY: 1, yaw: Math.PI / 2 }); // facing -X
    expect(speedOf(s)).toBeCloseTo(DEFAULT_MOVEMENT.walkSpeed, 1);
    expect(s.transform!.x).toBeLessThan(start.transform!.x - 5);
    expect(Math.abs(s.transform!.z - start.transform!.z)).toBeLessThan(0.01);
    expect(s.transform!.yaw).toBeCloseTo(Math.PI / 2);
    expect(s.player!.movement).toBe('WALK');
  });

  it('sprints faster than walking and drains stamina', () => {
    const { drive } = setup();
    const s = drive(30, { moveY: 1, buttons: ['SPRINT'] });
    expect(speedOf(s)).toBeCloseTo(DEFAULT_MOVEMENT.sprintSpeed, 1);
    expect(s.player!.movement).toBe('SPRINT');
    expect(s.player!.stamina).toBeCloseTo(100 - DEFAULT_MOVEMENT.sprintDrainPerSecond * 1.5, 0);
  });

  it('stops sprinting when stamina runs out, and regenerates after a delay', () => {
    const { drive } = setup({ movement: { staminaMax: 10, sprintRestartStamina: 5 } });
    // 10 stamina at 18/s runs out after 12 ticks.
    const tired = drive(12, { moveY: 1, buttons: ['SPRINT'] });
    expect(tired.player!.stamina).toBe(0);
    const walking = drive(8, { moveY: 1, buttons: ['SPRINT'] });
    expect(speedOf(walking)).toBeCloseTo(DEFAULT_MOVEMENT.walkSpeed, 1);
    expect(walking.player!.movement).toBe('WALK');
    const resting = drive(4, {});
    expect(resting.player!.stamina).toBe(0); // regen delay is 1 s (8 + 4 ticks = 0.6 s)
    const later = drive(30, {});
    expect(later.player!.stamina).toBeGreaterThan(5);
    const again = drive(10, { moveY: 1, buttons: ['SPRINT'] });
    expect(again.player!.movement).toBe('SPRINT');
  });

  it('sprints whichever way the stick points', () => {
    const { drive } = setup();
    const s = drive(30, { moveY: -1, buttons: ['SPRINT'] });
    expect(speedOf(s)).toBeCloseTo(DEFAULT_MOVEMENT.sprintSpeed, 1);
    expect(s.player!.movement).toBe('SPRINT');
    expect(s.player!.stamina).toBeLessThan(100);
  });

  it('crouches slower', () => {
    const { drive } = setup();
    const s = drive(30, { moveY: 1, buttons: ['CROUCH', 'SPRINT'] });
    expect(speedOf(s)).toBeCloseTo(DEFAULT_MOVEMENT.crouchSpeed, 1);
    expect(s.player!.movement).toBe('CROUCH');
  });

  it('moves along the right vector when pushed right, turning to face it', () => {
    const { drive } = setup();
    const start = drive(1, {});
    const s = drive(20, { moveX: 1, yaw: 0 });
    expect(s.transform!.x).toBeGreaterThan(start.transform!.x + 1);
    expect(Math.abs(s.transform!.z - start.transform!.z)).toBeLessThan(0.01);
    // Facing +X is yaw -PI/2.
    expect(s.transform!.yaw).toBeCloseTo(-Math.PI / 2, 6);
  });

  it('decelerates to idle when input stops', () => {
    const { drive } = setup();
    drive(20, { moveY: 1 });
    const s = drive(10, {});
    expect(speedOf(s)).toBe(0);
    expect(s.player!.movement).toBe('IDLE');
  });

  it('jumps on the press edge only, from the ground only', () => {
    const { drive } = setup();
    const up = drive(1, { buttons: ['JUMP'] });
    expect(up.player!.movement).toBe('AIRBORNE');
    expect(up.velocity!.y).toBeGreaterThan(5);
    // Holding jump: lands and does not jump again.
    let s = up;
    let maxHeight = 0;
    for (let i = 0; i < 40; i++) {
      s = drive(1, { buttons: ['JUMP'] });
      maxHeight = Math.max(maxHeight, s.transform!.y);
    }
    expect(maxHeight).toBeGreaterThan(0.8);
    expect(s.player!.grounded).toBe(true);
    // Release then press again: jumps.
    drive(1, {});
    expect(drive(1, { buttons: ['JUMP'] }).player!.grounded).toBe(false);
  });

  it('records look pitch, and keeps the body facing while standing still without a light', () => {
    const { drive, sim } = setup();
    sim.handleIntent('p', { type: 'TOGGLE_FLASHLIGHT', on: false });
    const s = drive(1, { yaw: 1, pitch: -0.4 });
    expect(s.player!.pitch).toBe(-0.4);
    // The camera orbits; the body does not follow it.
    expect(s.transform!.yaw).toBe(0);
    expect(drive(10, { yaw: 2.5 }).transform!.yaw).toBe(0);
    expect(sim.getPlayerMotion('p')!.yaw).toBe(0);
  });

  it('applies commands in sequence order regardless of arrival order', () => {
    const { sim, eid } = setup();
    // Arrive out of order: 3, 1, 2 (told apart by their look pitch).
    sim.applyInput('p', cmd(3, { pitch: 0.3 }));
    sim.applyInput('p', cmd(1, { pitch: 0.1 }));
    sim.applyInput('p', cmd(2, { pitch: 0.2 }));
    const pitches: number[] = [];
    for (let i = 0; i < 3; i++) {
      sim.tickOnce();
      pitches.push(sim.snapshot().entities[eid]!.player!.pitch);
    }
    expect(pitches).toEqual([0.1, 0.2, 0.3]);
    expect(sim.lastProcessedInput('p')).toBe(3);
  });

  it('reads speeds from config, not literals', () => {
    const { drive } = setup({ movement: { walkSpeed: 1 } });
    expect(speedOf(drive(30, { moveY: 1 }))).toBeCloseTo(1, 2);
  });
});

describe('stepMover (pure)', () => {
  const base: MoverState = {
    vx: 0,
    vy: 0,
    vz: 0,
    grounded: true,
    stamina: 100,
    sinceDrain: 0,
    exhausted: false,
    prevButtons: 0,
  };

  it('is replayable: same state and command give the same result', () => {
    const c = cmd(1, { moveX: 0.3, moveY: 0.8, yaw: 0.7, buttons: ['SPRINT'] });
    expect(stepMover(base, c, DEFAULT_MOVEMENT, DT)).toEqual(
      stepMover(base, c, DEFAULT_MOVEMENT, DT),
    );
  });

  it('has limited air control and cannot jump in the air', () => {
    const air = stepMover(
      { ...base, grounded: false },
      cmd(1, { moveY: 1, buttons: ['JUMP'] }),
      DEFAULT_MOVEMENT,
      DT,
    );
    expect(Math.hypot(air.vx, air.vz)).toBeCloseTo(DEFAULT_MOVEMENT.airAcceleration * DT);
    expect(air.vy).toBe(0);
    expect(air.mode).toBe('AIRBORNE');
  });

  it('treats a missing command as no input', () => {
    const r = stepMover({ ...base, vx: 1 }, undefined, DEFAULT_MOVEMENT, DT);
    expect(r.vx).toBeLessThan(1);
    expect(r.mode).toBe('IDLE');
  });
});
