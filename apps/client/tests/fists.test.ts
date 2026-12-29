/**
 * Blows of the fist, empty or with a rock in it (#310). In the owner's words it "looked like I was
 * just pointing my flashlight at the zombie until it died": both arms went out half bent and stayed
 * there, and nobody was touched. So: the knuckles are on the skin in the picture that shows the hit,
 * the arm is in again right after it, and the hand with the light stays at the body.
 */
import { BODY_FRAMES, DEFAULT_APPEARANCE } from '@fch/protocol';
import { type Object3D, PropertyBinding, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';
import { fromSkin } from './fixtures/skin-depth';

/** The knuckles, from the skin of whom they hit, in the picture that shows it (m). */
const ON_SKIN = 0.05;
/** It is this far off the spot again (m) after no longer than this (s): any longer, and it pushes. */
const OFF_THEM = 0.06;
const LIES = 0.1;
/**
 * Walked past or run into, in all but one hit in ten the knuckles are this near as it shows (m), and
 * never further off than that. The arm went by itself on the walk, and was up to 0.72 short.
 */
const NEAR = 0.1;
const FAR = 0.2;
/**
 * But for one who runs away from them and still hits, at the very edge of the rules' reach (their
 * middles further apart than EDGE): the fist only gets there if the blow pulls them back to the
 * enemy, and whoever steers away walks away (#310). Filmed at 1.71 m, it ends 0.32 short.
 */
const EDGE = 1.6;
const FAR_AT_THE_EDGE = 0.35;
/** The upper arm goes no further round than this in a 60th of a second (degrees). */
const ARM = 36;
/** The elbow of the hand with the light is no further than this from the middle of the body (m). */
const ELBOW = 0.36;

const CASES = BODY_FRAMES.flatMap((frame) =>
  [null, 'item.rock'].flatMap((weapon) =>
    [['attackLight', [0.3, 0.6, 0.9, 1.2, 1.5]] as const, ['attackHeavy', [0.3]] as const].flatMap(
      ([button, taps]) => [0.85, 1.15].map((ahead) => ({ frame, weapon, button, taps, ahead })),
    ),
  ),
);

async function play(c: (typeof CASES)[number], fps: number) {
  const stage = await fightStage({
    weapon: c.weapon,
    health: 35,
    fps,
    foes: [{ ahead: c.ahead, right: 0 }],
    appearance: { ...DEFAULT_APPEARANCE, bodyFrame: c.frame },
  });
  const hits: { skin: number; lies: number; motion: string }[] = [];
  const top = { arm: 0, elbow: 0, where: '' };
  let landed = false;
  let blow = '';
  let counting = false;
  const spot = new Vector3();
  const [a, b, was, tip] = [new Vector3(), new Vector3(), new Vector3(), new Vector3()];
  for (let f = 0; f < 2.6 * fps; f++) {
    const now = (t: number) => Math.round(t * fps) === f;
    if (c.taps.some(now)) stage.input.touchAction(c.button, true);
    if (c.taps.some((t) => now(t + 0.07))) stage.input.touchAction(c.button, false);
    stage.step();
    const seen = stage.seen();
    const me = seen.find((s) => s.id === stage.me)!;
    const them = seen.find((s) => s.id !== stage.me)!;
    const view = me.view.character!;
    const place = (n: string, out: Vector3) =>
      me.view.root.getObjectByName(PropertyBinding.sanitizeNodeName(n))!.getWorldPosition(out);
    place('UpperArm.R', a);
    place('LowerArm.R', b);
    me.view.root.worldToLocal(a);
    me.view.root.worldToLocal(b).sub(a).normalize();
    const striking = view.fromItsFeet && view.swing !== null;
    if (striking && was.lengthSq() > 0) {
      const by = ((b.angleTo(was) * 180) / Math.PI) * (fps / 60);
      if (by > top.arm)
        Object.assign(top, {
          arm: by,
          where: `${view.swing!.motion} ${view.swing!.phase.toFixed(2)}`,
        });
    }
    was.copy(b);
    if (striking) {
      me.view.root.worldToLocal(place('LowerArm.L', a));
      me.view.root.worldToLocal(place('Chest', b));
      top.elbow = Math.max(top.elbow, Math.hypot(a.x - b.x, a.z - b.z));
    }
    const lands = (view as unknown as { swings: { landed: boolean } }).swings.landed;
    if (lands && view.swing && (!landed || blow !== view.swing?.motion)) {
      view.weaponAt(1, tip);
      hits.push({
        skin: fromSkin(tip, them.view.character!.body),
        lies: 0,
        motion: view.swing!.motion,
      });
      counting = true;
    }
    landed = lands;
    blow = view.swing?.motion ?? '';
    view.weaponAt(1, tip);
    if (counting && hits.at(-1)!.lies === 0) spot.copy(tip);
    if (counting && tip.distanceTo(spot) < OFF_THEM) hits.at(-1)!.lies++;
    else counting = false;
  }
  stage.dispose();
  return { hits, top };
}

/** Walks on `way` (rad from straight at them) and strikes: how far off its hits the knuckles are. */
async function passes(
  ahead: number,
  way: number,
  taps: readonly number[],
  look?: (me: Object3D, picture: number) => void,
) {
  const fps = 30;
  const stage = await fightStage({
    foe: 'enemy.hollowed',
    foes: [{ ahead, right: 0 }],
    weapon: null,
    assist: true,
    fps,
  });
  const presenter = stage.presenter as unknown as {
    damaged(e: { sourceId?: unknown }): void;
    flashAt(...rest: unknown[]): void;
  };
  const { damaged, flashAt } = presenter;
  let mine = false;
  let shows = false;
  presenter.damaged = (e) => {
    mine = e.sourceId === stage.me;
    damaged.call(presenter, e);
    mine = false;
  };
  presenter.flashAt = (...rest) => {
    shows ||= mine;
    flashAt.apply(presenter, rest);
  };
  const off: { skin: number; edge: boolean }[] = [];
  const stood = new Vector3();
  const tip = new Vector3();
  const last = new Vector3();
  for (let f = -fps; f < 2 * fps; f++) {
    // (The first press brings the enemy.)
    if (f === -fps) stage.input.touchAction('jump', true);
    if (f === 2 - fps) stage.input.touchAction('jump', false);
    for (const t of taps) {
      if (Math.round(t * fps) === f) stage.input.touchAction('attackLight', true);
      if (Math.round(t * fps) + 2 === f) stage.input.touchAction('attackLight', false);
    }
    const walks = f >= 0.3 * fps;
    stage.input.setTouchMove(walks ? Math.sin(way) : 0, walks ? Math.cos(way) : 0, false);
    stage.step();
    const seen = stage.seen();
    seen.find((s) => s.id === stage.me)!.view.character!.weaponAt(1, tip);
    const them = seen.find((s) => s.id !== stage.me);
    look?.(seen.find((s) => s.id === stage.me)!.view.root, f);
    const { position } = seen.find((s) => s.id === stage.me)!.view.root;
    const from = them?.view.root.position ?? position;
    const gap = position.distanceTo(from);
    const runs = gap > stood.distanceTo(from);
    if (shows && them) {
      const { body } = them.view.character!;
      const skin = Math.min(fromSkin(tip, body), fromSkin(last, body));
      off.push({ skin, edge: gap > EDGE && runs });
    }
    stood.copy(position);
    shows = false;
    last.copy(tip);
  }
  stage.dispose();
  return off;
}

describe('a blow of the fist', () => {
  it.each(CASES)('$button with $weapon at $ahead m, $frame', async (c) => {
    for (const fps of [30, 60]) {
      const { hits, top } = await play(c, fps);
      expect(hits.length, 'hits').toBe(c.button === 'attackHeavy' ? 1 : c.weapon ? 3 : 4);
      for (const [i, h] of hits.entries()) {
        const what = `${fps}/s, ${h.motion}, hit ${i + 1}`;
        expect.soft(h.skin, `${what}: metres from the skin`).toBeLessThan(ON_SKIN);
        expect.soft(h.lies, `${what}: pictures on them`).toBeLessThanOrEqual(LIES * fps + 1e-6);
      }
      expect.soft(top.arm, `${fps}/s, the arm, ${top.where}`).toBeLessThan(ARM);
      expect.soft(top.elbow, `${fps}/s, the other elbow`).toBeLessThan(ELBOW);
    }
  });

  describe('on the walk', () => {
    const off: number[] = [];
    let atTheEdge = 0;
    it.each([-0.9, -0.5, 0, 0.5, 0.9])('reaches whom it hits, walking %s round', async (way) => {
      const here: Awaited<ReturnType<typeof passes>> = [];
      for (const ahead of [2.6, 1.7, 1.2])
        for (const first of [0.5, 0.65, 0.8])
          here.push(...(await passes(ahead, way, [first, first + 0.35, first + 0.75])));
      expect(here.length).toBeGreaterThan(8);
      for (const { skin, edge } of here) {
        expect(skin).toBeLessThan(edge ? FAR_AT_THE_EDGE : FAR);
        if (skin > FAR) atTheEdge++;
      }
      off.push(...here.map((h) => h.skin));
    });

    // The blow took the way back for the way in, planted the feet and went 46 cm back to them. (It may lean in.)
    it('does not pull whoever walks away from them back', async () => {
      const hips = new Vector3();
      for (const ahead of [0.9, 1.5])
        for (const first of [0.5, 0.65]) {
          let furthest = -Infinity;
          await passes(ahead, Math.PI, [first, first + 0.35, first + 0.75], (me, f) => {
            if (f < 0.4 * 30) return;
            me.getObjectByName('Hips')!.getWorldPosition(hips);
            furthest = Math.max(furthest, hips.z);
            expect(furthest - hips.z, `picture ${f}, metres back`).toBeLessThan(0.15);
          });
          expect(furthest).toBeGreaterThan(2);
        }
    });

    it('is on them, or all but, in nine hits of ten', () => {
      expect(off.length).toBeGreaterThan(50);
      expect(atTheEdge, 'the exception stays one').toBeLessThanOrEqual(1);
      expect(off.filter((d) => d > NEAR).length / off.length).toBeLessThan(0.1);
    });
  });
});
