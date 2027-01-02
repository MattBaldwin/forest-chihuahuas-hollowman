import { MathUtils, type Object3D, Quaternion, Vector3 } from 'three';
import { setWorldRotation } from '../../characters/ik';

interface Leg {
  thigh: Object3D;
  shin: Object3D;
  foot: Object3D;
}

/** How thick a leg is to its middle, in the trousers (m): at the hip, the knee and over the boot. */
const THICK = [0.085, 0.065, 0.05] as const;
/** What the hand holds, and the air there is to be between the two (m). */
const ROOM = 0.02 + 0.025;
/** How far the arm goes out for it at most (rad), and how much further the wrist turns. */
const MOST = 0.5;
const WRIST = 1.1;
const TRIES = 20;
/** A stick on its way down to the leg is kept off it that much sooner (s), up to so far off (m): at ease, and from a guard. */
const AHEAD = 0.12;
const FAR = [0.065, 0.08] as const;
/** How soon it is out there, and back (1/s); and no faster than this (rad/s). */
const SOON = 24;
const BACK = 6;
const FASTEST = 4;

/**
 * What the right hand holds hangs beside the leg, and a knee that is turned out or ahead of the body
 * went through it (#326). Where it would, the arm goes out to its side with it, no further than it has
 * to, and the wrist a little more. Over whatever posed the body, but for a blow of its own.
 */
export class StickClear {
  private readonly arm: { upper: Object3D; hand: Object3D };
  private readonly legs: readonly Leg[];
  private aside = 0;
  private rate = 0;
  /** How far off the leg it was without this, a picture ago (m). */
  private was = Infinity;

  private readonly long: (held: Object3D) => number;

  /** `long`: how far what is held reaches from the hand (m). */
  constructor(
    arm: { upper: Object3D; hand: Object3D },
    legs: readonly Leg[],
    long: (held: Object3D) => number,
  ) {
    this.long = long;
    this.arm = arm;
    this.legs = legs;
  }

  /** `facing`: the way the body faces (rad). `strikes`: a blow of its own, which goes where it must. `guard`: how far it is in a pose of the fight (0 to 1). */
  pose(facing: number, dt: number, fresh: boolean, strikes: boolean, guard: number): void {
    const { upper, hand } = this.arm;
    const held = hand.children.find((own) => own.name === 'held-item' && own.visible);
    let want = 0;
    // (About the line behind it: that way round the right arm goes out from the body.)
    behind.set(-Math.sin(facing), 0, -Math.cos(facing));
    if (held && !strikes) {
      shoulder.setFromMatrixPosition(upper.matrixWorld);
      fist.setFromMatrixPosition(held.matrixWorld);
      tip
        .set(0, 1, 0)
        .transformDirection(held.matrixWorld)
        .multiplyScalar(this.long(held))
        .add(fist);
      this.legs.forEach((leg, i) => {
        joints[i]![0].setFromMatrixPosition(leg.thigh.matrixWorld);
        joints[i]![1].setFromMatrixPosition(leg.shin.matrixWorld);
        joints[i]![2].setFromMatrixPosition(leg.foot.matrixWorld);
      });
      let best = -Infinity;
      const now = this.clears(0);
      const nears = fresh || dt <= 0 ? 0 : Math.max(0, this.was - now) / dt;
      this.was = now;
      const room = ROOM + Math.min(MathUtils.lerp(...FAR, guard), nears * AHEAD);
      for (let i = 0; i <= TRIES; i++) {
        const turns = (MOST * i) / TRIES;
        const clear = this.clears(turns);
        if (clear > best + 1e-4) {
          best = clear;
          want = turns;
        }
        if (clear >= room) break;
      }
      // (Between two of those steps too, or it goes by them.)
      if (want > 0 && best >= room) {
        let [less, more] = [want - MOST / TRIES, want];
        for (let i = 0; i < 5; i++) {
          const half = (less + more) / 2;
          if (this.clears(half) >= room) more = half;
          else less = half;
        }
        want = more;
      }
    } else this.was = -Infinity;
    if (fresh) {
      this.aside = want;
      this.rate = 0;
    } else {
      const quick = want > this.aside ? SOON : BACK;
      for (let left = dt; left > 1e-6; left -= 1 / 240) {
        const h = Math.min(left, 1 / 240);
        this.rate += (quick * quick * (want - this.aside) - 2 * quick * this.rate) * h;
        this.rate = MathUtils.clamp(this.rate, -FASTEST, FASTEST);
        this.aside += this.rate * h;
      }
    }
    if (this.aside < 1e-3) return;
    for (const [bone, much] of [
      [upper, 1],
      [hand, WRIST],
    ] as const) {
      bone.getWorldQuaternion(was);
      turn.setFromAxisAngle(behind, this.aside * much);
      setWorldRotation(bone, was.premultiply(turn));
      bone.updateMatrixWorld(true);
    }
  }

  /** How far what it holds is from the nearer leg (m), with the arm out by `turns`. */
  private clears(turns: number): number {
    turn.setFromAxisAngle(behind, turns);
    from.copy(fist).sub(shoulder).applyQuaternion(turn).add(shoulder);
    turn.setFromAxisAngle(behind, turns * (1 + WRIST));
    to.copy(tip).sub(fist).applyQuaternion(turn).add(from);
    let least = Infinity;
    for (const [hip, knee, ankle] of joints)
      least = Math.min(
        least,
        apart(from, to, hip, knee, THICK[0], THICK[1]),
        apart(from, to, knee, ankle, THICK[1], THICK[2]),
      );
    return least;
  }
}

/** How near two lines between their ends come to each other, the second as thick as that (m). */
function apart(a: Vector3, b: Vector3, c: Vector3, d: Vector3, thick: number, thin: number) {
  let least = Infinity;
  for (let j = 0; j <= 10; j++) {
    point.lerpVectors(c, d, j / 10);
    way.subVectors(b, a);
    const k = MathUtils.clamp(off.subVectors(point, a).dot(way) / way.lengthSq(), 0, 1);
    least = Math.min(
      least,
      off.addScaledVector(way, -k).length() - MathUtils.lerp(thick, thin, j / 10),
    );
  }
  return least;
}

const joints = [0, 1].map(() => [new Vector3(), new Vector3(), new Vector3()] as const);
const [behind, shoulder, fist, tip, from, to, point, way, off] = Array.from(
  { length: 9 },
  () => new Vector3(),
) as [Vector3, Vector3, Vector3, Vector3, Vector3, Vector3, Vector3, Vector3, Vector3];
const turn = new Quaternion();
const was = new Quaternion();
