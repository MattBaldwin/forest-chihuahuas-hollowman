/** No part of a fighting body jumps from one picture to the next (#310): what the blind reviewers saw at 30 a second. */
import { Quaternion, Vector3 } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

const FPS = 30;
const ONE = [{ ahead: 1.6, right: 0 }];
const CHAIN = [0.4, 1.6, 2.8, 4.2, 4.52, 4.85];

interface Moment {
  picture: number;
  mine: boolean;
  blow: boolean;
  /** The light arm's furthest turn (degrees). */
  arm: number;
  /** ... and a sole's, against the way the body stands. */
  sole: number;
  /** How far the hips went since the last picture, and how high they are (m). */
  hips: number;
  height: number;
  /** How far the slower of both feet went over the ground (m). */
  both: number;
}

async function fight(
  weapon: string | null,
  { seconds = 5.5, taps = CHAIN, foes = ONE, health = 35 } = {},
): Promise<Moment[]> {
  let now = 0;
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
  const stage = await fightStage({
    fps: FPS,
    foe: 'enemy.hollowed',
    foes,
    weapon,
    health,
    assist: true,
    trial: true,
    light: false,
    hands: true,
  });
  const arms = new Map<string, Quaternion>();
  const middles = new Map<number, Vector3>();
  const feet = new Map<string, { at: Vector3; way: Quaternion }>();
  const all: Moment[] = [];
  const press = (at: number, f: number, button: 'jump' | 'attackLight') => {
    if (f === at) stage.input.touchAction(button, true);
    if (f === at + 2) stage.input.touchAction(button, false);
  };
  for (let f = -5 * FPS; f < seconds * FPS; f++) {
    press(-5 * FPS, f, 'jump');
    for (const t of taps) press(Math.round(t * FPS), f, 'attackLight');
    now += 1000 / FPS;
    stage.step();
    for (const { id, view } of stage.seen()) {
      const { root, character } = view;
      root.updateWorldMatrix(true, true);
      const hips = root.getObjectByName('Hips')!.getWorldQuaternion(new Quaternion()).invert();
      const middle = root.getObjectByName('Hips')!.getWorldPosition(new Vector3());
      const gone = middle.distanceTo(middles.get(id) ?? middle);
      middles.set(id, middle);
      const turns = ['LowerArmL', 'HandL'].map((name) => {
        const way = root.getObjectByName(name)!.getWorldQuaternion(new Quaternion());
        way.premultiply(hips);
        const was = arms.get(id + name) ?? way;
        arms.set(id + name, way);
        return (way.angleTo(was) * 180) / Math.PI;
      });
      const body = root.getWorldQuaternion(new Quaternion()).invert();
      const moved = ['FootL', 'FootR'].map((name) => {
        const foot = root.getObjectByName(name)!;
        const at = foot.getWorldPosition(new Vector3());
        const way = foot.getWorldQuaternion(new Quaternion()).premultiply(body);
        const was = feet.get(id + name) ?? { at, way };
        feet.set(id + name, { at, way });
        return {
          turn: (way.angleTo(was.way) * 180) / Math.PI,
          goes: Math.hypot(at.x - was.at.x, at.z - was.at.z),
        };
      });
      if (f > -2 * FPS)
        all.push({
          picture: f,
          mine: id === stage.me,
          blow: character!.swing !== null && character!.swing !== undefined,
          arm: Math.max(...turns),
          hips: gone,
          height: middle.y,
          sole: Math.max(...moved.map((m) => m.turn)),
          both: Math.min(...moved.map((m) => m.goes)),
        });
    }
  }
  stage.dispose();
  clock.mockRestore();
  return all;
}

const worst = (of: Moment[], what: 'arm' | 'sole' | 'both' | 'hips') =>
  of.reduce((a, b) => (b[what] > a[what] ? b : a));

describe('from one picture to the next (#310)', () => {
  afterEach(() => void vi.restoreAllMocks());

  it('brings the light arm up with a blow, and does not snap it there', async () => {
    const all = (await fight(null)).filter((m) => m.mine);
    const at = worst(all, 'arm');
    // (Inside a blow: it is due in six pictures, and the arm hung at the side.)
    expect(at.arm, `picture ${at.picture}`).toBeLessThan(52);
  });

  it('turns the shoe of one who has clawed over a step', async () => {
    const all = (await fight(null)).filter((m) => !m.mine && !m.blow);
    const at = worst(all, 'sole');
    expect(at.sole, `picture ${at.picture}`).toBeLessThan(35);
  });

  it.each([null, 'item.rock'])('steps with one foot after the other, struck (%s)', async (held) => {
    const all = (await fight(held)).filter((m) => m.mine && !m.blow);
    const at = worst(all, 'both');
    expect(at.both, `picture ${at.picture}`).toBeLessThan(0.05);
  });

  // (A hit taken in its own blow waited for that and its guard to be over, and then threw him back.)
  it.each([null, 'item.stick', 'item.rock'])(
    'comes out of its guard with no blow to catch, and foot by foot (%s)',
    async (held) => {
      const foes = [{ ahead: 14, right: 0 }];
      const all = await fight(held, { seconds: 5.7, taps: [0.4, 2.2], foes });
      const ends = all.filter((m) => m.mine && !m.blow && m.picture > 2.2 * FPS + 30);
      expect(ends.length).toBeGreaterThan(60);
      const both = worst(ends, 'both');
      expect(both.both, `picture ${both.picture}`).toBeLessThan(0.01);
      const hips = worst(ends, 'hips');
      expect(hips.hips, `picture ${hips.picture}`).toBeLessThan(0.05);
      expect(Math.min(...ends.map((m) => m.height))).toBeGreaterThan(0.74);
    },
  );
});
