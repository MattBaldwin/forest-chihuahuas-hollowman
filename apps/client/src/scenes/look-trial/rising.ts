import {
  type AnimationClip,
  AnimationMixer,
  MathUtils,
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
/** When each is reached, and when it stands (seconds). */
const TIMES = [0, 0.45, 0.72, 1, 1.55] as const;
const KNEELS = TIMES.length - 2;
const STANDS = TIMES[KNEELS + 1]!;
/** Down for less than this, it had not come to lie. */
const LAIN = 1;
/** How much quicker it is up when it has to be: it walks, or it fights. */
const HURRY = 3;

type Pose = ReadonlyMap<string, { readonly at: Vector3; readonly turn: Quaternion }>;

/** The ways up from where a fall ends: lying, on hands and knees, on one knee. Leaves `source` as it was. */
export function waysUp(source: Object3D, fall: AnimationClip): readonly Pose[] {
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
  const model = source.matrixWorld;
  const solve = ({ hips, leans, legs, arms }: Way): Pose => {
    put(stands);
    const lean = (b: Object3D, by: number) => {
      const turn = new Quaternion().setFromAxisAngle(ACROSS, by);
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
  const ways = [lies, solve(CRAWL), solve(STEP), solve(KNEEL)];
  put(was);
  return ways;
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

  private readonly ways: readonly Pose[];
  private readonly soles: readonly Sole[];

  constructor(ways: readonly Pose[], soles: readonly Sole[]) {
    this.ways = ways;
    this.soles = soles;
  }

  /** Another one, of the same ways up. */
  another(): Rising {
    return new Rising(this.ways, this.soles);
  }

  /** Whether it is still on its way up. `hurries`: it moves off, or fights. */
  goes(felled: boolean, hurries: boolean, dt: number): boolean {
    if (felled) {
      this.down += dt;
      this.t = -1;
      return false;
    }
    if (this.down > LAIN) this.t = 0;
    else if (this.t >= 0) this.t += dt * (hurries ? HURRY : 1);
    this.down = 0;
    if (this.t >= STANDS) this.t = -1;
    return this.t >= 0;
  }

  /** Bends the model, posed as it would stand, to how far up it is. */
  pose(hips: Object3D, model: Object3D, lying: Lying): void {
    const { t, ways, live } = this;
    if (t < 0) return;
    const last = t >= TIMES[KNEELS]!;
    const i = last ? KNEELS : TIMES.findIndex((from) => t < from) - 1;
    const k = MathUtils.smoothstep(t, TIMES[i]!, TIMES[i + 1]!);
    live.length = 0;
    hips.parent!.traverse((bone) => {
      const from = ways[i]!.get(bone.name);
      if (!from) return;
      live.push({ bone, at: bone.position.clone(), turn: bone.quaternion.clone() });
      bone.position.copy(from.at);
      bone.quaternion.copy(from.turn);
      if (last) return;
      const to = ways[i + 1]!.get(bone.name)!;
      bone.position.lerp(to.at, k);
      bone.quaternion.slerp(to.turn, k);
    });
    lying.put(model, hips, 1);
    if (last)
      for (const { bone, at, turn } of live) {
        bone.position.lerp(at, k);
        bone.quaternion.slerp(turn, k);
      }
    hips.parent!.updateMatrixWorld(true);
    for (const s of ['L', 'R'] as const) this.clear(hips.parent!, s);
  }

  /** On its way from one to the next a foot goes over the ground, not through it. */
  private clear(root: Object3D, side: Side): void {
    const [thigh, shin, foot] = ['UpperLeg', 'LowerLeg', 'Foot'].map((n) =>
      root.getObjectByName(PropertyBinding.sanitizeNodeName(`${n}.${side}`))!,
    ) as [Object3D, Object3D, Object3D];
    let under = 0;
    const [heel, ball] = this.soles[side === 'L' ? 0 : 1]!;
    // (The toes go on past the ball.)
    for (const along of [0, 1, 1.45]) {
      at.lerpVectors(heel, ball, along).applyMatrix4(foot.matrixWorld);
      under = Math.max(under, underfoot(at.x, at.z) - at.y);
    }
    if (!under) return;
    a.setFromMatrixPosition(thigh.matrixWorld);
    b.setFromMatrixPosition(shin.matrixWorld);
    c.setFromMatrixPosition(foot.matrixWorld);
    foot.getWorldQuaternion(turned);
    bends.copy(b).sub(at.copy(a).add(c).multiplyScalar(0.5));
    at.copy(c).y += under;
    solveTwoBone(a, a.distanceTo(b), b.distanceTo(c), at, bends, knee, ankle);
    aimBone(thigh, a, b, knee);
    aimBone(shin, knee, at.setFromMatrixPosition(foot.matrixWorld), ankle);
    setWorldRotation(foot, turned);
    foot.updateMatrixWorld(true);
  }
}

const at = new Vector3();
const a = new Vector3();
const b = new Vector3();
const c = new Vector3();
const bends = new Vector3();
const knee = new Vector3();
const ankle = new Vector3();
const turned = new Quaternion();

const ACROSS = new Vector3(1, 0, 0);
