import {
  type AnimationClip,
  AnimationMixer,
  MathUtils,
  Matrix4,
  type Object3D,
  PropertyBinding,
  Quaternion,
  Vector3,
} from 'three';
import { aimBone, setWorldRotation, solveTwoBone } from '../../characters/ik';
import type { Sole } from './carriage';
import { underfoot } from './footing';
import type { Lying } from './lying';

type Side = 'L' | 'R';
type At = readonly [x: number, y: number, z: number];

/** A pose on the way up, in the model's own space (metres; it faces +z, its left is +x). */
interface Way {
  readonly hips: readonly [y: number, z: number];
  /** How far all of it is turned to its left, about the hips (radians). */
  readonly turned?: number;
  /** How far each bends forward from standing, on top of those under it (radians). */
  readonly leans: Readonly<Record<'Hips' | 'Abdomen' | 'Torso' | 'Neck' | 'Head', number>>;
  /** Where ankles and wrists are, where knees and elbows point, and feet and hands. */
  readonly legs: Readonly<Record<Side, readonly [at: At, bends: At, points: At]>>;
  readonly arms: Readonly<Record<Side, readonly [at: At, bends: At, points: At]>>;
}

/** On its hands and knees. */
const CRAWL: Way = {
  hips: [0.46, -0.22],
  leans: { Hips: 1.05, Abdomen: 0.1, Torso: 0.05, Neck: -0.2, Head: -0.35 },
  legs: {
    L: [
      [0.11, 0.1, -0.68],
      [0, -1, 0.4],
      [0.1, -0.15, -1],
    ],
    R: [
      [-0.11, 0.1, -0.66],
      [0, -1, 0.4],
      [-0.1, -0.15, -1],
    ],
  },
  arms: {
    L: [
      [0.22, 0.1, 0.32],
      [0.7, 0.2, -0.6],
      [0.1, -0.2, 1],
    ],
    R: [
      [-0.24, 0.12, 0.3],
      [-0.7, 0.2, -0.6],
      [-0.1, -0.2, 1],
    ],
  },
};
/** One foot set before it, and a hand on that knee to push up by. */
const KNEEL: Way = {
  hips: [0.5, -0.12],
  leans: { Hips: 0.3, Abdomen: 0.22, Torso: 0.15, Neck: -0.1, Head: -0.2 },
  legs: {
    L: [
      [0.13, 0.1, 0.2],
      [0.1, 0.5, 1],
      [0.1, -0.35, 1],
    ],
    R: [
      [-0.11, 0.12, -0.6],
      [0, -1, 0.5],
      [0, -0.6, -0.8],
    ],
  },
  arms: {
    L: [
      [0.16, 0.6, 0.27],
      [0.8, -0.1, -0.5],
      [-0.1, -0.7, 0.7],
    ],
    R: [
      [-0.36, 0.52, 0.12],
      [-0.5, 0, -0.9],
      [0, -0.8, 0.5],
    ],
  },
};
/** That foot on its way there, by the other knee. */
const STEP: Way = {
  ...CRAWL,
  hips: [0.5, -0.2],
  leans: { Hips: 0.7, Abdomen: 0.2, Torso: 0.1, Neck: -0.15, Head: -0.3 },
  legs: {
    L: [
      [0.13, 0.2, -0.24],
      [0.1, 0.3, 1],
      [0.1, -0.35, 1],
    ],
    R: CRAWL.legs.R,
  },
  arms: {
    L: [
      [0.26, 0.45, 0.25],
      [0.8, 0, -0.5],
      [0, -0.7, 0.7],
    ],
    R: CRAWL.arms.R,
  },
};
/**
 * Sat on the ground, a hand beside it and the chin down: how it wakes at camp. The camera is behind it,
 * so it sits half turned, one knee up and the other leg lying: from straight behind it was a bundle
 * without legs.
 */
const SAT: Way = {
  hips: [0.16, -0.2],
  turned: 0.7,
  leans: { Hips: -0.22, Abdomen: 0.3, Torso: 0.24, Neck: 0.16, Head: 0.16 },
  legs: {
    L: [
      [0.2, 0.09, 0.36],
      [1, 0.45, 0.3],
      [0.7, -0.3, 0.7],
    ],
    R: [
      [-0.13, 0.1, 0.4],
      [-0.1, 1, 0.3],
      [-0.1, -0.35, 1],
    ],
  },
  arms: {
    L: [
      [0.34, 0.34, 0.24],
      [0.9, -0.1, -0.5],
      [0, -0.5, 1],
    ],
    R: [
      [-0.36, 0.1, -0.08],
      [-0.4, 0.2, -1],
      [-0.5, -0.35, -0.6],
    ],
  },
};
/** It looks up. */
const LOOKS: Way = {
  ...SAT,
  leans: { Hips: -0.16, Abdomen: 0.2, Torso: 0.12, Neck: -0.02, Head: -0.12 },
};
/** Its chest comes forward over a foot drawn in under it, off the hand on the ground; the other foot is behind. */
const PUSHES: Way = {
  hips: [0.325, -0.1],
  turned: 0.55,
  leans: { Hips: 0.6, Abdomen: 0.2, Torso: 0.1, Neck: -0.24, Head: -0.42 },
  legs: {
    L: [
      [0.13, 0.1, 0.3],
      [0.14, 0.6, 1],
      [0.12, -0.35, 1],
    ],
    R: [
      [-0.12, 0.16, -0.2],
      [-0.12, 0.1, 1],
      [-0.08, -0.9, 0.5],
    ],
  },
  arms: {
    L: [
      [0.17, 0.56, 0.42],
      [0.9, 0.1, -0.4],
      [-0.1, -0.6, 0.8],
    ],
    R: [
      [-0.36, 0.1, -0.02],
      [-0.6, 0.3, -0.7],
      [-0.4, -0.4, 0.6],
    ],
  },
};
/** Half up over that foot: it pushes with a hand on the knee. */
const HALF: Way = {
  hips: [0.64, 0.03],
  turned: 0.42,
  leans: { Hips: 0.72, Abdomen: 0.24, Torso: 0.12, Neck: -0.16, Head: -0.32 },
  legs: {
    L: [
      [0.13, 0.1, 0.3],
      [0.1, 0.4, 1],
      [0.12, -0.35, 1],
    ],
    R: [
      [-0.12, 0.17, -0.3],
      [-0.1, 0.1, 1],
      [-0.08, -0.9, 0.5],
    ],
  },
  arms: {
    L: [
      [0.17, 0.61, 0.45],
      [0.9, 0.1, -0.5],
      [-0.1, -0.7, 0.7],
    ],
    R: [
      [-0.34, 0.56, 0.12],
      [-0.6, 0, -0.8],
      [0, -0.9, 0.4],
    ],
  },
};
/** Nearly up, on that leg: the other foot comes after, off the ground, and the hand leaves the thigh. */
const FOLLOWS: Way = {
  hips: [0.87, 0.13],
  turned: 0.2,
  leans: { Hips: 0.3, Abdomen: 0.14, Torso: 0.08, Neck: -0.08, Head: -0.16 },
  legs: {
    L: [
      [0.12, 0.1, 0.24],
      [0.06, 0.2, 1],
      [0.12, -0.35, 1],
    ],
    R: [
      [-0.11, 0.2, 0],
      [-0.06, 0.2, 1],
      [-0.08, -0.6, 0.9],
    ],
  },
  arms: {
    L: [
      [0.24, 0.8, 0.36],
      [0.8, 0, -0.6],
      [-0.05, -0.8, 0.5],
    ],
    R: [
      [-0.34, 0.74, 0.12],
      [-0.6, 0, -0.8],
      [0, -0.9, 0.4],
    ],
  },
};

interface Spot {
  readonly at: Vector3;
  readonly turn: Quaternion;
}
/** One way up: its poses, and when each is reached; at the last of them it stands (seconds). */
export interface WayUp {
  readonly poses: readonly Pose[];
  /** Where the ankles are in each, in the model's own space. */
  readonly feet: readonly Readonly<Record<Side, Spot>>[];
  readonly times: readonly number[];
}
/** Helped up where it lay; and at camp, once the picture is back (`WakeFade`). */
const HELPED = [0, 0.45, 0.72, 1, 1.55];
const WAKES = [0, 0.7, 1.05, 1.5, 1.85, 2.15, 2.5];
/** When its hand leaves the ground: its seat is up by then (seconds). */
const LETS_GO = [1.5, 1.75] as const;
/** Up further than this from where it lay (m), it woke somewhere else. */
const ELSEWHERE = 1;
/** Down for less than this, it had not come to lie: it only straightens. */
const LAIN = 1;
const STRAIGHTENS = 0.35;
/** How much quicker it is up when it has to be: it walks, or it fights. */
const HURRY = 3;

type Pose = ReadonlyMap<string, { readonly at: Vector3; readonly turn: Quaternion }>;

/**
 * Its feet as it wakes at camp. One that bears weight stays where it stands, and the body comes over it;
 * any other place is a step, up off the ground. (Bent from pose to pose, both slid under it as it rose.)
 */
const STEPS = {
  /** In under it as its weight goes to the hand, the left one for good; then the right one after (seconds). */
  L: [{ from: 1.05, to: 1.32, rise: 0.06 }],
  R: [
    { from: 1.24, to: 1.5, rise: 0.05 },
    { from: 1.9, to: 2.4, rise: 0.09 },
  ],
} as const;
/** How high any of a sole goes in one of them, toes as well (metres). */
const TOES = 0.035;
/** How far outside the first step of the right foot goes round (m). */
const ROUND = 0.1;
/** The pose the feet are under it in, from which on the left one bears it. */
const STANDS = 3;

/** The two ways up, from where a fall ends and from sitting at camp. Leaves `source` as it was. */
export function waysUp(source: Object3D, fall: AnimationClip): readonly [WayUp, WayUp] {
  const bone = (name: string) => source.getObjectByName(PropertyBinding.sanitizeNodeName(name))!;
  const root = bone('Hips').parent!;
  const take = (): Pose => {
    const pose = new Map<string, { at: Vector3; turn: Quaternion }>();
    root.traverse((b) => {
      if ('isBone' in b) pose.set(b.name, { at: b.position.clone(), turn: b.quaternion.clone() });
    });
    return pose;
  };
  const put = (pose: Pose) => {
    for (const [name, { at, turn }] of pose) {
      const b = source.getObjectByName(name)!;
      b.position.copy(at);
      b.quaternion.copy(turn);
    }
    source.updateMatrixWorld(true);
  };
  const was = take();
  const mixer = new AnimationMixer(source);
  mixer.clipAction(fall).play();
  mixer.setTime(fall.duration - 1e-3);
  const lies = take();
  mixer.setTime(0);
  const stands = take();
  mixer.stopAllAction();
  mixer.uncacheRoot(source);

  const place = (o: Object3D) => new Vector3().setFromMatrixPosition(o.matrixWorld);
  const solve = ({ hips, turned: left = 0, leans, legs, arms }: Way): Pose => {
    put(stands);
    const about = new Matrix4().makeRotationY(left);
    about.setPosition(
      new Vector3(0, 0, hips[1]).sub(new Vector3(0, 0, hips[1]).applyMatrix4(about)),
    );
    const model = about.premultiply(source.matrixWorld);
    const facing = new Quaternion().setFromAxisAngle(UP, left);
    const across = ACROSS.clone().applyQuaternion(facing);
    const lean = (b: Object3D, by: number) => {
      const turn = new Quaternion().setFromAxisAngle(across, by);
      if (b === bone('Hips')) turn.multiply(facing);
      const own = b.getWorldQuaternion(new Quaternion()).premultiply(turn);
      b.quaternion.copy(b.parent!.getWorldQuaternion(new Quaternion()).invert().multiply(own));
      b.updateMatrixWorld(true);
      return turn;
    };
    const middle = bone('Hips');
    const from = place(middle);
    const to = new Vector3(0, ...hips).applyMatrix4(model);
    const thighs = (['L', 'R'] as const).map((s) => bone(`UpperLeg.${s}`));
    const beside = thighs.map((t) => place(t).sub(from));
    const turned = lean(middle, leans.Hips);
    middle.position.copy(root.worldToLocal(to.clone()));
    thighs.forEach((t, i) => {
      t.position.copy(root.worldToLocal(beside[i]!.applyQuaternion(turned).add(to)));
    });
    source.updateMatrixWorld(true);
    for (const name of ['Abdomen', 'Torso', 'Neck', 'Head'] as const) lean(bone(name), leans[name]);
    const reach = (
      names: readonly [string, string, string],
      [at, bends, points]: (typeof legs)[Side],
    ) => {
      const [upper, lower, end] = names.map(bone) as [Object3D, Object3D, Object3D];
      const [a, b, c] = [place(upper), place(lower), place(end)];
      const [joint, tip] = [new Vector3(), new Vector3()];
      const goal = new Vector3(...at).applyMatrix4(model);
      const pole = new Vector3(...bends).transformDirection(model);
      solveTwoBone(a, a.distanceTo(b), b.distanceTo(c), goal, pole, joint, tip);
      aimBone(upper, a, b, joint);
      aimBone(lower, joint, place(end), tip);
      // (A bone lies along its own y.)
      const on = new Vector3(0, 1, 0).applyMatrix4(end.matrixWorld);
      aimBone(end, tip, on, new Vector3(...points).transformDirection(model).add(tip));
    };
    for (const s of ['L', 'R'] as const) {
      reach([`UpperLeg.${s}`, `LowerLeg.${s}`, `Foot.${s}`], legs[s]);
      reach([`UpperArm.${s}`, `LowerArm.${s}`, `Hand.${s}`], arms[s]);
    }
    return take();
  };
  const sat = solve(SAT);
  const ways = [
    { poses: [lies, solve(CRAWL), solve(STEP), solve(KNEEL)], times: HELPED },
    // (It stays as it was until the picture is back.)
    { poses: [sat, sat, solve(LOOKS), solve(PUSHES), solve(HALF), solve(FOLLOWS)], times: WAKES },
  ] as const;
  const back = source.matrixWorld.clone().invert();
  const facing = source.getWorldQuaternion(new Quaternion()).invert();
  const stood = (side: Side): Spot => {
    const foot = bone(`Foot.${side}`);
    const turn = foot.getWorldQuaternion(new Quaternion()).premultiply(facing);
    return { at: place(foot).applyMatrix4(back), turn };
  };
  const all = ways.map((way) => ({
    ...way,
    feet: way.poses.map((pose) => {
      put(pose);
      return { L: stood('L'), R: stood('R') };
    }),
  })) as unknown as readonly [WayUp, WayUp];
  put(was);
  return all;
}

/**
 * How it gets up once it has lain (#326), for the picture only: the rules have it standing, and free
 * to go, from the first moment. It pushes itself onto its hands and knees, sets a foot, and stands up
 * off that knee; sooner if it has somewhere to be.
 */
export class Rising {
  private down = 0;
  private t = -1;
  private readonly live: { bone: Object3D; at: Vector3; turn: Quaternion }[] = [];

  private brief = false;
  private way = 0;
  private readonly lay = new Vector3();

  private readonly ways: readonly [WayUp, WayUp];
  private readonly soles: readonly Sole[];

  constructor(ways: readonly [WayUp, WayUp], soles: readonly Sole[]) {
    this.ways = ways;
    this.soles = soles;
  }

  private readonly lain = new Map<string, { at: Vector3; turn: Quaternion }>();
  private readonly spot = new Vector3();
  /** How high the model stood as it lay (m). */
  private level = 0;
  private readonly heading = new Vector3();

  /** It lies as it is now, its head towards `heading`: it gets up from there. */
  lies(hips: Object3D, heading: Vector3): void {
    this.heading.copy(heading);
    this.spot.setFromMatrixPosition(hips.matrixWorld);
    this.level = hips.parent!.matrixWorld.elements[13]!;
    hips.parent!.traverse((b) => {
      if (!('isBone' in b)) return;
      const was = this.lain.get(b.name);
      if (was) {
        was.at.copy(b.position);
        was.turn.copy(b.quaternion);
      } else this.lain.set(b.name, { at: b.position.clone(), turn: b.quaternion.clone() });
    });
  }

  /** On hands and knees where it lay, the way its head was; it comes round as it gets to its feet. */
  private where(hips: Object3D, model: Object3D, k: number): void {
    if (k <= 0) return;
    model.updateWorldMatrix(true, true);
    const from = Math.atan2(model.matrixWorld.elements[8]!, model.matrixWorld.elements[10]!);
    const round = Math.atan2(this.heading.x, this.heading.z) - from;
    turned.setFromAxisAngle(UP, Math.atan2(Math.sin(round), Math.cos(round)) * k);
    at.setFromMatrixPosition(hips.matrixWorld);
    const [x, z] = [(this.spot.x - at.x) * k, (this.spot.z - at.z) * k];
    for (const bone of hips.parent!.children) {
      if (bone !== hips && !bone.name.startsWith('UpperLeg')) continue;
      b.setFromMatrixPosition(bone.matrixWorld).sub(at).applyQuaternion(turned).add(at);
      b.x += x;
      b.z += z;
      const own = bone.getWorldQuaternion(new Quaternion()).premultiply(turned);
      bone.position.copy(bone.parent!.worldToLocal(b));
      setWorldRotation(bone, own);
      bone.updateMatrixWorld(true);
    }
  }

  /** Another one, of the same ways up. */
  another(): Rising {
    return new Rising(this.ways, this.soles);
  }

  /** Whether it is still on its way up. `hurries`: it moves off, or fights. */
  goes(felled: boolean, hurries: boolean, dt: number, model: Object3D): boolean {
    at.setFromMatrixPosition(model.matrixWorld);
    if (felled) {
      this.down += dt;
      this.t = -1;
      this.lay.copy(at);
      return false;
    }
    if (this.down > 0) {
      this.t = 0;
      this.brief = this.down < LAIN;
      this.way = Number(Math.hypot(at.x - this.lay.x, at.z - this.lay.z) > ELSEWHERE);
    } else if (this.t >= 0) this.t += dt * (hurries ? HURRY : 1);
    this.down = 0;
    if (this.t >= (this.brief ? STRAIGHTENS : this.ways[this.way]!.times.at(-1)!)) this.t = -1;
    return this.t >= 0;
  }

  /**
   * Where a bone was as it lay, at the height it lay at: the clips under this may have their feet
   * somewhere else by now, and what rests those on the ground took all of it 39 cm into it.
   */
  private wasAt(bone: Object3D, root: Object3D, was: Vector3): Vector3 {
    c.copy(was);
    if (bone.parent !== root) return c;
    c.applyMatrix4(root.matrixWorld);
    c.y += this.level - root.matrixWorld.elements[13]!;
    return root.worldToLocal(c);
  }

  /** Bends the model, posed as it would stand, to how far up it is. */
  pose(hips: Object3D, model: Object3D, lying: Lying): void {
    const { t, live } = this;
    if (t < 0) return;
    if (this.brief) {
      const back = MathUtils.smoothstep(t, 0, STRAIGHTENS);
      hips.parent!.traverse((bone) => {
        const from = this.lain.get(bone.name);
        if (!from || !('isBone' in bone)) return;
        bone.position.lerp(this.wasAt(bone, hips.parent!, from.at), 1 - back);
        bone.quaternion.copy(turned.copy(from.turn).slerp(bone.quaternion, back));
      });
      hips.parent!.updateMatrixWorld(true);
      return;
    }
    const { poses, times } = this.ways[this.way]!;
    const i = times.findIndex((from) => t < from) - 1;
    const last = i === poses.length - 1;
    const ease = MathUtils.smoothstep(t, times[i]!, times[i + 1]!);
    // (It rests only where it begins and where it stands: it goes through the poses between.)
    const goes = MathUtils.inverseLerp(times[i]!, times[i + 1]!, t);
    const k =
      last || i === 0 || poses[i] === poses[i + 1] ? ease : MathUtils.lerp(goes, ease, 0.15);
    live.length = 0;
    const lay = i === 0 && this.way === 0;
    const wakes = this.way === 1;
    if (wakes) this.over(hips.parent!, model, i, last ? 0 : k);
    hips.parent!.traverse((bone) => {
      const from = poses[lay ? 1 : i]!.get(bone.name);
      if (!from) return;
      live.push({ bone, at: bone.position.clone(), turn: bone.quaternion.clone() });
      bone.position.copy(from.at);
      bone.quaternion.copy(from.turn);
      if (last || lay) return;
      const to = poses[i + 1]!.get(bone.name)!;
      bone.position.lerp(to.at, k);
      bone.quaternion.slerp(to.turn, k);
    });
    if (wakes) this.shifts(hips.parent!, model);
    if (this.way === 0) this.where(hips, model, 1 - MathUtils.smoothstep(t, times[1]!, times[3]!));
    lying.put(model, hips, 1);
    if (lay)
      for (const { bone } of live) {
        const from = this.lain.get(bone.name);
        if (!from) continue;
        bone.position.lerp(this.wasAt(bone, hips.parent!, from.at), 1 - k);
        bone.quaternion.copy(turned.copy(from.turn).slerp(bone.quaternion, k));
      }
    if (last)
      for (const { bone, at, turn } of live) {
        bone.position.lerp(at, k);
        bone.quaternion.slerp(turn, k);
      }
    hips.parent!.updateMatrixWorld(true);
    for (const s of ['L', 'R'] as const) {
      const up = wakes && this.steps(hips.parent!, model, s, t);
      this.clear(hips.parent!, s, up ? 0 : last ? 1 - k : 1, up || 0);
    }
    if (wakes) this.leansOn(hips.parent!, t);
  }

  /** Where its feet will stand, in the world; and where they were as it sat. */
  private readonly own = { L: spot(), R: spot() };
  private readonly sat = { L: spot(), R: spot() };
  /** How far the body is moved, for the left foot to be where it will stand. */
  private readonly shift = new Vector3();

  /** Reads where it stands, before it is bent; and how far off a pose, `k` on from the `i`th, is from it. */
  private over(root: Object3D, model: Object3D, i: number, k: number): void {
    for (const s of ['L', 'R'] as const) {
      const foot = root.getObjectByName(PropertyBinding.sanitizeNodeName(`Foot.${s}`))!;
      this.own[s].at.setFromMatrixPosition(foot.matrixWorld);
      foot.getWorldQuaternion(this.own[s].turn);
    }
    const { feet } = this.ways[1];
    const from = feet[Math.max(i, STANDS)]!.L.at;
    const to = feet[Math.min(Math.max(i + 1, STANDS), feet.length - 1)]!.L.at;
    at.lerpVectors(from, to, k).applyMatrix4(model.matrixWorld);
    this.shift.subVectors(this.own.L.at, at).setY(0);
  }

  private shifts(root: Object3D, model: Object3D): void {
    model.updateWorldMatrix(true, false);
    for (const bone of root.children) {
      if (!/^(Hips|UpperLeg)/.test(bone.name)) continue;
      at.copy(bone.position).applyMatrix4(root.matrixWorld).add(this.shift);
      bone.position.copy(root.worldToLocal(at));
    }
  }

  /** A foot to where it stands `t` seconds on, or to where it has got to on its way; how high it is to be at least. */
  private steps(root: Object3D, model: Object3D, side: Side, t: number): number | false {
    const [thigh, shin, foot] = ['UpperLeg', 'LowerLeg', 'Foot'].map((n) =>
      root.getObjectByName(PropertyBinding.sanitizeNodeName(`${n}.${side}`))!,
    ) as [Object3D, Object3D, Object3D];
    const steps = STEPS[side];
    const sat = this.sat[side];
    if (t < WAKES[2]!) {
      sat.at.setFromMatrixPosition(foot.matrixWorld);
      foot.getWorldQuaternion(sat.turn);
      return false;
    }
    // The right one's first place is behind it, on its ball.
    const mid = this.ways[1].feet[STANDS]![side];
    const under = side === 'L' ? this.own.L : behind;
    if (side === 'R') {
      const e = model.matrixWorld.elements;
      a.copy(mid.at).applyMatrix4(model.matrixWorld);
      c.copy(this.ways[1].feet[STANDS]!.L.at).applyMatrix4(model.matrixWorld);
      behind.at.subVectors(this.own.L.at, c).setY(0).add(a);
      behind.at.y += underfoot(behind.at.x, behind.at.z) - e[13]!;
      behind.turn.copy(mid.turn).premultiply(model.getWorldQuaternion(turned));
    }
    const second = steps[1] && t >= steps[1].from ? steps[1] : null;
    const { from, to, rise } = second ?? steps[0];
    const [leaves, comes] = second ? [under, this.own[side]] : [sat, under];
    const k = MathUtils.clamp((t - from) / (to - from), 0, 1);
    at.lerpVectors(leaves.at, comes.at, MathUtils.smoothstep(k, 0.08, 0.92));
    at.y += rise * Math.sin(Math.PI * k);
    turned.copy(leaves.turn).slerp(comes.turn, MathUtils.smoothstep(k, 0, 1));
    if (side === 'R' && !second && k > 0 && k < 1) {
      // Round outside, its knee low: pulled straight back under the seat, folded up, that stood higher
      // than the hips, and a trouser leg came out of the back beside the pack.
      out.set(-1, 0, 0).applyQuaternion(root.getObjectByName('Hips')!.getWorldQuaternion(hipTurn));
      out.setY(0).normalize();
      at.addScaledVector(
        out,
        ROUND * MathUtils.smoothstep(k, 0, 0.35) * (1 - MathUtils.smoothstep(k, 0.5, 0.85)),
      );
      // (Its knee out and low, and then to the front, where it is once the foot is down.)
      const comes = MathUtils.smoothstep(k, 0.55, 1);
      front
        .crossVectors(UP, out)
        .multiplyScalar(comes)
        .addScaledVector(UP, 0.65 * comes - 0.35);
      front.addScaledVector(out, 1 - comes).normalize();
      this.reach(thigh, shin, foot, MathUtils.smoothstep(k, 0, 0.35));
    } else this.reach(thigh, shin, foot);
    return k > 0 && k < 1 && TOES * Math.sin(Math.PI * k);
  }

  /** A leg to where its ankle is to be, `at`, its foot turned as `turned`; the knee where it was bent to, or `wide` of it to `front`. */
  private reach(thigh: Object3D, shin: Object3D, foot: Object3D, wide = 0): void {
    a.setFromMatrixPosition(thigh.matrixWorld);
    b.setFromMatrixPosition(shin.matrixWorld);
    c.setFromMatrixPosition(foot.matrixWorld);
    bends.copy(b).sub(knee.copy(a).add(c).multiplyScalar(0.5));
    if (wide) bends.normalize().lerp(front, wide);
    solveTwoBone(a, a.distanceTo(b), b.distanceTo(c), at, bends, knee, ankle);
    aimBone(thigh, a, b, knee);
    aimBone(shin, knee, at.setFromMatrixPosition(foot.matrixWorld), ankle);
    setWorldRotation(foot, turned);
    foot.updateMatrixWorld(true);
  }

  private readonly held = new Vector3();
  /**
   * The hand beside it takes its weight until the seat is up: it stays where it was set on the
   * ground, and leaves it only as the arm is drawn off.
   */
  private leansOn(root: Object3D, t: number): void {
    const [upper, fore, hand] = ['UpperArm', 'LowerArm', 'Hand'].map((n) =>
      root.getObjectByName(PropertyBinding.sanitizeNodeName(`${n}.R`))!,
    ) as [Object3D, Object3D, Object3D];
    c.setFromMatrixPosition(hand.matrixWorld);
    if (t < WAKES[2]!) this.held.copy(c);
    const w = 1 - MathUtils.smoothstep(t, LETS_GO[0], LETS_GO[1]);
    if (w <= 0) return;
    a.setFromMatrixPosition(upper.matrixWorld);
    b.setFromMatrixPosition(fore.matrixWorld);
    hand.getWorldQuaternion(turned);
    at.lerpVectors(c, this.held, w);
    bends.copy(b).sub(knee.copy(a).add(c).multiplyScalar(0.5));
    solveTwoBone(a, a.distanceTo(b), b.distanceTo(c), at, bends, knee, ankle);
    aimBone(upper, a, b, knee);
    aimBone(fore, knee, at.setFromMatrixPosition(hand.matrixWorld), ankle);
    setWorldRotation(hand, turned);
    hand.updateMatrixWorld(true);
  }

  /**
   * On its way from one to the next a foot goes over the ground, not through it; and one that is all but
   * on it stands there, and does not hover over its own shade.
   */
  private clear(root: Object3D, side: Side, much: number, over: number): void {
    const [thigh, shin, foot] = ['UpperLeg', 'LowerLeg', 'Foot'].map((n) =>
      root.getObjectByName(PropertyBinding.sanitizeNodeName(`${n}.${side}`))!,
    ) as [Object3D, Object3D, Object3D];
    let under = -1;
    const [heel, ball] = this.soles[side === 'L' ? 0 : 1]!;
    // (The toes go on past the ball.)
    for (const along of [0, 1, 1.45]) {
      at.lerpVectors(heel, ball, along).applyMatrix4(foot.matrixWorld);
      under = Math.max(under, underfoot(at.x, at.z) + over - at.y);
    }
    // (On its side it is as thick as this round the ankle.)
    at.setFromMatrixPosition(foot.matrixWorld);
    under = Math.max(under, underfoot(at.x, at.z) + 0.055 - at.y);
    if (under < 0) under *= (1 - MathUtils.smoothstep(-under, 0.05, 0.12)) * much;
    if (!under) return;
    foot.getWorldQuaternion(turned);
    at.setFromMatrixPosition(foot.matrixWorld).y += under;
    this.reach(thigh, shin, foot);
  }
}

const spot = () => ({ at: new Vector3(), turn: new Quaternion() });
const behind = spot();
const at = new Vector3();
const a = new Vector3();
const b = new Vector3();
const c = new Vector3();
const bends = new Vector3();
const knee = new Vector3();
const ankle = new Vector3();
const turned = new Quaternion();
const out = new Vector3();
const front = new Vector3();
const hipTurn = new Quaternion();

const ACROSS = new Vector3(1, 0, 0);
const UP = new Vector3(0, 1, 0);
