import { MathUtils, type Object3D, Quaternion, Vector3 } from 'three';
import { aimBone, setWorldRotation, solveTwoBone } from '../../characters/ik';

interface Limb {
  /** Thigh, shin and foot, or upper arm, forearm and hand. */
  upper: Object3D;
  fore: Object3D;
  end: Object3D;
}

/** How a limb's two bones point (radians off straight down): to the front, and out to its own side. */
type Points = readonly [ahead: number, out: number];
/** Both hands out at the height of the elbows, for balance; the one behind is a little lower. */
const ARMS: readonly (readonly [upper: Points, fore: Points])[] = [
  [
    [0.12, 0.72],
    [0.45, 1.05],
  ],
  [
    [-0.12, 0.66],
    [0.35, 0.95],
  ],
];
/** On the way up the knees are drawn in, the left one further; on the way down they reach for the ground. */
const TUCKED: readonly (readonly [thigh: Points, shin: Points])[] = [
  [
    [0.85, 0.1],
    [-0.45, 0.02],
  ],
  [
    [0.4, 0.1],
    [-0.75, 0.02],
  ],
];
const REACHES: readonly (readonly [thigh: Points, shin: Points])[] = [
  [
    [0.42, 0.1],
    [-0.12, 0.05],
  ],
  [
    [0.24, 0.1],
    [-0.26, 0.05],
  ],
];
/** How soon it is in the pose, and how soon out of it once it stands (1/s). */
const [COMES, GOES] = [13, 9];
/** Off the ground for no longer than this, and not upwards, it is no jump but an edge (s). */
const EDGE = 0.15;
/** Landing, the hips sink so far (m) in so long (s), and are up again after that (s). */
const SINKS = { deep: 0.125, down: 0.15, up: 0.34 };

/**
 * A jump (#326): the clip's left arm went straight up beside the head and stayed there, over two
 * stiff legs. The arms go out low and wide instead (not one that holds up a light), the knees bend,
 * and the legs give as it lands.
 */
export class Leaping {
  /** How much of the pose there is now (0 to 1). */
  much = 0;
  /** How far the hips are down after a landing (m). */
  sunk = 0;
  private readonly legs: readonly Limb[];
  private readonly arms: readonly Limb[];
  private aloft = 0;
  private leapt = false;
  private landed = 9;
  private force = 0;
  private height = 0;
  private falls = 0;

  constructor(legs: readonly Limb[], arms: readonly Limb[]) {
    this.legs = legs;
    this.arms = arms;
  }

  /** `height`: of the character's own place (m). `airborne`: as the rules have it. */
  step(airborne: boolean, height: number, dt: number, fresh: boolean): void {
    const rises = fresh || dt <= 0 ? 0 : (height - this.height) / dt;
    this.height = height;
    if (fresh) {
      Object.assign(this, { much: 0, sunk: 0, aloft: 0, leapt: false, landed: 9, falls: 0 });
      return;
    }
    if (airborne) {
      this.aloft += dt;
      this.leapt ||= rises > 1.5 || this.aloft > EDGE;
      this.falls = Math.max(0, -rises);
    } else {
      if (this.leapt) {
        this.landed = 0;
        this.force = MathUtils.smoothstep(this.aloft, 0.1, 0.45);
      } else this.landed += dt;
      this.leapt = false;
      this.aloft = 0;
    }
    this.much = MathUtils.damp(this.much, Number(this.leapt), this.leapt ? COMES : GOES, dt);
    if (this.much < 1e-3) this.much = 0;
    const t = this.landed;
    const { deep, down, up: back } = SINKS;
    this.sunk = this.leapt
      ? 0
      : deep *
        this.force *
        MathUtils.smoothstep(t, 0, down) *
        (1 - MathUtils.smoothstep(t, down, down + back));
  }

  /**
   * `facing`: the way it faces. `share`: how much of the body is this one's to pose. `shines`: how far
   * each hand is raised with a light in it (0 to 1): that arm is left alone.
   */
  pose(hips: Object3D, facing: number, share: number, shines: readonly number[]): void {
    const much = this.much * share;
    const sunk = this.sunk * share;
    if (!much && !sunk) return;
    ahead.set(Math.sin(facing), 0, Math.cos(facing));
    if (sunk) this.sinks(hips, sunk);
    if (!much) return;
    const reaches = MathUtils.smoothstep(this.falls, 1, 5);
    for (const [i, leg] of this.legs.entries()) {
      // (As it lands the feet are the ground's.)
      if (!this.leapt) break;
      this.side(i);
      for (const k of [0, 1] as const)
        this.points(leg, k, TUCKED[i]![k], REACHES[i]![k], reaches, much);
    }
    for (const [i, arm] of this.arms.entries()) {
      const own = much * (1 - shines[i]!);
      this.side(i);
      for (const k of [0, 1] as const) this.points(arm, k, ARMS[i]![k], ARMS[i]![k], 0, own);
    }
  }

  /** (The left limb's own side is to the left of where it faces.) */
  private side(i: number): void {
    out.set(ahead.z, 0, -ahead.x).multiplyScalar(i ? -1 : 1);
  }

  private points(limb: Limb, k: 0 | 1, a: Points, b: Points, to: number, much: number): void {
    const [bone, end] = k ? [limb.fore, limb.end] : [limb.upper, limb.fore];
    const front = Math.tan(MathUtils.lerp(a[0], b[0], to));
    const aside = Math.tan(MathUtils.lerp(a[1], b[1], to));
    from.setFromMatrixPosition(bone.matrixWorld);
    tip.setFromMatrixPosition(end.matrixWorld);
    way.set(0, -1, 0).addScaledVector(ahead, front).addScaledVector(out, aside).add(from);
    aimBone(bone, from, tip, way, much);
  }

  /** The hips go down, and the legs bend so that the feet stay where they are. */
  private sinks(hips: Object3D, sunk: number): void {
    for (const [i, { end }] of this.legs.entries()) {
      stood[i]!.at.setFromMatrixPosition(end.matrixWorld);
      end.getWorldQuaternion(stood[i]!.turn);
    }
    from.setFromMatrixPosition(hips.matrixWorld);
    from.y -= sunk;
    hips.position.copy(hips.parent!.worldToLocal(from));
    hips.updateMatrixWorld(true);
    for (const [i, { upper, fore, end }] of this.legs.entries()) {
      from.setFromMatrixPosition(upper.matrixWorld);
      tip.setFromMatrixPosition(fore.matrixWorld);
      way.setFromMatrixPosition(end.matrixWorld);
      // (It bends on the way it is bent, and forwards if it is straight.)
      pole.copy(from).add(way).multiplyScalar(-0.5).add(tip).addScaledVector(ahead, 0.05);
      solveTwoBone(
        from,
        from.distanceTo(tip),
        tip.distanceTo(way),
        stood[i]!.at,
        pole,
        knee,
        ankle,
      );
      aimBone(upper, from, tip, knee);
      tip.setFromMatrixPosition(fore.matrixWorld);
      way.setFromMatrixPosition(end.matrixWorld);
      aimBone(fore, tip, way, ankle);
      setWorldRotation(end, stood[i]!.turn);
      end.updateMatrixWorld(true);
    }
  }
}

const ahead = new Vector3();
const out = new Vector3();
const from = new Vector3();
const tip = new Vector3();
const way = new Vector3();
const pole = new Vector3();
const knee = new Vector3();
const ankle = new Vector3();
const stood = [0, 1].map(() => ({ at: new Vector3(), turn: new Quaternion() }));
