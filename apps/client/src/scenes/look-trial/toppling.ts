import { MathUtils, Matrix4, type Object3D, PropertyBinding, Quaternion, Vector3 } from 'three';
import { aimBone, setWorldRotation, solveTwoBone } from '../../characters/ik';
import { layOver, type LyingArm } from './lying';
import { inSolid, underfoot } from './footing';
import { type GripFrame, gripFrame } from '../../characters/grip';

/**
 * Struck down (#326): one fall, the way the blow went, from the hit to the ground. The knees give,
 * the hips come down after them, then the shoulders, faster and faster, and it is still.
 *
 * It is worked out, not played: the trunk tips over one level axis, square to the blow, and rolls round
 * its own length one way, so neither can ever turn back. Everything else goes from where the hit found
 * it to where it comes to lie. Hit from behind it lies on its front, from before on its side, so that
 * the pack is no hump under it.
 */

/** From the hit until the hips are down, the shoulders are, and all of it is still (seconds). */
export const LANDS = { hips: 0.52, shoulders: 0.64, still: 0.76 } as const;
/** When the feet are let go of, and when the arms begin to be flung. */
const FEET_GO = 0.17;
const ARMS_GO = 0.06;
/** Hit from before it has turned its side to the ground by then, while the knees still give (seconds). */
const TURNS = [0.03, 0.48] as const;
/** The limbs lie before the shoulders are quite still: whatever moved after them looked like a second fall. */
const LIMBS_LIE = 0.59;
/** The trunk has this much left to give as it lands (a share of its way); it does so as it settles. */
const SETTLES = 0.04;
/** How far its front ends from facing the ground, when it was hit straight from before (radians). */
const ON_ITS_SIDE = 1.65;
/** How far the hips go along the blow: hit from behind, from the side, from before (metres). */
const GOES = [0.6, 0.5, 0.5] as const;
/** What of the body is how thick: the middle of a bone over the ground, on its front and on its side (metres). */
const THICK = {
  Hips: [0.115, 0.165],
  Torso: [0.13, 0.17],
  Neck: [0.1, 0.13],
  Head: [0.09, 0.085],
} as const;
/** How far it may come to lie from where the blow would have it, out of a stone's way (metres), and where to. */
const SHIFTS = [0, 0.1, 0.2, 0.3, 0.4] as const;
const EIGHTHS = 8;
/** How far off the way of the blow it may fall, where that way is closed (radians). */
const VEERS = [0, 0.45, -0.45, 0.85, -0.85] as const;
/** How thick what lies there is, and how far the flashlight goes on from the wrist (metres). */
const ROOM = 0.05;
const LAMP = 0.27;
/** A limb is as good as out of it, this deep in the round shape of a stone (metres). */
const TOUCHES = 0.02;
const KNEE = 0.065;
const ANKLE = 0.06;
/** A hand still hangs down until its wrist is this much over where it will lie (m): from there it levels out. */
const HANGS = 0.4;
const WRIST = 0.055;
/** What a fist holds reaches this far past it, and its end lies this high over the ground (m). */
const STICK = 0.61;
const TIP = 0.04;

const TRUNK = ['Hips', 'Abdomen', 'Torso', 'Neck', 'Head'] as const;
/** How long after the hips each of them goes over (seconds). */
const LATER = { Hips: 0, Abdomen: 0.03, Torso: 0.06, Neck: 0.05, Head: 0.03 } as const;

/** A level way: along the blow, where the head comes to lie, and out to the side the front looks to. */
type Way = readonly [on: number, out: number];
/** Where limbs lie: on its front, and on its side. The far one is on the side it looks to. */
const LEGS = {
  far: {
    thigh: [
      [-0.52, 0.85],
      [-0.2, 0.98],
    ],
    shin: [
      [-0.86, -0.5],
      [-0.95, -0.3],
    ],
  },
  near: {
    thigh: [
      [-0.97, -0.18],
      [-0.95, 0.3],
    ],
    shin: [
      [-0.99, 0.06],
      [-0.9, -0.42],
    ],
  },
} as const satisfies Record<string, Record<string, readonly [Way, Way]>>;
const ARMS = {
  far: {
    upper: [
      [0.3, 0.95],
      [0.1, 0.99],
    ],
    fore: [
      [0.8, 0.6],
      [0.45, 0.89],
    ],
  },
  near: {
    upper: [
      [0.12, -0.99],
      [0.8, 0.6],
    ],
    fore: [
      [0.5, -0.87],
      [0.35, 0.93],
    ],
  },
} as const satisfies Record<string, Record<string, readonly [Way, Way]>>;
/** The same where there's no room for them flung out: along the body, and bent before the chest. */
const ARMS_IN = {
  far: {
    upper: [
      [-0.85, 0.52],
      [-0.7, 0.71],
    ],
    fore: [
      [-0.98, 0.2],
      [-0.4, 0.92],
    ],
  },
  near: {
    upper: [
      [-0.85, -0.52],
      [-0.35, 0.94],
    ],
    fore: [
      [-0.98, -0.2],
      [0.2, 0.98],
    ],
  },
} as const satisfies Record<string, Record<string, readonly [Way, Way]>>;

interface Limb {
  readonly side: 1 | -1;
  readonly bones: readonly [Object3D, Object3D, Object3D];
  readonly was: readonly [Quaternion, Quaternion, Quaternion];
  /** From its root to the middle joint and to the end, as the hit found it. */
  readonly mid: Vector3;
  readonly end: Vector3;
  /** Which way the middle joint was bent. */
  readonly bend: Vector3;
  readonly long: readonly [number, number];
}

const find = (root: Object3D, name: string): Object3D => {
  const bone = root.getObjectByName(PropertyBinding.sanitizeNodeName(name));
  if (!bone) throw new Error(`No bone ${name}`);
  return bone;
};
const place = (o: Object3D) => new Vector3().setFromMatrixPosition(o.matrixWorld);
const turned = (o: Object3D) => o.getWorldQuaternion(new Quaternion());
const ahead = (t: number, from: number, to: number) =>
  MathUtils.clamp((t - from) / (to - from), 0, 1);
/** Faster and faster until it lands. */
const drops = (t: number, lands: number, from = 0) => ahead(t, from, lands) ** 2;

/** A bone that points along `y` and whose front looks towards `z`. */
function lies(y: Vector3, z: Vector3, out: Quaternion): Quaternion {
  across.crossVectors(y, z).normalize();
  return out.setFromRotationMatrix(basis.makeBasis(across, y, front.crossVectors(across, y)));
}

export class Toppling {
  /** Seconds since the hit; under 0 it stands. */
  t = -1;
  private readonly root: Object3D;
  private readonly hips: Object3D;
  private readonly trunk: readonly (readonly [(typeof TRUNK)[number], Object3D])[];
  private readonly thighs: readonly Object3D[];
  /** Where a thigh hangs from the hips, in their own space. */
  private readonly beside: Vector3[] = [];
  private readonly arms: readonly LyingArm[];
  /** Which of its hands has the flashlight: that lies level as the palm lies. */
  lamps: readonly [boolean, boolean] = [false, false];
  /** How each fist holds what it holds, the left one first. */
  private readonly grips: readonly (GripFrame | null)[];

  /** The way of the blow, and to the left of it. */
  private readonly on = new Vector3();
  private readonly left = new Vector3();
  /** The side its front ends on, 1 the left of the blow; and how far on its side it lies (0 to 1). */
  private side = 1;
  private onSide = 0;
  /** The angle of its front from the way of the blow as it lies. */
  private ends = 0;
  private readonly start = new Vector3();
  private readonly goes = new Vector3();
  private readonly begun = new Map<string, { lean: number; turn: number; rest: Quaternion }>();
  private limbs: { legs: Limb[]; arms: Limb[] } = { legs: [], arms: [] };
  private readonly kept: { bone: Object3D; at: Vector3; turn: Quaternion }[] = [];

  constructor(root: Object3D) {
    this.root = root;
    this.hips = find(root, 'Hips');
    this.trunk = TRUNK.map((name) => [name, find(root, name)] as const);
    this.thighs = ['L', 'R'].map((s) => find(root, `UpperLeg.${s}`));
    this.arms = ['L', 'R'].map((s) => [
      find(root, `UpperArm.${s}`),
      find(root, `LowerArm.${s}`),
      find(root, `Hand.${s}`),
      find(root, `Middle2.${s}`),
    ]);
    this.grips = (['L', 'R'] as const).map((s) => gripFrame(root, s));
  }

  /** The hit: from the pose it is in now. `way`: where the blow went, in the world. */
  begin(way: { x: number; z: number }, facing: Vector3): void {
    this.t = 0;
    const { on } = this;
    on.set(way.x, 0, way.z);
    if (on.lengthSq() < 1e-6) on.copy(facing).setY(0);
    on.normalize();
    this.kept.length = 0;
    this.root.traverse((bone) => {
      if ('isBone' in bone)
        this.kept.push({ bone, at: bone.position.clone(), turn: bone.quaternion.clone() });
    });
    this.drawnIn = false;
    this.falls(on, facing);
    this.findsRoom(facing);
  }

  /**
   * It asks what stands where it would come to lie: with a hand, its head or a foot in a stone or a
   * log it goes down a little further on (up to 40 cm), or a little off the way of the blow, or with
   * its arms drawn in. All of that is settled at the hit, and only drawn: where the rules have it
   * lying is another matter.
   */
  private findsRoom(facing: Vector3): void {
    const { on, goes, start } = this;
    if (!inSolid(start.x + goes.x, start.z + goes.z, 1.7)) return;
    const blow = on.clone();
    const best = { deep: Infinity, off: 0, x: 0, z: 0, drawn: false };
    const settle = (off: number, drawn: boolean) => {
      this.stands();
      on.copy(blow).applyAxisAngle(UP, off);
      this.drawnIn = drawn;
      this.falls(on, facing);
    };
    search: for (const off of VEERS)
      for (const drawn of [false, true]) {
        settle(off, drawn);
        this.t = LANDS.still;
        this.pose();
        this.spots();
        // (Further on it lies the same way: the places are moved, not the body.)
        for (const far of SHIFTS)
          for (let i = 0; i < (far ? EIGHTHS : 1); i++) {
            const a = (i / EIGHTHS) * 2 * Math.PI;
            const [x, z] = [far * Math.cos(a), far * Math.sin(a)];
            let deep = 0;
            for (const p of this.lain) deep = Math.max(deep, inSolid(p.x + x, p.z + z, ROOM));
            if (deep < best.deep - 0.01) Object.assign(best, { deep, off, x, z, drawn });
            if (deep <= TOUCHES) break search;
          }
      }
    settle(best.off, best.drawn);
    goes.x += best.x;
    goes.z += best.z;
    this.t = 0;
  }
  /** Its arms lie along its body, not flung out. */
  private drawnIn = false;

  /** Back to the pose the hit found it in. */
  private stands(): void {
    for (const { bone, at, turn } of this.kept) {
      bone.position.copy(at);
      bone.quaternion.copy(turn);
    }
    this.root.updateMatrixWorld(true);
  }

  /** Where all of it lies that could be in something. */
  private readonly lain: Vector3[] = [];
  private spots(): void {
    const { lain } = this;
    lain.length = 0;
    for (const [, bone] of this.trunk) lain.push(place(bone));
    // (The crown, past the joint of the head.)
    lain.push(new Vector3(0, 0.2, 0).applyMatrix4(this.trunk.at(-1)![1].matrixWorld));
    for (const { bones } of [...this.limbs.legs, ...this.limbs.arms]) {
      lain.push(...bones.map(place));
      up.setFromMatrixColumn(bones[2].matrixWorld, 1).normalize();
      lain.push(place(bones[2]).addScaledVector(up, 0.15));
    }
    // The flashlight goes on out of the left fist, to either side of it.
    const fist = this.limbs.arms[0]!.bones[2];
    up.setFromMatrixColumn(fist.matrixWorld, 0).setY(0).normalize();
    for (const by of [-LAMP, LAMP]) lain.push(place(fist).addScaledVector(up, by));
  }

  /** The fall that goes along `on`, from the pose the hit found it in. */
  private falls(on: Vector3, facing: Vector3): void {
    const { left } = this;
    left.crossVectors(UP, on);
    const from = Math.atan2(facing.dot(left), facing.dot(on));
    this.side = from < 0 ? -1 : 1;
    this.onSide = MathUtils.smoothstep(Math.abs(from), 0.5, Math.PI);
    this.ends = this.side * this.onSide * ON_ITS_SIDE;
    this.start.copy(place(this.hips));
    const half = Math.abs(from) / (Math.PI / 2);
    this.goes
      .copy(on)
      .multiplyScalar(
        half < 1
          ? MathUtils.lerp(GOES[0], GOES[1], half)
          : MathUtils.lerp(GOES[1], GOES[2], half - 1),
      );
    const own = turned(this.hips).invert();
    this.beside.splice(
      0,
      2,
      ...this.thighs.map((t) => place(t).sub(this.start).applyQuaternion(own)),
    );
    for (const [name, bone] of this.trunk) {
      const turn = turned(bone);
      up.set(0, 1, 0).applyQuaternion(turn);
      const lean = Math.atan2(up.dot(on), up.y);
      turn.premultiply(spin.setFromAxisAngle(left, -lean));
      look.set(0, 0, 1).applyQuaternion(turn);
      // (Turned past what the body can: it is the same way round, the short way.)
      const at = Math.atan2(look.dot(left), look.dot(on));
      const round = from + Math.atan2(Math.sin(at - from), Math.cos(at - from));
      const upright = lies(UP, way3.copy(on).applyAxisAngle(UP, round), new Quaternion()).invert();
      this.begun.set(name, { lean, turn: round, rest: turn.clone().premultiply(upright) });
    }
    const limb = (names: readonly string[], side: 1 | -1): Limb => {
      const bones = names.map((n) => find(this.root, n)) as [Object3D, Object3D, Object3D];
      const [a, b, c] = bones.map(place) as [Vector3, Vector3, Vector3];
      const mid = b.clone().sub(a);
      const end = c.clone().sub(a);
      const bend = mid.clone().addScaledVector(end, -mid.dot(end) / end.lengthSq());
      if (bend.lengthSq() < 1e-4) bend.copy(facing).setY(0);
      return {
        side,
        bones,
        was: bones.map(turned) as [Quaternion, Quaternion, Quaternion],
        mid,
        end,
        bend: bend.normalize(),
        long: [a.distanceTo(b), b.distanceTo(c)],
      };
    };
    const both = (names: (s: string) => string[]) =>
      [limb(names('L'), 1), limb(names('R'), -1)] as Limb[];
    this.limbs = {
      legs: both((s) => [`UpperLeg.${s}`, `LowerLeg.${s}`, `Foot.${s}`]),
      arms: both((s) => [`UpperArm.${s}`, `LowerArm.${s}`, `Hand.${s}`]),
    };
    this.feet = this.limbs.legs.map((l) => place(l.bones[2]));
  }
  private feet: Vector3[] = [];

  /** Which way its head lies, in the world: it gets up from there. */
  get heading(): Vector3 {
    return this.on;
  }

  /** Bends the body to where it is `t` seconds after the hit. */
  pose(): void {
    const { t, on, hips } = this;
    if (t < 0) return;
    this.stands();
    const lay = this.onSide;
    // The hips: down like anything that falls, and along with the blow.
    // (They are on their way by the third picture: what is hit does not wait to fall.)
    // (Out of a crouch there's half the way to go, and it goes as before.)
    const stood = MathUtils.smoothstep(
      this.start.y - underfoot(this.start.x, this.start.z),
      0.6,
      0.8,
    );
    const x = ahead(t, 0, LANDS.hips) ** (2 - 0.5 * stood);
    at.copy(this.start).addScaledVector(this.goes, x);
    const under = underfoot(at.x, at.z);
    at.y = MathUtils.lerp(this.start.y, under + 0.05, x);
    // How the ground goes on along the body.
    const slope = Math.atan2(
      underfoot(at.x + on.x * 0.5, at.z + on.z * 0.5) -
        underfoot(at.x - on.x * 0.4, at.z - on.z * 0.4),
      0.9,
    );
    hips.position.copy(hips.parent!.worldToLocal(goal.copy(at)));
    for (const [name, bone] of this.trunk) {
      const { lean, turn, rest } = this.begun.get(name)!;
      const lands = Math.min(LANDS.hips + LATER[name] * 2, LANDS.shoulders);
      const goesOver =
        drops(t, lands, LATER[name]) * (1 - SETTLES) +
        SETTLES * MathUtils.smoothstep(t, lands, LANDS.still);
      const over = MathUtils.lerp(lean, Math.PI / 2 - slope, goesOver);
      // The cheek on the ground, not the nose.
      const faces =
        name === 'Head'
          ? this.side * MathUtils.lerp(1.15, 1.45, lay)
          : name === 'Neck'
            ? this.side * MathUtils.lerp(0.5, 1.5, lay)
            : this.ends;
      // (It turns the way the body does, or not at all: never first one way and then the other.)
      // Hit from before, it turns first: as it went over backwards its chest came up to the sky, and
      // then away from it again as it rolled on to its side.
      const turns = MathUtils.lerp(goesOver, MathUtils.smoothstep(t, ...TURNS), lay);
      const round = MathUtils.lerp(turn, faces, turns);
      lies(UP, way3.copy(on).applyAxisAngle(UP, round), spin);
      own.identity().slerp(rest, 1 - MathUtils.smoothstep(t, 0, LANDS.hips));
      spin.multiply(own);
      spin.premultiply(tip.setFromAxisAngle(this.left, over));
      setWorldRotation(bone, spin);
      bone.updateMatrixWorld(true);
    }
    // Whatever comes to the ground first holds the rest up.
    let lift = 0;
    for (const [name, bone] of this.trunk) {
      if (name === 'Abdomen') continue;
      knee.setFromMatrixPosition(bone.matrixWorld);
      const thick = MathUtils.lerp(THICK[name][0], THICK[name][1], lay * x);
      lift = Math.max(lift, underfoot(knee.x, knee.z) + thick - knee.y);
    }
    at.y += lift;
    hips.position.copy(hips.parent!.worldToLocal(goal.copy(at)));
    hips.updateMatrixWorld(true);
    hips.getWorldQuaternion(own);
    this.thighs.forEach((thigh, i) => {
      goal.copy(this.beside[i]!).applyQuaternion(own).add(at);
      thigh.position.copy(thigh.parent!.worldToLocal(goal));
      thigh.updateMatrixWorld(true);
    });
    this.limbs.legs.forEach((leg, i) => this.leg(leg, this.feet[i]!));
    this.limbs.arms.forEach((arm, i) => {
      const along = this.arm(arm);
      // (The hand after that: levelled out first, it was thrown up by what raised the wrist.)
      layOver(this.arms[i]!, MathUtils.smoothstep(t, ARMS_GO, FEET_GO), 2);
      const grip = this.grips[i];
      if (grip) this.levels(arm.bones[2], along, grip, i as 0 | 1);
    });
  }

  /** The level way between how it goes on the front and on the side, in the world. */
  private to([front, side]: readonly [Way, Way], out: Vector3): Vector3 {
    const k = this.onSide;
    return out
      .copy(this.on)
      .multiplyScalar(MathUtils.lerp(front[0], side[0], k))
      .addScaledVector(this.left, MathUtils.lerp(front[1], side[1], k) * this.side)
      .normalize();
  }

  /** From `from`, `long` metres on towards `way`, to `high` over the ground there. */
  private reach(from: Vector3, way: Vector3, long: number, high: number, out: Vector3): Vector3 {
    out.copy(from).addScaledVector(way, long);
    const rise = MathUtils.clamp(underfoot(out.x, out.z) + high - from.y, -0.9 * long, 0.9 * long);
    return out
      .copy(from)
      .addScaledVector(way, Math.sqrt(long * long - rise * rise))
      .setY(from.y + rise);
  }

  private leg(leg: Limb, foot: Vector3): void {
    const { t } = this;
    const [thigh, shin, end] = leg.bones;
    const lays = LEGS[leg.side === this.side ? 'far' : 'near'];
    const go = MathUtils.smoothstep(t, FEET_GO, LIMBS_LIE);
    from.setFromMatrixPosition(thigh.matrixWorld);
    // The foot stays where it stood, and the knee gives the way it was bent.
    // (And up, as the hips come down behind it: a leg that lay the way its knee was bent had no way to
    // bend it, and the knee dropped 18 cm in one picture.)
    way3.copy(leg.bend).addScaledVector(UP, MathUtils.smoothstep(t, 0, LANDS.hips));
    solveTwoBone(from, leg.long[0], leg.long[1], foot, way3, knee, tipAt);
    const bent = bends.copy(knee).sub(from).normalize();
    // Then the thigh goes the short way to where it lies, and the foot slides there over the ground.
    this.reach(from, this.to(lays.thigh, way3), leg.long[0], KNEE, knee);
    this.reach(knee, this.to(lays.shin, look), leg.long[1], ANKLE, lain);
    // (Its front, as it lies, is the side its knee bends to. The same from the hit on: as the hips rolled
    // it changed, and with it which way round was the shorter: a thigh turned over in one picture.)
    this.to(lays.thigh, way3);
    this.to(lays.shin, calf);
    pole
      .copy(way3)
      .multiplyScalar(leg.long[0])
      .addScaledVector(calf, -leg.long[1])
      .multiplyScalar(0.5)
      .addScaledVector(UP, 0.02)
      .normalize();
    const back = behind.copy(pole).negate();
    // (As it lies the calf looks up a little: turned under, the leg took the shirt's hem along.)
    back.y += 0.5;
    const thighLies = lies(way3, back, legLies[0]!);
    const shinLies = lies(calf, back, legLies[1]!);
    look.copy(knee).sub(from).normalize();
    const round = this.sweeps(bent, look, go, leg, bent);
    knee.copy(from).addScaledVector(bent, leg.long[0]);
    const least = underfoot(knee.x, knee.z) + KNEE;
    if (knee.y < least)
      this.reach(from, way3.copy(bent).setY(0).normalize(), leg.long[0], KNEE, knee);
    goal.lerpVectors(foot, lain, go);
    goal.y = Math.max(goal.y, underfoot(goal.x, goal.z) + ANKLE);
    tipAt.copy(goal).sub(knee).setLength(leg.long[1]).add(knee);
    tipAt.y = Math.max(tipAt.y, underfoot(tipAt.x, tipAt.z) + ANKLE);
    tipAt.sub(knee).setLength(leg.long[1]).add(knee);
    this.lay(thigh, leg.was[0], thighLies, go, from, knee, round);
    this.lay(shin, leg.was[1], shinLies, go, knee, tipAt);
    // The foot lies on along the shin, turned out.
    look.copy(calf).addScaledVector(pole, 0.35).normalize();
    lies(look, back, own);
    setWorldRotation(end, spin.copy(leg.was[2]).slerp(own, go));
    end.updateMatrixWorld(true);
  }

  /**
   * A thigh from where the bent knee has it to where it lies: round its own side of the body, level by
   * level. (The short way went under the hips, or over them.) Says how far round that is in all.
   */
  private sweeps(is: Vector3, to: Vector3, k: number, leg: Limb, out: Vector3): number {
    if (k <= 0) return 0;
    const { on, left } = this;
    const round = (v: Vector3) => Math.atan2(v.dot(left), v.dot(on));
    // (From the way the knee was bent when it was hit: what is all but upright has no way of its own.)
    const [a, b] = [round(leg.bend), round(to)];
    let by = Math.atan2(Math.sin(b - a), Math.cos(b - a));
    // Behind it, by its own side: the left leg by the left.
    if (Math.abs(by) > 2 && Math.sign(by) !== leg.side) by += 2 * Math.PI * leg.side;
    const high = MathUtils.lerp(Math.asin(is.y), Math.asin(to.y), k);
    swept
      .copy(on)
      .applyAxisAngle(UP, a + by * k)
      .multiplyScalar(Math.cos(high))
      .addScaledVector(UP, Math.sin(high));
    out.lerpVectors(is, swept, MathUtils.smoothstep(k, 0, 0.5)).normalize();
    return by;
  }

  /** An arm on its way; says which way its forearm will lie. */
  private arm(arm: Limb): Vector3 {
    const { t } = this;
    const [upper, fore, hand] = arm.bones;
    const lays = (this.drawnIn ? ARMS_IN : ARMS)[arm.side === this.side ? 'far' : 'near'];
    // Flung out by the fall, and down with the shoulders.
    const go = ahead(t, ARMS_GO, LIMBS_LIE) ** 1.5;
    from.setFromMatrixPosition(upper.matrixWorld);
    this.reach(from, this.to(lays.upper, way3), arm.long[0], 0.055, knee);
    this.reach(knee, this.to(lays.fore, look), arm.long[1], 0.055, goal);
    const along = pole.copy(goal).sub(knee).normalize();
    // Each part from the way it pointed to the way it lies: over the ground, never through it.
    swing(look.copy(arm.mid).normalize(), way3.copy(knee).sub(from).normalize(), go, look);
    knee.copy(from).addScaledVector(look, arm.long[0]);
    this.lay(upper, arm.was[0], lies(look, UP, legLies[0]!), go, from, knee);
    swing(look.copy(arm.end).sub(arm.mid).normalize(), along, go, look);
    goal.copy(knee).addScaledVector(look, arm.long[1]);
    this.lay(fore, arm.was[1], lies(look, UP, legLies[1]!), go, knee, goal);
    // The palm down, a little over to the thumb's far side: a flashlight lies level then.
    lies(
      look.copy(along),
      way3
        .crossVectors(UP, along)
        .multiplyScalar(0.96 * arm.side)
        .add(UP),
      own,
    );
    setWorldRotation(hand, spin.copy(arm.was[2]).slerp(own, go));
    hand.updateMatrixWorld(true);
    return along;
  }

  /**
   * A hand that comes down levels out on its way, and turns round its own length until what it holds
   * lies on the ground. (It hung down to the last: the stick went into the ground to the fist, and as
   * the wrist landed both were thrown up, 60 degrees in one picture.)
   */
  private levels(bone: Object3D, along: Vector3, grip: GripFrame, side: 0 | 1): void {
    const go = ahead(this.t, ARMS_GO, LIMBS_LIE) ** 1.5;
    const wrist = goal.setFromMatrixPosition(bone.matrixWorld);
    const hand = bone.getWorldQuaternion(spin);
    bone.getWorldScale(sized);
    way3.copy(grip.along).applyQuaternion(hand);
    const over = wrist.y - underfoot(wrist.x, wrist.z) - WRIST;
    look.copy(way3);
    tilts(look, Math.asin(MathUtils.clamp(-over / HANGS, -1, 1)), 1, along);
    hand.premultiply(tip.setFromUnitVectors(way3, look));
    // (The turn moves the fist a little: the second time makes up for that.)
    for (let i = 0; i < (this.lamps[side] ? 0 : 2); i++) {
      way3.copy(grip.axis).applyQuaternion(hand);
      at2.copy(grip.point).multiply(sized).applyQuaternion(hand).add(wrist);
      lain.copy(way3).multiplyScalar(STICK).add(at2);
      const rise = underfoot(lain.x, lain.z) + TIP - at2.y;
      look.copy(way3);
      tilts(look, Math.asin(MathUtils.clamp(rise / STICK, -1, 1)), 1, along);
      tilts(look, Math.asin(MathUtils.clamp(rise / STICK, -1, 1)), go, along, true);
      hand.premultiply(tip.setFromUnitVectors(way3, look));
    }
    // Its knuckles over the ground there, turned about the stick: that stays where it is.
    const long = this.arms[side]![3].position.length() * sized.x;
    way3.copy(grip.along).applyQuaternion(hand);
    lain.copy(way3).multiplyScalar(long).add(wrist);
    const least = (underfoot(lain.x, lain.z) + WRIST - wrist.y) / long;
    if (way3.y < least) {
      look.copy(grip.axis).applyQuaternion(hand);
      hand.premultiply(tip.setFromAxisAngle(look, raises(way3, look, least)));
    }
    setWorldRotation(bone, hand);
    bone.updateMatrixWorld(true);
  }

  /** Turns a bone from how it `was` to how it `lies`, and has it point from `a` to `b`. */
  private lay(
    bone: Object3D,
    was: Quaternion,
    lies: Quaternion,
    go: number,
    a: Vector3,
    b: Vector3,
    round = 0,
  ): void {
    // (Turned along with its way `round`, or what goes half round rolls over at some point of it.)
    lies.premultiply(tip.setFromAxisAngle(UP, -round));
    spin
      .copy(was)
      .slerp(lies, go)
      .premultiply(tip.setFromAxisAngle(UP, round * go));
    setWorldRotation(bone, spin);
    bone.updateMatrixWorld(true);
    aimBone(bone, a, tipOf.set(0, 1, 0).applyQuaternion(turnOf(bone)).add(a), b);
  }
}

const turnOf = (bone: Object3D) => bone.getWorldQuaternion(own);

/**
 * Turns a way up to an angle over the level, by `k`, if it is under it (or down to it, `down`). What
 * points all but straight up or down has no way of its own on the level: it takes that of `side`.
 */
function tilts(way: Vector3, angle: number, k: number, side: Vector3, down = false): void {
  const is = Math.asin(MathUtils.clamp(way.y, -1, 1));
  if (down ? is <= angle : is >= angle) return;
  const to = MathUtils.lerp(is, angle, k);
  way.addScaledVector(side, 0.15).setY(0).setLength(Math.cos(to)).setY(Math.sin(to));
}

/** How far `way` has to turn about `axis`, the nearer way, to rise to `y`, or as near as it gets (radians). */
function raises(way: Vector3, axis: Vector3, y: number): number {
  const own = way.dot(axis) * axis.y;
  const a = way.y - own;
  const b = axis.z * way.x - axis.x * way.z;
  const most = Math.acos(MathUtils.clamp((y - own) / Math.max(1e-4, Math.hypot(a, b)), -1, 1));
  const top = Math.atan2(b, a);
  return top > 0 ? top - most : top + most;
}

/** From one way to another by `k`, the shortest way round. */
function swing(a: Vector3, b: Vector3, k: number, out: Vector3): void {
  tip.setFromUnitVectors(a, b);
  own.identity().slerp(tip, k);
  out.copy(a).applyQuaternion(own);
}

const UP = new Vector3(0, 1, 0);
const across = new Vector3();
const front = new Vector3();
const basis = new Matrix4();
const up = new Vector3();
const look = new Vector3();
const way3 = new Vector3();
const at = new Vector3();
const from = new Vector3();
const knee = new Vector3();
const goal = new Vector3();
const pole = new Vector3();
const tipAt = new Vector3();
const lain = new Vector3();
const bends = new Vector3();
const swept = new Vector3();
const tipOf = new Vector3();
const behind = new Vector3();
const sized = new Vector3();
const at2 = new Vector3();
const calf = new Vector3();
const legLies = [new Quaternion(), new Quaternion()];
const spin = new Quaternion();
const own = new Quaternion();
const tip = new Quaternion();
