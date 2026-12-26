import { emptyInput, INPUT_BUTTON, TICK_MS } from '@fch/protocol';
import { createSim, FLAT_GROUND, initSim, rebasePush } from '@fch/sim';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  EASY,
  FightFraming,
  type FramingView,
  LUNGE,
  ONCE_MOST,
  ONCE_RATE,
  type RoundView,
} from '../src/camera/fight-framing';
import { HeldPush } from '../src/input/held-push';
import { dodgePast, passedOn } from '../src/net/dodge-past';

/*
 * The stick held on through a dodge round someone (#310): the view may come round to them, but the
 * player runs on the way they pushed, and not round and round.
 */

const DT = TICK_MS / 1000;
const DEG = 180 / Math.PI;
const UPRIGHT: FramingView = { depth: 2.4, side: 0.3, halfWidth: 0.36, lens: 0 };

interface Run {
  way: RoundView;
  far: number;
  side: 1 | -1;
  /** Which way the stick is held (rad, clockwise from forward). */
  stick?: number;
  /** Let the stick go after this long (s). */
  until?: number;
}

/** 2.5 s from the dodge on, as the game scene runs it: heading and place, and the view's yaw. */
function run({ way, far, side, stick = 0, until = Infinity }: Run) {
  const sim = createSim({ seed: 'onward', mode: 'SINGLE_PLAYER', staticWorld: FLAT_GROUND });
  sim.addPlayer('p', { displayName: 'P' });
  sim.setPlayerMotion('p', { ...sim.getPlayerMotion('p')!, x: 0, y: 0.02, z: 0, yaw: 0 });
  for (let i = 0; i < 10; i++) sim.tickOnce();
  const start = sim.getPlayerMotion('p')!;
  const id = sim.spawnCombatant({
    faction: 'HOLLOW',
    position: { x: start.x, y: 0, z: start.z - far },
    yaw: Math.PI,
    healthMax: 5000,
  });
  const push = new HeldPush();
  const framing = new FightFraming(way);
  let yaw = 0;
  const out: { t: number; heading: number; gone: number; yaw: number }[] = [];
  for (let i = 1; i * DT < 2.5; i++) {
    const t = (i - 1) * DT;
    const at = sim.getPlayerMotion('p')!;
    const foe = sim.snapshot().entities[id]!.transform!;
    const [x, y] = t < until ? [Math.sin(stick), Math.cos(stick)] : [0, 0];
    const held = push.turn(x, y);
    const move = rebasePush({ moveX: x, moveY: y }, yaw - held, yaw);
    const cmd = { ...emptyInput(i, sim.tick + 1), ...move, yaw };
    if (i === 1) {
      cmd.buttons = INPUT_BUTTON.DODGE;
      const bent = dodgePast({ state: at }, cmd, true, [foe], side);
      expect(bent).not.toBeNull();
      push.begin(x, y, bent!);
      framing.take(passedOn(at, cmd, [foe]));
    }
    sim.applyInput('p', cmd);
    sim.tickOnce();
    const m = sim.getPlayerMotion('p')!;
    if (!push.onward) framing.ask();
    // Three drawn frames to a tick.
    for (let k = 0; k < 3; k++) {
      const by = framing.turn(UPRIGHT, yaw, m, m.vx, m.vz, foe, DT / 3);
      push.view(by);
      yaw += by;
    }
    const heading = Math.atan2(m.vx, -m.vz) * DEG;
    out.push({ t, heading, gone: Math.hypot(m.x - start.x, m.z - start.z), yaw });
  }
  return out;
}

const views = (out: ReturnType<typeof run>) => out.map((s, i) => s.yaw - (out[i - 1]?.yaw ?? 0));

beforeAll(() => initSim());

describe.each(['ONCE', 'ASKED'] as const)('a dodge round someone, the view %s', (way) => {
  const cases = [1, 1.4, 1.9].flatMap((far) => ([1, -1] as const).map((side) => ({ far, side })));

  it.each(cases)('runs on past them, stick held: $far m, side $side', (c) => {
    for (const stick of [0, 0.3, -0.3]) {
      const out = run({ way, ...c, stick });
      const dodge = out.find((s) => s.t >= 0.2)!.heading;
      const after = out.filter((s) => s.t > 0.4);
      for (const s of after) {
        let bend = Math.abs(s.heading - dodge);
        bend = Math.min(bend, 360 - bend);
        expect(bend, `the path's bend at ${s.t.toFixed(2)} s`).toBeLessThan(30);
      }
      // And away: a lap would bring them back.
      expect(out.at(-1)!.gone).toBeGreaterThan(8);
    }
  });

  it.each(cases)('turns the view one way at most, after the lunge: $far m, side $side', (c) => {
    for (const until of [Infinity, 0.5]) {
      const out = run({ way, ...c, until });
      const turns = views(out);
      expect(turns.some((v) => v > 1e-4) && turns.some((v) => v < -1e-4)).toBe(false);
      out.forEach((s, i) => s.t < LUNGE - DT && expect(turns[i]).toBeCloseTo(0, 9));
      const fastest = Math.max(...turns.map(Math.abs)) / DT;
      const whole = Math.abs(out.at(-1)!.yaw);
      if (way === 'ONCE') {
        expect(fastest).toBeLessThan(ONCE_RATE + 0.01);
        expect(whole).toBeLessThan(ONCE_MOST + 0.05);
        expect(whole).toBeGreaterThan(1);
      } else {
        expect(fastest).toBeLessThan(EASY + 0.01);
        if (until === Infinity) expect(whole).toBe(0);
        else expect(whole).toBeGreaterThan(1.5);
        expect(whole).toBeLessThan(Math.PI);
      }
    }
  });
});

describe('the stick through a dodge', () => {
  it('means the same way in the world however the game turns the view, until it moves', () => {
    const push = new HeldPush();
    push.begin(0, 1, 0);
    push.view(1.2);
    expect(push.turn(0, 1)).toBeCloseTo(1.2);
    expect(push.turn(Math.sin(0.3), Math.cos(0.3))).toBeCloseTo(1.2);
    // Another way: it is the screen's again, and they still go on…
    expect(push.turn(Math.sin(0.6), Math.cos(0.6))).toBe(0);
    expect([push.held, push.onward]).toEqual([false, true]);
    expect(push.turn(0, 1)).toBe(0);
    // …until they pull back or let go.
    push.turn(0, -1);
    expect(push.onward).toBe(false);
    push.begin(0, 1, 0);
    push.turn(0, 0);
    expect([push.held, push.onward]).toEqual([false, false]);
  });
});
