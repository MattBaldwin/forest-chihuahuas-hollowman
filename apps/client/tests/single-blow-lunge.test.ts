import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

/*
 * One blow at a time is what a player taps most, and it comes from the legs like the rest (#310). A
 * version that kept the front foot on its place put every number right and lost this: both reviewers
 * of its film named the single blows' still, narrow legs first. The floors are what the version
 * before that did, which they called the best body work of either.
 */
const FPS = 60;
/** From a stand with the feet together the lunge opens the stance by at least this (m). */
const OPENS = 0.35;
/** From guard it is at least this wide as it lands (m), and wider than the guard by this. */
const LUNGES = 0.54;
const PAST_THE_GUARD = 0.2;
/** The hips come down with it by at least this, from a stand and from guard (m). */
// (From a stand it was 0.12: seen from behind, the thigh of so deep a lunge came up to the belt.)
const SINKS = { stand: 0.09, guard: 0.03 };
/** Never a squat over feet that are together: closer than this (m) the hips are up at this (m). */
const TOGETHER = 0.35;
const UP = 0.7;

/** Presses, each long after the blow before it: the first from a stand, the others from guard. */
const TAPS = [0.8, 2.1, 3.4];
const LASTS = 1.2;

interface Picture {
  phase: number;
  left: Vector3;
  right: Vector3;
  hips: number;
}
let pictures: Picture[] = [];

beforeAll(async () => {
  const stage = await fightStage({ foes: [{ ahead: 1.6, right: 0 }], fps: FPS });
  const taps = TAPS.map((t) => Math.round(t * FPS));
  pictures = [];
  for (let f = 0; f < 4.7 * FPS; f++) {
    if (taps.includes(f)) stage.input.touchAction('attackLight', true);
    if (taps.includes(f - 4)) stage.input.touchAction('attackLight', false);
    stage.step();
    const { root, character } = stage.seen().find((s) => s.id === stage.me)!.view;
    const place = (n: string) =>
      character!.body.getObjectByName(n)!.getWorldPosition(new Vector3());
    const own = (n: string) => root.worldToLocal(place(n));
    pictures.push({
      phase: character!.swing?.phase ?? 9,
      left: own('FootL'),
      right: own('FootR'),
      hips: own('Hips').y,
    });
  }
  stage.dispose();
});

const wide = (p: Picture) => Math.hypot(p.left.x - p.right.x, p.left.z - p.right.z);

describe.each(TAPS.map((t, i) => [i === 0 ? 'stand' : 'guard', t] as const))(
  'a single blow from a %s, at %f s',
  (from, tap) => {
    const start = Math.round(tap * FPS);
    const seen = () => pictures.slice(start, start + LASTS * FPS);
    const lands = () => seen().find((p) => p.phase >= 1 && p.phase < 2)!;

    it('is a lunge', () => {
      const rest = pictures[start - 1]!;
      if (from === 'stand') expect(wide(lands()) - wide(rest)).toBeGreaterThan(OPENS);
      else {
        expect(wide(lands())).toBeGreaterThan(LUNGES);
        expect(wide(lands()) - wide(rest)).toBeGreaterThan(PAST_THE_GUARD);
      }
      expect(rest.hips - Math.min(...seen().map((p) => p.hips))).toBeGreaterThan(SINKS[from]);
    });

    it('steps out with one foot and back with the same: they never change places', () => {
      // (It faces -Z: ahead is less.)
      const leads = (p: Picture) => Math.sign(p.left.z - p.right.z);
      const after = seen().filter((p) => p.phase >= 1 && wide(p) > 0.25);
      expect(new Set(after.map(leads)).size).toBe(1);
    });

    it('never squats over feet that are together', () => {
      for (const p of seen()) if (wide(p) < TOGETHER) expect(p.hips).toBeGreaterThan(UP);
    });
  },
);
