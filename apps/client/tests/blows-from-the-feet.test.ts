import { PropertyBinding, Quaternion, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

/*
 * A blow is one motion from the feet (#310, a review of the films: the stick went from full reach to
 * behind the shoulder in one picture, and the trunk whipped round over glued feet). Whatever a blow
 * follows, no stick, arm or trunk goes further in a 60th of a second than a person's, and the
 * contact is a picture of its own at any frame rate.
 */

/** The stick's end, from the body (m); the upper arm (degrees); both in a 60th of a second. */
const TIP = 0.5;
const ARM = 24;
/** The chest against the feet it stands on (degrees). */
const TWIST = 60;
/** From the stick to the line of the spine as it lands (m): on the skin, not in the air. */
const SPINE = 0.2;

interface Scene {
  foes: { ahead: number; right: number }[];
  taps: number[];
  seconds: number;
  /** The stick pushed ahead between these seconds. */
  walks?: [number, number];
  dodges?: number[];
}

const at = (ahead: number, right = 0) => ({ ahead, right });
const CHAIN = [0.3, 0.7, 1.1];
const SCENES: Record<string, Scene> = {
  'a chain of three': { foes: [at(1.6)], taps: CHAIN, seconds: 2.6 },
  'at arm’s length': { foes: [at(1)], taps: CHAIN, seconds: 2.6 },
  'a lunge': { foes: [at(2.4)], taps: CHAIN, seconds: 2.6 },
  'a blow, a pause, a blow': { foes: [at(1.6)], taps: [0.3, 1.9], seconds: 3 },
  'at nothing, and on and on': { foes: [at(6)], taps: [...CHAIN, 1.5, 1.9], seconds: 2.8 },
  'between two of them': {
    foes: [at(1.5, -0.5), at(1.5, 0.9)],
    taps: [0.3, 0.6, 0.9, 1.2, 1.6, 2],
    seconds: 2.8,
  },
  'on the walk': { foes: [at(6)], taps: [1, 1.4, 1.8], seconds: 2.8, walks: [0.2, 3] },
  'out of a dodge': { foes: [at(2.4)], taps: [0.3, 1.5, 1.9], dodges: [0.8], seconds: 2.6 },
};

const p = new Vector3();
const q = new Vector3();

async function play(scene: Scene, fps: number) {
  const stage = await fightStage({ foes: scene.foes, fps });
  const worst = { tip: 0, arm: 0, twist: 0 };
  const landed: { spine: number; pictures: number }[] = [];
  let before: { tip: Vector3; arm: Vector3; phase: number } | null = null;
  const now = (t: number, f: number) => Math.round(t * fps) === f;
  const face = new Quaternion();
  for (let f = 0; f < scene.seconds * fps; f++) {
    for (const [name, times] of [
      ['attackLight', scene.taps],
      ['dodge', scene.dodges ?? []],
    ] as const) {
      if (times.some((t) => now(t, f))) stage.input.touchAction(name, true);
      if (times.some((t) => now(t + 0.07, f))) stage.input.touchAction(name, false);
    }
    if (scene.walks) {
      const [from, to] = scene.walks;
      const walks = f / fps >= from && f / fps < to;
      stage.input.setTouchMove(0, walks ? 0.6 : 0, false);
    }
    stage.step();
    const seen = stage.seen();
    const me = seen.find((s) => s.id === stage.me)!;
    const { root, character } = me.view;
    const bone = (n: string) => root.getObjectByName(PropertyBinding.sanitizeNodeName(n))!;
    const place = (n: string, out = new Vector3()) => bone(n).getWorldPosition(out);
    const own = (v: Vector3) => v.applyQuaternion(root.getWorldQuaternion(face).invert());
    const tip = new Vector3();
    character!.weaponAt(1, tip);
    const spot = tip.clone();
    own(tip.sub(root.position));
    const arm = own(place('LowerArm.R').sub(place('UpperArm.R', p)));
    const swing = character!.swing;
    const phase = swing?.phase ?? 9;
    // (A dodge has its own limits.)
    if (before && me.action !== 'DODGE') {
      worst.tip = Math.max(worst.tip, (tip.distanceTo(before.tip) * fps) / 60);
      worst.arm = Math.max(worst.arm, (((arm.angleTo(before.arm) * 180) / Math.PI) * fps) / 60);
    }
    if (swing && !scene.walks && me.action === 'LIGHT_ATTACK') {
      const across = place('UpperArm.R').sub(place('UpperArm.L', p));
      const chest = Math.atan2(across.z, across.x);
      let feet = 0;
      for (const side of ['L', 'R']) {
        bone(`Foot.${side}`).getWorldQuaternion(face);
        const toe = q.set(0, 1, 0).applyQuaternion(face);
        feet += Math.atan2(toe.x, -toe.z) / 2;
      }
      const by = Math.atan2(Math.sin(chest - feet), Math.cos(chest - feet));
      worst.twist = Math.max(worst.twist, (Math.abs(by) * 180) / Math.PI);
    }
    if (phase === 1 && (before?.phase ?? 9) < 1 && seen.length > 1) {
      const fist = new Vector3();
      character!.weaponAt(0, fist);
      let spine = Infinity;
      for (const foe of seen) {
        if (foe === me) continue;
        const low = foe.view.root.getObjectByName('Hips')!.getWorldPosition(new Vector3());
        const high = foe.view.root.getObjectByName('Head')!.getWorldPosition(new Vector3());
        for (let i = 0; i <= 20; i++) {
          p.copy(fist).lerp(spot, i / 20);
          q.copy(high).sub(low);
          const u = Math.max(0, Math.min(1, p.clone().sub(low).dot(q) / q.lengthSq()));
          spine = Math.min(spine, p.distanceTo(q.multiplyScalar(u).add(low)));
        }
      }
      landed.push({ spine, pictures: 1 });
    } else if (phase === 1 && landed.length) landed.at(-1)!.pictures++;
    before = { tip, arm, phase };
  }
  stage.dispose();
  return { worst, landed };
}

describe('a blow is one motion from the feet', () => {
  for (const [name, scene] of Object.entries(SCENES))
    it(name, async () => {
      const { worst } = await play(scene, 60);
      expect(worst.tip).toBeLessThan(TIP);
      expect(worst.arm).toBeLessThan(ARM);
      expect(worst.twist).toBeLessThan(TWIST);
    });

  for (const fps of [20, 24, 30, 60])
    it(`is on the skin in a picture of its own at ${fps} a second`, async () => {
      const { landed } = await play(SCENES['a chain of three']!, fps);
      expect(landed).toHaveLength(3);
      for (const blow of landed) {
        expect(blow.spine).toBeLessThan(SPINE);
        expect(blow.pictures).toBeGreaterThanOrEqual(2);
      }
    });
});
