import { Line3, type Object3D, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

/*
 * A blow on the walk (#310): back, up through them at the height of the chest, a stop there, and on in
 * one sweep. It stopped with the stick hanging at the thigh, and a second time on the way up when the
 * other one struck in the same moment.
 */
const FPS = 30;
/** Where the end of the stick is as it lands (m): the chest of one who stands, not the thigh. */
const LOWEST = 1.15;
const HIGHEST = 1.75;
/** The stop is this many pictures at least, and at most. */
const STOPS = [2, 5];
/** Once it goes on, it does not stop again on the way through: at least this per picture (m). */
const GOES_ON = 0.08;

interface Picture {
  phase: number;
  tip: Vector3;
  moved: number;
}

/** Walks ahead into them and strikes; the taps are the owner's films'. */
async function walk(foe: { ahead: number; right: number }, taps: number[], from: number) {
  const stage = await fightStage({ foes: [foe], foe: 'enemy.hollowed', fps: FPS, assist: true });
  const out: Picture[] = [];
  const last = new Vector3();
  const [first, until] = [taps.at(-1)!, taps.at(-1)! + 0.8];
  // (The first press brings the enemies: they are there before it begins, as in the game.)
  for (let f = 0; f < FPS; f++) {
    if (f === 0) stage.input.touchAction('jump', true);
    if (f === 2) stage.input.touchAction('jump', false);
    stage.step();
  }
  for (let f = 0; f < until * FPS; f++) {
    for (const t of taps) {
      if (Math.round(t * FPS) === f) stage.input.touchAction('attackLight', true);
      if (Math.round((t + 0.07) * FPS) === f) stage.input.touchAction('attackLight', false);
    }
    stage.input.setTouchMove(0, f / FPS >= from ? 1 : 0, false);
    stage.step();
    const { root, character } = stage.seen().find((s) => s.id === stage.me)!.view;
    const tip = new Vector3();
    character!.weaponAt(1, tip);
    root.worldToLocal(tip);
    if (f / FPS >= first)
      out.push({ phase: character!.swing?.phase ?? 9, tip, moved: tip.distanceTo(last) });
    last.copy(tip);
  }
  stage.dispose();
  return out;
}

describe.each([
  ['round them, as in the film', { ahead: 2, right: 0 }, [0.8, 1.2, 1.6, 2.9, 3.9, 5.2], 4.7],
  ['straight at them', { ahead: 2.6, right: 0 }, [0.9], 0.2],
  ['from their left', { ahead: 1.7, right: 1 }, [0.6], 0.2],
  ['from their right', { ahead: 1.7, right: -1 }, [0.6], 0.2],
] as const)('a blow on the walk, %s', (_, foe, taps, from) => {
  let seen: Picture[] = [];
  beforeAll(async () => {
    seen = await walk(foe, [...taps], from);
  });

  it('lands at the height of the chest and stops there', () => {
    const stands = seen.filter((p) => p.phase === 1);
    expect(stands.length).toBeGreaterThanOrEqual(STOPS[0]!);
    expect(stands.length).toBeLessThanOrEqual(STOPS[1]!);
    expect(stands[0]!.tip.y).toBeGreaterThan(LOWEST);
    expect(stands[0]!.tip.y).toBeLessThan(HIGHEST);
  });

  it('goes on in one sweep', () => {
    const goes = seen.filter((p) => p.phase > 1 && p.phase < 2.1);
    expect(goes.length).toBeGreaterThan(1);
    for (const p of goes) expect(p.moved).toBeGreaterThan(GOES_ON);
  });
});

/** Walked past: the stick is pushed so far round to the side (rad), and they stand straight ahead. */
const PAST = (35 * Math.PI) / 180;
/** Before it strikes the stick keeps this far from the line from their hips to their neck (m). */
const CLEAR = 0.22;
/** Of the wind-up, the last pictures are the strike itself. */
const STRIKES = 2;
/** The feet as it lands are at least this far apart (m): a step into it, not a walk's two feet passing. */
const STEPS = 0.4;
/** ... and twice as far until it comes down on them. */
const BEGINS_CLEAR = 0.45;
/** A blow that misses stays this far from the same line (m), and passes below the top of the head. */
const SHORT = 0.5;

/** As above, but past them, on the right (`side` 1: they are on the player's right) or the left. */
async function past(side: 1 | -1, taps: number[], ahead = 2.6) {
  const stage = await fightStage({
    foes: [{ ahead, right: 0 }],
    foe: 'enemy.hollowed',
    fps: FPS,
    assist: true,
  });
  const joint = (o: Object3D, name: string) =>
    o.getObjectByName(name)!.getWorldPosition(new Vector3());
  const out = [];
  for (let f = -FPS; f < (taps.at(-1)! + 0.6) * FPS; f++) {
    if (f === -FPS) stage.input.touchAction('jump', true);
    if (f === -FPS + 2) stage.input.touchAction('jump', false);
    for (const t of taps) {
      if (Math.round(t * FPS) === f) stage.input.touchAction('attackLight', true);
      if (Math.round((t + 0.07) * FPS) === f) stage.input.touchAction('attackLight', false);
    }
    const on = f / FPS >= 0.3;
    stage.input.setTouchMove(on ? -side * Math.sin(PAST) : 0, on ? Math.cos(PAST) : 0, false);
    stage.step();
    const seen = stage.seen();
    const me = seen.find((s) => s.id === stage.me)!.view.character!;
    const foe = seen.find((s) => s.id !== stage.me)?.view.character?.body;
    if (f / FPS < taps.at(-1)! || !foe || !me.swing) continue;
    const [fist, tip] = [new Vector3(), new Vector3()];
    me.weaponAt(0, fist);
    me.weaponAt(1, tip);
    const trunk = new Line3(joint(foe, 'Hips'), joint(foe, 'Neck'));
    let near = Infinity;
    for (let i = 0; i <= 20; i++) {
      const p = fist.clone().lerp(tip, i / 20);
      near = Math.min(near, trunk.closestPointToPoint(p, true, new Vector3()).distanceTo(p));
    }
    const [l, r] = [joint(me.body, 'FootL').setY(0), joint(me.body, 'FootR').setY(0)];
    out.push({
      ...{ phase: me.swing.phase, near, tip, apart: l.distanceTo(r) },
      head: joint(foe, 'Head').y,
    });
  }
  stage.dispose();
  return out;
}

describe.each([
  ['right', 1],
  ['left', -1],
] as const)('a blow at one walked past, on the %s', (_, side) => {
  // (One of them stands, the other comes running into it.)
  it.each([2.6, 3.4])('is drawn back clear of them, and steps in: %f m', async (ahead) => {
    const seen = await past(side, [0.8], ahead);
    const lands = seen.findIndex((p) => p.phase === 1);
    expect(lands).toBeGreaterThan(STRIKES);
    for (const p of seen.slice(0, lands - STRIKES + 1)) expect(p.near).toBeGreaterThan(CLEAR);
    const stands = seen.filter((p) => p.phase === 1);
    expect(stands.length).toBeGreaterThanOrEqual(STOPS[0]!);
    expect(stands.length).toBeLessThanOrEqual(STOPS[1]!);
    for (const p of stands) expect(p.apart).toBeGreaterThan(STEPS);
  });

  it('keeps clear of one already behind, before the word whom it is at', async () => {
    const seen = await past(side, [0.97]);
    const begins = seen.filter((p) => p.phase < 0.8);
    expect(begins.length).toBeGreaterThan(3);
    for (const p of begins) expect(p.near).toBeGreaterThan(BEGINS_CLEAR);
  });

  it('misses short of them, at their height, when it misses', async () => {
    const seen = await past(side, [0.8, 1.45]);
    // It did miss: nothing stops it.
    const goes = seen.filter((p) => p.phase > 0.8 && p.phase < 1.9);
    expect(goes.length).toBeLessThan(5);
    const nearest = goes.reduce((a, b) => (b.near < a.near ? b : a));
    expect(nearest.near).toBeGreaterThan(SHORT);
    expect(nearest.tip.y).toBeLessThan(nearest.head);
  });
});
