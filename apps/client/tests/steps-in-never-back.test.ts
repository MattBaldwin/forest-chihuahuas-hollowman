import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

/*
 * What two viewers saw in the fight films (#440): between wind-up and hit the front foot went back
 * towards the camera, and the feet were somewhere else in the picture a blow began in. Whoever
 * strikes steps in. Measured on the feet as they are drawn, in whole fights.
 */
const FPS = 30;
/** The front foot is never further back than it was since the wind-up by more than this (m). It was 0.17. */
const BACK = 0.07;
/** In the picture a blow begins in, a foot of one who stood goes no further than this (m). It was 0.29. */
const BEGINS = 0.12;
/** Turned further than this on the way (rad), "back" is another way. */
const ROUND = 0.3;

const TWO = [
  { ahead: 1.6, right: 0 },
  { ahead: 1.8, right: 1.2 },
];
/** Several fights in one: later, the same presses meet other feet. */
const LATER = [0, 0.6, 1.2, 1.8, 2.4];
const LONG = [0.4, 0.8, 1.2, 2.2, 2.6, 3, 4, 4.4, 4.8, 5.6, 6];
interface Inside {
  since: number;
  on: boolean;
  front: 0 | 1;
}

const level = (a: Vector3, b: Vector3) => Math.hypot(a.x - b.x, a.z - b.z);

async function fights(
  foes: { ahead: number; right: number }[],
  weapon: string | null,
  taps: number[],
  seconds: number,
  /** He is struck then (s), from there (x). */
  struck?: { at: number; x: number },
) {
  const stage = await fightStage({
    foes,
    foe: 'enemy.hollowed',
    weapon,
    fps: FPS,
    assist: true,
    health: 60,
  });
  const pictures = [];
  while (stage.t < seconds) {
    const f = Math.round(stage.t * FPS);
    for (const t of taps) {
      const a = Math.round(t * FPS);
      if (f === a) stage.input.touchAction('attackLight', true);
      if (f === a + 2) stage.input.touchAction('attackLight', false);
    }
    const before = stage.seen().find((s) => s.id === stage.me)!;
    if (struck && f === Math.round(struck.at * FPS))
      before.view.character!.struck(struck.x, 1, 0.7, 1);
    stage.step();
    const { view } = stage.seen().find((s) => s.id === stage.me)!;
    const body = view.character! as unknown as { blows?: Inside };
    // (As the renderer does, every picture.)
    view.root.updateWorldMatrix(true, true);
    const at = (n: string) => view.root.getObjectByName(n)!.getWorldPosition(new Vector3());
    const blows = body.blows;
    pictures.push({
      f,
      feet: [at('FootL'), at('FootR')],
      yaw: view.root.rotation.y,
      motion: blows?.on ? view.character!.swing?.motion : undefined,
      coming: blows?.on === true && blows.since < 0,
      front: blows?.front ?? 0,
    });
  }
  stage.dispose();
  return pictures;
}
type Picture = Awaited<ReturnType<typeof fights>>[number];

/** Each blow, from the picture it winds up in to the one it lands in. */
function blows(pictures: Picture[]): Picture[][] {
  const out: Picture[][] = [];
  let now: Picture[] = [];
  for (const p of pictures) {
    if (p.coming && (now.length === 0 || now.at(-1)!.motion === p.motion)) now.push(p);
    else {
      if (now.length > 3) out.push(now);
      now = p.coming ? [p] : [];
    }
  }
  return out;
}

beforeAll(async () => (await fightStage({ foes: [{ ahead: 2, right: 0 }] })).dispose());

describe('the feet of whoever strikes', () => {
  it.each([
    ['bare fists', null],
    ['a stick', 'item.stick'],
  ])('step in and never back between wind-up and hit, with %s', async (_, weapon) => {
    let seen = 0;
    for (const later of LATER) {
      const taps = LONG.map((t) => t + later);
      for (const blow of blows(await fights(TWO, weapon, taps, later + 6.6))) {
        const lands = blow.at(-1)!;
        const first = blow.findIndex((p) => Math.abs(p.yaw - lands.yaw) < ROUND);
        const ahead = blow
          .slice(first)
          .map(({ feet }) => feet[lands.front]!)
          .map((p) => -(p.x * Math.sin(lands.yaw) + p.z * Math.cos(lands.yaw)));
        let furthest = -Infinity;
        for (const a of ahead) {
          furthest = Math.max(furthest, a);
          expect.soft(furthest - a, `${lands.motion} landing in ${lands.f}`).toBeLessThan(BACK);
        }
        seen++;
      }
    }
    expect(seen).toBeGreaterThan(20);
  });

  it.each([-0.5, 0.5])('begin where a hit from %f left them', async (x) => {
    for (const later of [0.3, 0.6, 1, 1.6]) {
      const all = await fights([{ ahead: 1.6, right: 0 }], null, [1 + later], 1.6 + later, {
        at: 1,
        x,
      });
      const i = all.findIndex((p) => p.coming);
      expect(i).toBeGreaterThan(0);
      for (const foot of [0, 1])
        expect
          .soft(level(all[i]!.feet[foot]!, all[i - 1]!.feet[foot]!), `${later} s after it`)
          .toBeLessThan(BEGINS);
    }
  });
});
