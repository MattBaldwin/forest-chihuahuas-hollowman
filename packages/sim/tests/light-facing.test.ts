/**
 * The light goes where the body faces (#413, ADR 0092): walking, it points the way the player walks
 * whatever the camera does; standing with it on, the body comes round after the view. Up and down
 * it follows the look. The client predicts the same turn.
 */
import {
  SERVER_TICK_HZ,
  buttonsOf,
  emptyInput,
  type InputButton,
  type InputCommand,
} from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { DEFAULT_MOVEMENT, angleDelta, forwardFromYaw } from '../src/movement';
import { FLAT_GROUND } from '../src/physics/static-world';
import { Predictor } from '../src/prediction';
import { createSim, type PlayerMotionState } from '../src/sim';

const EIGHT = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => (i * Math.PI) / 4);
const TURN = DEFAULT_MOVEMENT.lookTurnRate / SERVER_TICK_HZ;
type Patch = Partial<Omit<InputCommand, 'buttons'>> & { buttons?: InputButton[] };

/** A player on flat ground at night, light on, facing yaw 0; `drive` sends one command a tick. */
function night() {
  const sim = createSim({
    seed: 'light-facing',
    mode: 'SINGLE_PLAYER',
    staticWorld: FLAT_GROUND,
    config: { light: { ambient: { DAY: 0, DUSK: 0, NIGHT: 0, DAWN: 0 } } },
  });
  const eid = sim.addPlayer('p', { displayName: 'P' });
  for (let i = 0; i < 10; i++) sim.tickOnce();
  sim.handleIntent('p', { type: 'TOGGLE_FLASHLIGHT', on: true });
  let seq = 0;
  const motion = () => sim.getPlayerMotion('p') as PlayerMotionState;
  const drive = (ticks: number, patch: Patch = {}) => {
    const { buttons = [], ...rest } = patch;
    for (let i = 0; i < ticks; i++) {
      const s = ++seq;
      sim.applyInput('p', { ...emptyInput(s, s), ...rest, buttons: buttonsOf(...buttons) });
      sim.tickOnce();
    }
    return motion();
  };
  /** The eight headings (degrees) whose ground, 5 m off, the player's light reaches. */
  const lit = () => {
    const p = motion();
    return EIGHT.filter((yaw) => {
      const f = forwardFromYaw(yaw);
      const at = { x: p.x + f.x * 5, y: p.y + 1.3, z: p.z + f.z * 5 };
      return sim.lightLevelAt(at) > 0.3;
    }).map((yaw) => Math.round((yaw * 180) / Math.PI));
  };
  return { sim, eid, motion, drive, lit };
}

describe('the light goes where the body faces (#413)', () => {
  for (const [i, yaw] of EIGHT.entries()) {
    it(`walking and running at ${i * 45}° to the view, that way and no other is lit`, () => {
      for (const buttons of [[], ['SPRINT'], ['CROUCH']] as InputButton[][]) {
        const { drive, lit } = night();
        const m = drive(20, { moveX: -Math.sin(yaw), moveY: Math.cos(yaw), buttons });
        expect(angleDelta(m.yaw, yaw)).toBeCloseTo(0, 6);
        expect(lit()).toEqual([i * 45]);
      }
    });

    it(`standing, a view turned to ${i * 45}° is followed there, at a body's pace`, () => {
      const { drive, lit } = night();
      let before = 0;
      for (let t = 0; t < 16; t++) {
        const now = drive(1, { yaw }).yaw;
        expect(Math.abs(angleDelta(before, now))).toBeLessThanOrEqual(TURN + 1e-9);
        before = now;
      }
      expect(angleDelta(before, yaw)).toBeCloseTo(0, 9);
      expect(lit()).toEqual([i * 45]);
    });
  }

  it('stopping keeps the way they went, until they look elsewhere', () => {
    const { drive, lit } = night();
    drive(15, { moveY: -1 }); // towards the camera
    expect(Math.abs(drive(20).yaw)).toBeCloseTo(Math.PI, 6);
    expect(lit()).toEqual([180]);
    drive(20, { yaw: 0.5 });
    expect(drive(20, { yaw: Math.PI / 4 }).yaw).toBeCloseTo(Math.PI / 4, 9);
    // And then it goes with the view, back to where that was as well.
    expect(drive(20, { yaw: 0 }).yaw).toBeCloseTo(0, 9);
  });

  it('a block turns the light to the aim with the body', () => {
    const { drive, lit } = night();
    drive(15, { moveX: 1 });
    expect(lit()).toEqual([270]);
    drive(10, { yaw: Math.PI / 2, buttons: ['BLOCK'] });
    expect(lit()).toEqual([90]);
  });

  it('up and down it follows the look', () => {
    const { drive, lit } = night();
    drive(5, { pitch: -0.6 });
    expect(lit()).toEqual([]);
    drive(5, { pitch: 0 });
    expect(lit()).toEqual([0]);
  });

  it('with the light off a standing body stays as it was', () => {
    const { sim, drive } = night();
    sim.handleIntent('p', { type: 'TOGGLE_FLASHLIGHT', on: false });
    expect(drive(20, { yaw: 2 }).yaw).toBe(0);
  });

  it('is predicted tick for tick, and with the light off too', () => {
    const { sim, eid, motion } = night();
    const spawn = motion();
    const predictor = new Predictor({ staticWorld: FLAT_GROUND }, spawn);
    // The predictor's own sim starts by day, where the light now starts off (#397): it hears from
    // the authority that the light is on before the first input, as a snapshot would tell it.
    predictor.reconcile({ ...spawn, lit: sim.getLight(eid)!.on }, 0, [], true);
    const pending: InputCommand[] = [];
    for (let seq = 1; seq <= 160; seq++) {
      if (seq === 100) sim.handleIntent('p', { type: 'TOGGLE_FLASHLIGHT', on: false });
      const walks = Math.floor(seq / 20) % 3 === 1;
      const cmd = { ...emptyInput(seq, seq), yaw: seq * 0.05, moveY: walks ? -1 : 0 };
      const guess = predictor.predict(cmd);
      pending.push(cmd);
      sim.applyInput('p', cmd);
      sim.tickOnce();
      // The one tick that cannot be known before the authority says the light went off.
      if (seq !== 100) expect(angleDelta(guess.yaw, motion().yaw)).toBeCloseTo(0, 9);
      pending.length = 0;
      const lit = sim.getLight(eid)!.on;
      predictor.reconcile({ ...motion(), lit }, seq, pending, true);
    }
    predictor.dispose();
  });
});
