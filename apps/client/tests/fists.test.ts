/**
 * Blows of the fist, empty or with a rock in it (#310). In the owner's words it "looked like I was
 * just pointing my flashlight at the zombie until it died": both arms went out half bent and stayed
 * there, and nobody was touched. So: the knuckles are on the skin in the picture that shows the hit,
 * the arm is in again right after it, and the hand with the light stays at the body.
 */
import { BODY_FRAMES, DEFAULT_APPEARANCE } from '@fch/protocol';
import { PropertyBinding, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';
import { fromSkin } from './fixtures/skin-depth';

/** The knuckles, from the skin of whom they hit, in the picture that shows it (m). */
const ON_SKIN = 0.05;
/** It is this far off the spot again (m) after no longer than this (s): any longer, and it pushes. */
const OFF_THEM = 0.06;
const LIES = 0.1;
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
});
