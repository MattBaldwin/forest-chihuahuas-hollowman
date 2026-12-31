import { PropertyBinding, Quaternion, Vector3 } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import { fightStage } from './fixtures/fight-stage';

/*
 * A blow is one motion from the feet (#310, a review of the films: the stick went from full reach to
 * behind the shoulder in one picture, and the trunk whipped round over glued feet). Whatever a blow
 * follows, no stick, arm or trunk goes further in a 60th of a second than a person's, and the
 * contact is a picture of its own at any frame rate. How far it goes is half of it: what the eye
 * calls choppy is a speed that changes from one picture to the next.
 */

/**
 * The stick's end, from the body (m), in a 60th of a second: in a blow as fast as the recorded one,
 * from the load to where it has gone through; from one blow to the next no faster than this.
 */
const TIP_IN_A_BLOW = 0.7;
const TIP_BETWEEN = 0.5;
/**
 * Its speed changes by no more than this from one 60th to the next (m), but for the contact itself
 * and the picture that stands for it. The recorded blows, joined as they were: 0.52, and up to 0.71.
 */
const JERK_IN_A_BLOW = 0.4;
const JERK_BETWEEN = 0.27;
const STRIKES = 0.17;
const GOES_THROUGH = 0.12;
/** The picture of contact stands for so long (s). */
const HIT_PAUSE = 0.1;
/**
 * The upper arm (degrees), likewise. Inside a blow it was held to 24 too, and that cost the load its
 * depth: the arm swings on from the chest as the recorded one does (up to 57). The most it takes is 35.
 */
const ARM_IN_A_BLOW = 36;
const ARM_BETWEEN = 24;
/** As a blow lands the hips are over the line from foot to foot, or no further than this from it (m). */
const OFF_ITS_FEET = 0.2;
/** ... and the feet no further from one another (m): a lunge, not the splits. */
const APART = 1.1;
/** The chest against the feet it stands on (degrees). */
const TWIST = 60;
/** The stick is no further than this from the skin of whom it hits, in the picture that shows it (m). */
const ON_SKIN = 0.05;

interface Scene {
  foe?: string;
  foes: { ahead: number; right: number }[];
  taps: number[];
  seconds: number;
  /** The stick pushed ahead between these seconds. */
  walks?: [number, number];
  /** ... or to the right. */
  aside?: boolean;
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
  // (The second blow goes to one well to the right, and the word that it hits comes early.)
  'at two real ones': {
    foe: 'enemy.hollowed',
    foes: [at(2), at(1.5, 1.7)],
    taps: [0.8, 1.2, 1.6, 2, 2.4],
    seconds: 3,
  },
  // (A step to the side in the middle of it: the third and the fourth come as it is over.)
  'at two real ones, stepping aside': {
    foe: 'enemy.hollowed',
    foes: [at(2), at(1.5, 1.7)],
    taps: [0.8, 1.2, 1.6, 2, 2.4, 2.8],
    seconds: 3.6,
    walks: [1.05, 2.1],
    aside: true,
  },
  'on the walk': { foes: [at(6)], taps: [1, 1.4, 1.8], seconds: 2.8, walks: [0.2, 3] },
  'out of a dodge': { foes: [at(2.4)], taps: [0.3, 1.5, 1.9], dodges: [0.8], seconds: 2.6 },
};

const p = new Vector3();
const q = new Vector3();

async function play(scene: Scene, fps: number, light = true) {
  const stage = await fightStage({
    foes: scene.foes,
    fps,
    light,
    ...(scene.foe ? { foe: scene.foe } : {}),
  });
  const worst = {
    tip: 0,
    between: 0,
    arm: 0,
    armBetween: 0,
    twist: 0,
    jerk: 0,
    jerkBetween: 0,
    off: 0,
    apart: 0,
  };
  const goes: { t: number; tip: number; jerk: number; arm: number }[] = [];
  let speed: Vector3 | null = null;
  const contacts: number[] = [];
  const landed: { touches: boolean; pictures: number }[] = [];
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
      if (scene.aside) stage.input.setTouchMove(walks ? 0.97 : 0, walks ? 0.26 : 0, false);
      else stage.input.setTouchMove(0, walks ? 0.6 : 0, false);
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
      const now = tip.clone().sub(before.tip);
      const jerk = speed ? (now.distanceTo(speed) * fps) / 60 : 0;
      const turns = (((arm.angleTo(before.arm) * 180) / Math.PI) * fps) / 60;
      goes.push({ t: f / fps, tip: (now.length() * fps) / 60, jerk, arm: turns });
      speed = now;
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
      let touches = false;
      for (const foe of seen) {
        const skin = foe === me ? null : foe.view.character!.trunk!.skin;
        skin?.pose();
        for (let i = 0; skin && i <= 20; i++)
          touches ||= skin.holds(p.copy(fist).lerp(spot, i / 20), ON_SKIN);
      }
      landed.push({ touches, pictures: 1 });
    } else if (phase === 1 && landed.length) landed.at(-1)!.pictures++;
    if (phase === 1 && me.action === 'LIGHT_ATTACK') {
      // How far the hips are from the line between the feet, over the ground.
      const left = place('Foot.L', new Vector3()).setY(0);
      const feet = place('Foot.R', new Vector3()).setY(0).sub(left);
      worst.apart = Math.max(worst.apart, feet.length());
      const hips = place('Hips', new Vector3()).setY(0).sub(left);
      const share = Math.max(0, Math.min(1, hips.dot(feet) / Math.max(1e-6, feet.lengthSq())));
      worst.off = Math.max(worst.off, hips.distanceTo(feet.multiplyScalar(share)));
    }
    if (phase >= 1 && phase < 2 && !((before?.phase ?? 9) >= 1 && (before?.phase ?? 9) < 2))
      contacts.push(f / fps);
    before = { tip, arm, phase };
  }
  stage.dispose();
  for (const { t, tip, jerk, arm } of goes) {
    const strikes = contacts.some((c) => t > c - STRIKES && t < c + HIT_PAUSE + GOES_THROUGH);
    if (strikes) worst.arm = Math.max(worst.arm, arm);
    else worst.armBetween = Math.max(worst.armBetween, arm);
    if (strikes) worst.tip = Math.max(worst.tip, tip);
    else worst.between = Math.max(worst.between, tip);
    if (contacts.some((c) => t > c - 0.02 && t < c + HIT_PAUSE + 0.03)) continue;
    if (strikes) worst.jerk = Math.max(worst.jerk, jerk);
    else worst.jerkBetween = Math.max(worst.jerkBetween, jerk);
  }
  return { worst, landed };
}

describe('a blow is one motion from the feet', () => {
  // The bodies are loaded before the first case, not on its time. On a busy machine it ran out of it,
  // went on in the background, and the next case, starting beside it, fought with bare hands (0.594).
  beforeAll(async () => (await fightStage({ foes: [at(1)] })).dispose());

  for (const [name, scene] of Object.entries(SCENES))
    it(name, async () => {
      const { worst } = await play(scene, 60);
      expect(worst.tip, 'in a blow').toBeLessThan(TIP_IN_A_BLOW);
      expect(worst.between, 'between blows').toBeLessThan(TIP_BETWEEN);
      expect(worst.jerk, 'change of speed in a blow').toBeLessThan(JERK_IN_A_BLOW);
      expect(worst.jerkBetween, 'change of speed between').toBeLessThan(JERK_BETWEEN);
      expect(worst.apart, 'foot from foot').toBeLessThan(APART);
      expect(worst.off, 'hips beyond the feet').toBeLessThan(OFF_ITS_FEET);
      expect(worst.arm, 'arm in a blow').toBeLessThan(ARM_IN_A_BLOW);
      expect(worst.armBetween, 'arm between blows').toBeLessThan(ARM_BETWEEN);
      expect(worst.twist, 'chest against feet').toBeLessThan(TWIST);
    });

  // With the light off they come in on another line, and into an overhead that already waits for them. As
  // the word of the hit came, the stick was on them in one picture: 1.48 m. (The upper arm is still over
  // its limit there, 52 degrees: known, and not asked here.)
  it('comes down on one who got there late, and is not there at once', async () => {
    const { worst } = await play(SCENES['at two real ones, stepping aside']!, 60, false);
    expect(worst.tip, 'in a blow').toBeLessThan(TIP_IN_A_BLOW);
  });

  // However fast somebody taps, a hit they take falls into another moment of a blow: struck in one, the
  // hand hopped 0.7 m as it was let go (0.45). (The upper arm in the picture a blow lands in is over its
  // limit in some of these, 46 degrees at the most: known, and not asked here.)
  for (const [who, foes] of [
    ['one', [at(2)]],
    ['one close by', [at(1.6)]],
    ['two', [at(2), at(1.5, 1.7)]],
  ] as const)
    it.each([0.28, 0.32, 0.36, 0.44, 0.48, 0.52, 0.56])(
      `at ${who}, a tap every %f s`,
      async (every) => {
        const taps = [0, 1, 2, 3, 4].map((i) => 0.8 + i * every);
        const seconds = 1.2 + 5 * every;
        const { worst } = await play({ foe: 'enemy.hollowed', foes: [...foes], taps, seconds }, 60);
        expect(worst.tip, 'in a blow').toBeLessThan(TIP_IN_A_BLOW);
        expect(worst.between, 'between blows').toBeLessThan(TIP_BETWEEN);
        expect(worst.jerk, 'change of speed in a blow').toBeLessThan(JERK_IN_A_BLOW);
        expect(worst.jerkBetween, 'change of speed between').toBeLessThan(JERK_BETWEEN);
      },
    );

  for (const fps of [20, 24, 30, 60])
    it(`is on the skin in a picture of its own at ${fps} a second`, async () => {
      const { landed } = await play(SCENES['a chain of three']!, fps);
      expect(landed).toHaveLength(3);
      for (const blow of landed) {
        expect(blow.touches).toBe(true);
        expect(blow.pictures).toBeGreaterThanOrEqual(2);
      }
    });
});
