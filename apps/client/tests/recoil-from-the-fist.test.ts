/**
 * What they do when a fist lands on them (#440). Seen on film it was small, two pictures late, and the
 * same bend straight back for every blow; and one who was still getting up out of a blow of his own took
 * it as if nothing was. Now it goes by where the fist lands and which way it travels: to the face it
 * throws the head back, to the belly they fold over it, a hook sends them across; on the second in a row
 * they go back half a step; and a blow that is done with is let go for it.
 */
import { Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

const FPS = 30;
const BONES = ['Head', 'Hips', 'FootL', 'FootR'] as const;
/** Followed for so many pictures after the one of contact. */
const FOLLOWED = 8;

interface Hit {
  motion: string;
  /** What is left of a blow of their own: its phase before this one landed. */
  own: number | null;
  /** How high their head was before it landed (m). */
  high: number;
  /** It felled them. */
  fells: boolean;
  /** By picture from contact (0) and bone: how far it is from where it was before (m, back and to the side). */
  at: Record<(typeof BONES)[number], { back: number; side: number; up: number; far: number }>[];
}

async function play(
  taps: readonly number[],
  seconds: number,
  foes: readonly { ahead: number; right: number }[] = [{ ahead: 1.3, right: 0 }],
  /** (A Hollowed has its own.) */
  health?: number,
): Promise<Hit[]> {
  const stage = await fightStage({
    fps: FPS,
    foes: [...foes],
    ...(health === undefined ? { foe: 'enemy.hollowed' } : { health }),
    weapon: null,
    assist: true,
  });
  const struck: number[] = [];
  const presenter = stage.presenter as unknown as { damaged(e: { entityId: number }): void };
  const damaged = presenter.damaged.bind(presenter);
  presenter.damaged = (e) => {
    struck.push(e.entityId);
    damaged(e);
  };
  const was = new Map<number, { bones: Vector3[]; phase: number | null }>();
  const open: { id: number; from: Vector3[]; away: Vector3; hit: Hit }[] = [];
  const hits: Hit[] = [];
  const frames = taps.map((t) => Math.round(t * FPS));
  while (stage.t < seconds) {
    const f = Math.round(stage.t * FPS);
    if (frames.includes(f)) stage.input.touchAction('attackLight', true);
    if (frames.includes(f - 2)) stage.input.touchAction('attackLight', false);
    struck.length = 0;
    stage.step();
    const seen = stage.seen();
    const me = seen.find((s) => s.id === stage.me)!.view;
    for (const s of seen) {
      const id = s.id as number;
      if (s.id === stage.me) continue;
      const { root, character } = s.view;
      character!.fallsClear(); // as `PlayerView` has every enemy of the game
      root.updateWorldMatrix(true, true);
      const bones = BONES.map((n) => root.getObjectByName(n)!.getWorldPosition(new Vector3()));
      const before = was.get(id);
      if (struck.includes(id) && before) {
        const away = root.position.clone().sub(me.root.position).setY(0).normalize();
        const motion = me.character!.swing?.motion ?? '';
        const hit: Hit = {
          motion,
          own: before.phase,
          high: before.bones[0]!.y,
          fells: s.action === 'DEFEATED',
          at: [],
        };
        hits.push(hit);
        open.push({ id, from: before.bones, away, hit });
      }
      for (const o of open) {
        if (o.id !== id || o.hit.at.length > FOLLOWED) continue;
        const at = {} as Hit['at'][number];
        BONES.forEach((n, i) => {
          const d = bones[i]!.clone().sub(o.from[i]!);
          const side = d.x * o.away.z - d.z * o.away.x;
          at[n] = { back: d.dot(o.away), side, up: d.y, far: d.length() };
        });
        o.hit.at.push(at);
      }
      was.set(id, { bones, phase: character!.swing?.phase ?? null });
    }
  }
  stage.dispose();
  return hits;
}

describe('struck by a fist', () => {
  let chain: Hit[] = [];
  let apart: Hit[] = [];
  beforeAll(async () => {
    chain = await play([0.3, 0.65, 1], 2);
    apart = await play([0.3, 1.2], 2);
  });

  it('they move in the very picture of it, and are on the way in the next', () => {
    expect(chain.length).toBeGreaterThan(2);
    for (const { motion, at } of [chain[0]!, chain[1]!, chain[2]!]) {
      expect(at[0]!.Head.far, `${motion}: head, picture of contact`).toBeGreaterThan(0.015);
      expect(at[1]!.Head.far, `${motion}: head, the next`).toBeGreaterThan(0.13);
      expect(at[2]!.Head.far, `${motion}: head, the one after`).toBeGreaterThan(0.24);
    }
  });

  it('straight back by a straight, across by a hook', () => {
    const [straight, hook] = chain;
    expect([straight!.motion, hook!.motion]).toEqual(['straight', 'hook']);
    expect(Math.abs(straight!.at[5]!.Head.side)).toBeLessThan(0.1);
    expect(straight!.at[5]!.Head.back).toBeGreaterThan(0.3);
    expect(Math.abs(hook!.at[5]!.Head.side)).toBeGreaterThan(0.3);
  });

  it('to the face the head goes, to the belly the hips do, one straight after another', () => {
    const [face, belly] = apart;
    expect(face!.at[4]!.Head.back - face!.at[4]!.Hips.back).toBeGreaterThan(0.12);
    expect(belly!.at[4]!.Hips.back - belly!.at[4]!.Head.back).toBeGreaterThan(0.12);
  });

  it('on the second they go back half a step', () => {
    const step = (h: Hit) =>
      Math.max(
        ...h.at.flatMap((a) => [
          Math.hypot(a.FootL.back, a.FootL.side),
          Math.hypot(a.FootR.back, a.FootR.side),
        ]),
      );
    expect(step(apart[1]!)).toBeGreaterThan(0.35);
  });

  it('out of what is left of a blow of their own as well', async () => {
    const foes = [
      { ahead: 1.6, right: 0 },
      { ahead: 1.8, right: 1.2 },
    ];
    const hits = [
      ...(await play([0.62, 1.02, 1.42, 2.22, 3.02, 3.34, 3.74], 4.2, foes)),
      ...(await play([0.4, 1.2, 1.6, 2.4, 2.8, 3.12, 3.44, 3.84], 4.2, foes)),
    ].filter((h) => h.own !== null && h.own >= 1.05 && h.at.length > 4);
    expect(hits.length, 'so many struck in one').toBeGreaterThan(1);
    for (const { motion, own, at } of hits) {
      const far = Math.max(...at.slice(0, 5).map((a) => Math.max(a.Head.far, a.Hips.far)));
      expect.soft(far, `${motion} at ${own!.toFixed(2)} of theirs`).toBeGreaterThan(0.15);
    }
  }, 20_000);

  it('the one that fells them they fall from, in one go', async () => {
    for (const health of [5, 15]) {
      const last = (await play([0.3, 0.65, 1, 1.5, 1.85], 3, undefined, health)).at(-1)!;
      const step = last.at.slice(1).map((a, i) => {
        const was = last.at[i]!.Head;
        return Math.hypot(a.Head.back - was.back, a.Head.side - was.side, a.Head.up - was.up);
      });
      // (They gave way, stood for the pause of the hit, and only then went down.)
      for (let i = 1; i + 1 < step.length; i++) {
        const two = step[i]! + step[i + 1]!;
        expect
          .soft(two, `${health} health, ${last.motion}, pictures ${i + 1}, ${i + 2}`)
          .toBeGreaterThan(0.1);
      }
    }
  });

  it('the one who is bent double as it lands goes on down, and does not get up for it first', async () => {
    const felled = [
      ...(await play(
        [
          0.34, 0.74, 1.74, 2.14, 2.54, 2.94, 4.24, 5.04, 6.34, 6.74, 7.54, 8.54, 8.94, 9.34, 9.74,
          10.74, 11.14,
        ],
        12.0,
        [
          { ahead: 1.6, right: 0 },
          { ahead: 1.8, right: 1.2 },
        ],
      )),
      ...(await play(
        [
          0.65, 1.65, 2.05, 2.37, 2.77, 3.09, 4.09, 4.41, 4.81, 5.21, 5.53, 5.85, 6.85, 7.65, 8.45,
          8.85, 9.65, 10.65, 11.05, 11.370000000000001,
        ],
        12.0,
        [
          { ahead: 1.6, right: 0 },
          { ahead: 1.8, right: 1.2 },
        ],
      )),
      ...(await play(
        [0.33, 0.73, 2.03, 2.43, 3.23, 4.03, 4.35, 5.35, 5.75, 6.15, 6.55, 6.95, 8.25, 8.65],
        9.5,
        [
          { ahead: 1.6, right: 0 },
          { ahead: 1.8, right: 1.2 },
        ],
      )),
      // (One against one: here they fell past whoever struck them.)
      ...(await play([0.4, 0.72, 1.04, 2.2, 2.52, 2.84, 3.6, 3.95, 4.3, 5, 5.35, 5.7], 7, [
        { ahead: 1.6, right: 0 },
      ])),
      ...(await play([0.5, 0.82, 1.14, 2.3, 2.62, 2.94, 3.7, 4.05, 4.4, 5.1, 5.45, 5.8], 7, [
        { ahead: 1.6, right: 0 },
      ])),
    ].filter((h) => h.fells && h.high < 1.36);
    expect(felled.length, 'so many felled bent double').toBeGreaterThan(2);
    for (const { motion, high, at } of felled) {
      const up = Math.max(...at.map((a) => a.Head.up));
      expect.soft(up, `${motion}, from ${high.toFixed(2)} m`).toBeLessThan(0.06);
      expect.soft(at[FOLLOWED]!.Head.up, `${motion}, down`).toBeLessThan(-0.35);
      // (Past whoever struck them they lay hidden behind that one.)
      expect
        .soft(at[FOLLOWED]!.Head.back, `${motion}, not towards the player`)
        .toBeGreaterThan(-0.15);
    }
  }, 30_000);
});
