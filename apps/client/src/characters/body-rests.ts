/**
 * One struck down rests on the ground with what is lowest of it as it is drawn (#440). Its fall is a clip
 * that was fitted to the ground when it was loaded (`body-ground.ts`), on whatever was lowest there: for a
 * third of a second that was one stiff arm. Anything that posed the body besides moved that arm away, and
 * the whole body hung 25 cm over the grass; or it put the feet 12 cm into it. An arm carries nobody: it is
 * the legs, the trunk and the head that come to lie, and a hand that would be under the ground is brought up.
 *
 * Where the skin is, is read once per model. Nothing is allocated per frame.
 */
import { Matrix4, type Object3D, Quaternion, type SkinnedMesh, Vector3 } from 'three';
import { type Arm, bringWrist, type Trunk } from './arm-stop';
import { spread } from './drawn-hand';
import type { GroundAt } from './ground-contact';
import { aimBone, setWorldRotation, solveTwoBone } from './ik';

type Ground = NonNullable<GroundAt>;

/** So many places stand for the skin of each bone. */
const PLACES = 30;
/** Up again, it gives back what it was moved by this fast (m/s). */
const GIVES_BACK = 0.6;
/** Its seat this near the ground (m) it has landed: what is still in the air comes down after it. */
const LANDS = 0.13;
/** Or its hips have come down this fast, and do no longer (m/s): something else holds it. */
const FELL = 1;
const STOPS = 0.3;
/** What has landed sinks no faster than this (m/s). */
const SETTLES = 0.8;
/** From there on its back and its head have come down in so long, and a hand in the air in so long (s). */
const BACK_DOWN = 0.38;
const HANDS_DOWN = 0.2;
/** No joint of its back gives more than this, nor its neck or its head (rad). */
const BACK_GIVES = 0.7;
const NECK_GIVES = 0.9;
const LEGS_GIVE = 0.6;
/** Half of how much ground a lying body goes by (m). */
const SPAN = 0.6;
/** So near the ground its shoulders and its head lie on it (m). */
const LIES = 0.005;
/** It lies so high over the ground (m): pressed down to it, its forearm was in it. */
const LIGHTLY = 0.04;
/** So near the line from its hips to its head a hand lies on its body (m). */
const ITS_BODY = 0.24;
/** Held back in its fall by so much, its feet reach down by so many times that: they were off the ground before. */
const REACHES = 5;
/** How fast what falls gets faster (m/s²). */
const G = 9.81;
/** A knee bends at least so much about the line from hip to hip (share of a right angle's): a straight one has no way. */
const STRAIGHT = 0.15;
/** So often a hand is brought up out of the ground. */
const LOOKS = 3;

interface Limb {
  readonly joints: Arm;
  readonly own: ReadonlySet<Object3D>;
  readonly skin: Part[];
  /** What the middle joint carries down: the far half of the thigh, the knee and the shin. */
  readonly shin: Part[];
}

/** A place on the skin, as it goes with the bones that hold it: in the frame of each, and how much. */
interface Place {
  readonly joints: readonly number[];
  readonly at: readonly Vector3[];
  readonly much: readonly number[];
}
interface Part {
  readonly places: readonly Place[];
  /** The bones of the body these belong to. */
  readonly bones: readonly Object3D[];
}

const at = new Vector3();
const second = new Vector3();
const low = new Vector3();
/** Where that was, of the parts last looked at. */
const lowest = new Vector3();
const joint = new Vector3();
const axis = new Vector3();
const along = new Vector3();
const way = new Vector3();
const hip = new Vector3();
const knee = new Vector3();
const foot = new Vector3();
const hinge = new Vector3();
const turn = new Quaternion();
const own = new Quaternion();
const looks = new Quaternion();
const read = new WeakMap<object, ReadonlyMap<number, readonly Place[]>>();

/** By the joint each vertex goes with most: places on the skin. */
function skinOf(mesh: SkinnedMesh): ReadonlyMap<number, readonly Place[]> {
  const cached = read.get(mesh.geometry);
  if (cached) return cached;
  const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
  const all = new Map<number, Map<Vector3, number>>();
  const into = mesh.skeleton.boneInverses.map((m) =>
    new Matrix4().multiplyMatrices(m, mesh.bindMatrix),
  );
  // The four bones of a vertex, the strongest first.
  const held = (v: number) =>
    [0, 1, 2, 3]
      .map((k) => ({ joint: skinIndex!.getComponent(v, k), much: skinWeight!.getComponent(v, k) }))
      .sort((a, b) => b.much - a.much);
  for (let v = 0; v < position!.count; v++) {
    const { joint } = held(v)[0]!;
    if (!all.has(joint)) all.set(joint, new Map());
    all.get(joint)!.set(new Vector3().fromBufferAttribute(position!, v), v);
  }
  const out = new Map<number, readonly Place[]>();
  for (const [joint, own] of all) {
    const places = spread([...own.keys()], PLACES).map((p): Place => {
      const by = held(own.get(p)!).filter(({ much }) => much > 0.01);
      const all = by.reduce((sum, { much }) => sum + much, 0);
      return {
        joints: by.map(({ joint }) => joint),
        at: by.map(({ joint }) => p.clone().applyMatrix4(into[joint]!)),
        much: by.map(({ much }) => much / all),
      };
    });
    out.set(joint, places);
  }
  read.set(mesh.geometry, out);
  return out;
}

const LEVEL: Ground = () => 0;

/** How far over the ground under it the lowest place of these is (m; `Infinity`: there are none). */
function above(parts: readonly Part[], ground: Ground): number {
  let least = Infinity;
  for (let i = 0; i < parts.length; i++) {
    const { bones, places } = parts[i]!;
    let place: Place | null = null;
    low.y = Infinity;
    // (Its height alone first: that is most of the work, several times a picture.)
    for (let k = 0; k < places.length; k++) {
      const one = places[k]!;
      let y = 0;
      for (let b = 0; b < one.joints.length; b++) {
        const e = bones[one.joints[b]!]!.matrixWorld.elements;
        const p = one.at[b]!;
        y += one.much[b]! * (e[1]! * p.x + e[5]! * p.y + e[9]! * p.z + e[13]!);
      }
      if (y < low.y) {
        low.y = y;
        place = one;
      }
    }
    if (!place) continue;
    low.set(0, 0, 0);
    for (let b = 0; b < place.joints.length; b++)
      low.addScaledVector(
        at.copy(place.at[b]!).applyMatrix4(bones[place.joints[b]!]!.matrixWorld),
        place.much[b]!,
      );
    const under = ground(low.x, low.z);
    if (Number.isFinite(under) && low.y - under < least) {
      least = low.y - under;
      lowest.copy(low);
    }
  }
  return least;
}

/** Whether a body comes with something of its own that lays it on the ground. */
export function laysItself(model: Object3D): boolean {
  let does = false;
  model.traverse((o) => (does ||= (o as { laysItself?: boolean }).laysItself === true));
  return does;
}

export class BodyRests {
  private readonly parts: readonly Part[];
  private readonly arms: readonly Limb[];
  private readonly legs: readonly Limb[];
  /** Since its seat landed (s; 0: it has not). */
  private readonly landed = new Float64Array(1);
  /** Its back from the waist to the chest, then its neck and its head. */
  private readonly spine: readonly Object3D[];
  private readonly back: readonly Object3D[];
  private readonly neck: readonly Object3D[];
  private readonly thighs: ReadonlySet<Object3D>;
  private readonly seat: Part[] = [];
  private readonly skull: Part[] = [];
  /** What lies next beyond each joint of its back: of the last, both shoulders. */
  private readonly beyond: readonly Part[][];
  /** All that it lies on: no head, no legs. */
  private readonly trunk: Part[] = [];
  /**
   * How high its hips were (m), how fast they came down, the fastest so far (m/s), how high over the
   * ground (m), and how much further they could have fallen (m).
   */
  private readonly drop = new Float64Array([NaN, 0, 0, 0, 0]);
  /** How far the body is moved for it, up positive (m). */
  private readonly by = new Float64Array(1);

  private readonly hips: Object3D;
  private readonly head: Object3D;

  constructor(model: Object3D, trunk: Trunk, arms: readonly Arm[], legs: readonly Arm[]) {
    this.hips = trunk.hips;
    this.head = trunk.head;
    const spine: Object3D[] = [];
    for (let o = trunk.head; o !== trunk.hips && o.parent; o = o.parent) spine.unshift(o);
    this.spine = spine;
    this.back = spine.slice(0, -2);
    this.neck = spine.slice(-2);
    this.beyond = this.back.map(() => []);
    const held = new Set<Object3D>();
    for (const [upper] of arms) upper.traverse((o) => held.add(o));
    const parts: Part[] = [];
    const limb = (joints: Arm) => {
      const own = new Set<Object3D>();
      joints[2].traverse((o) => own.add(o));
      return { joints, own, skin: [] as Part[], shin: [] as Part[] };
    };
    this.arms = arms.map(limb);
    this.legs = legs.map(limb);
    this.thighs = new Set(legs.map(([thigh]) => thigh));
    model.traverse((o) => {
      const mesh = o as SkinnedMesh;
      if (!mesh.isSkinnedMesh || !mesh.visible) return;
      for (const [joint, places] of skinOf(mesh)) {
        const { bones } = mesh.skeleton;
        const bone = bones[joint];
        if (!bone) continue;
        if (!held.has(bone)) parts.push({ bones, places });
        // (It does come down on its shoulder: the near half of an upper arm counts.)
        const arm = arms.find(([upper]) => upper === bone);
        if (arm) {
          const half = arm[1].position.length() / 2;
          const near = { bones, places: places.filter((p) => p.at[0]!.length() < half) };
          parts.push(near);
          this.beyond.at(-1)!.push(near);
          this.trunk.push(near);
        }
        if (bone === trunk.hips) this.seat.push({ bones, places });
        const at = this.back.indexOf(bone);
        if (at > 0) this.beyond[at - 1]!.push({ bones, places });
        if (at >= 0 || bone === trunk.hips) this.trunk.push({ bones, places });
        if (bone === trunk.head) this.skull.push({ bones, places });
        for (const { joints, own, skin, shin } of [...this.arms, ...this.legs]) {
          if (own.has(bone)) skin.push({ bones, places });
          if (bone === joints[1]) shin.push({ bones, places });
          const half = joints[1].position.length() / 2;
          if (bone === joints[0])
            shin.push({ bones, places: places.filter((p) => p.at[0]!.length() > half) });
        }
      }
    });
    this.parts = parts;
  }

  /**
   * That foot to `to`, its knee on its own hinge: it bends the way it did. (By where it was alone, a folded
   * leg brought down under its hip had no way to bend: the knee went out behind, or aside, in one picture.)
   */
  private stands([upper, lower, end]: Arm, to: Vector3): void {
    const [one, other] = this.legs;
    upper.getWorldPosition(hip);
    lower.getWorldPosition(knee);
    end.getWorldPosition(foot);
    const thigh = hip.distanceTo(knee);
    const shin = knee.distanceTo(foot);
    if (!other || thigh < 1e-3 || shin < 1e-3) return;
    // (From hip to hip, and no knee bends the other way: one almost straight came in bent a little backwards.)
    one!.joints[0].getWorldPosition(axis).sub(other.joints[0].getWorldPosition(second)).normalize();
    hinge.subVectors(knee, hip).cross(second.subVectors(foot, knee));
    hinge.addScaledVector(axis, Math.max(0, STRAIGHT * thigh * shin - hinge.dot(axis)));
    way.subVectors(to, hip).cross(hinge).normalize();
    solveTwoBone(hip, thigh, shin, to, way, second, axis);
    aimBone(upper, hip, knee, second);
    lower.getWorldPosition(knee);
    end.getWorldPosition(foot);
    aimBone(lower, knee, foot, axis);
  }

  /** What of these hands or feet would be under the ground is brought up, the elbow or the knee bending for it. */
  private up(limbs: readonly Limb[], ground: Ground): void {
    for (let i = 0; i < limbs.length; i++) {
      const { joints, skin } = limbs[i]!;
      // (As the limb bends its end turns with it: a second look.)
      for (let look = 0; look < LOOKS; look++) {
        const under = -above(skin, ground);
        if (!(under > 0.002)) break;
        joints[2].getWorldPosition(at);
        at.y += under;
        if (limbs === this.legs) this.stands(joints, at);
        else bringWrist(joints, at);
      }
    }
  }

  /**
   * `bone` turns in the upright plane along `way`, until the lowest of `parts` is `LIES` over the ground:
   * `much` of the way down to it, and up out of it at once.
   */
  private bends(
    bone: Object3D,
    parts: readonly Part[],
    way: Vector3,
    ground: Ground,
    much: number,
    most: number,
  ): void {
    const over = above(parts, ground) - LIES;
    if (!Number.isFinite(over) || Math.abs(over) < 0.002) return;
    const long = lowest.sub(bone.getWorldPosition(joint)).dot(way);
    if (long < 0.05) return;
    // (Part of the turn, not the turn for part of the height: with its head high over its neck that was most of it.)
    const by = Math.atan2(over, long) * (over > 0 ? much : 1);
    this.turns(bone, axis.set(way.z, 0, -way.x), Math.max(-most, Math.min(most, by)));
  }

  private turns(bone: Object3D, about: Vector3, by: number): void {
    turn.setFromAxisAngle(about, by);
    setWorldRotation(bone, turn.multiply(bone.getWorldQuaternion(own)));
    bone.updateMatrixWorld(true);
  }

  /** All of it turns about a level axis through its hips. (The thighs hang beside the hips in some bodies.) */
  private tips(about: Vector3, by: number): void {
    const { hips } = this;
    hips.getWorldPosition(joint);
    turn.setFromAxisAngle(about, by);
    const beside = hips.parent!.children;
    for (let i = 0; i < beside.length; i++) {
      const bone = beside[i]!;
      if (bone !== hips && !this.thighs.has(bone)) continue;
      bone.getWorldPosition(at).sub(joint).applyQuaternion(turn).add(joint);
      bone.getWorldQuaternion(own).premultiply(turn);
      bone.position.copy(hips.parent!.worldToLocal(at));
      setWorldRotation(bone, own);
      bone.updateMatrixWorld(true);
    }
  }

  /**
   * It has landed on its seat: its back gives until a shoulder lies, and its neck until its head does.
   * (A sculpt that stoops had kept its stoop: it lay there on its seat with its head 24 cm up.)
   */
  private sinks(model: Object3D, ground: Ground, much: number, flat: boolean): void {
    const { back, neck, hips, head } = this;
    // The way it lies, level: from its hips to its head.
    head.getWorldPosition(along).sub(hips.getWorldPosition(joint)).setY(0);
    const long = along.length();
    if (long < 0.2) return;
    along.divideScalar(long);
    if (flat) {
      this.straightens(ground, much);
      this.comesTo(this.trunk, model, ground);
      this.bends(back[0]!, this.beyond.at(-2)!, along, ground, much, BACK_GIVES);
    } else
      for (let i = 0; i < back.length; i++)
        this.bends(back[i]!, this.beyond[i]!, along, ground, much, BACK_GIVES);
    this.comesTo(this.trunk, model, ground);
    for (let i = 0; i < neck.length; i++)
      this.bends(neck[i]!, this.skull, along, ground, much, NECK_GIVES);
    // Its legs by themselves: on its knees or its heels it lay there propped up.
    for (let i = 0; i < this.legs.length; i++) {
      const { joints, shin, skin } = this.legs[i]!;
      for (let k = 0; k < 2; k++) {
        joints[k + 1]!.getWorldPosition(way).sub(joints[k]!.getWorldPosition(joint)).setY(0);
        if (way.lengthSq() < 1e-4) continue;
        this.bends(joints[k]!, k === 0 ? shin : skin, way.normalize(), ground, much, LEGS_GIVE);
      }
    }
  }

  /**
   * On its back: each joint of its spine straight on from the one before, along the ground. (Its clip turns the
   * bones of a sculpt that stoops, but not the places they have in it: shoulders and head stood up from there.)
   */
  private straightens(ground: Ground, much: number): void {
    const { spine, head } = this;
    const { x, z } = this.hips.getWorldPosition(at);
    const rise = (ground(x + along.x * SPAN, z + along.z * SPAN) - ground(x, z)) / SPAN;
    way
      .copy(along)
      .setY(Number.isFinite(rise) ? rise : 0)
      .normalize();
    head.getWorldQuaternion(looks);
    for (let i = 0; i + 1 < spine.length; i++) {
      spine[i]!.getWorldPosition(joint);
      spine[i + 1]!.getWorldPosition(at);
      aimBone(spine[i]!, joint, at, second.copy(joint).add(way), much);
      spine[i]!.updateMatrixWorld(true);
    }
    setWorldRotation(head, looks);
    head.updateMatrixWorld(true);
  }

  /** All of it goes over with the slope it lies on: its clip knows level ground. */
  private slopes(ground: Ground, much: number): void {
    const { x, z } = this.hips.getWorldPosition(at);
    const dx = (ground(x - SPAN, z) - ground(x + SPAN, z)) / (2 * SPAN);
    const dz = (ground(x, z - SPAN) - ground(x, z + SPAN)) / (2 * SPAN);
    const steep = Math.hypot(dx, dz);
    if (!(steep > 1e-3)) return;
    this.tips(axis.set(dz / steep, 0, -dx / steep), Math.atan(steep) * much);
  }

  /** A hand that is still in the air falls after the body, and lies there; not one that is on its own body. */
  private drops(ground: Ground): void {
    const u = Math.min(1, this.landed[0]! / HANDS_DOWN);
    const much = u * u;
    if (much === 0) return;
    const from = this.hips.getWorldPosition(low);
    const to = this.head.getWorldPosition(second);
    const dx = to.x - from.x;
    const dz = to.z - from.z;
    const long = dx * dx + dz * dz;
    const { x, z } = from;
    for (let i = 0; i < this.arms.length; i++) {
      const { joints, skin } = this.arms[i]!;
      for (let look = 0; look < LOOKS; look++) {
        const over = (above(skin, ground) - LIGHTLY) * (look === 0 ? much : 1);
        if (!(over > 0.005) || (look > 0 && much < 1)) break;
        joints[2].getWorldPosition(at);
        const t =
          long < 1e-6 ? 0 : Math.min(1, Math.max(0, ((at.x - x) * dx + (at.z - z) * dz) / long));
        if (Math.hypot(at.x - x - dx * t, at.z - z - dz * t) < ITS_BODY) break;
        at.y -= over;
        bringWrist(joints, at);
      }
    }
  }

  /**
   * `down`: it falls or lies, on this ground. Moves `model` up or down, last of all. `flat`: it goes down on
   * its back, and both its shoulders come to lie; else it may be on its side.
   */
  update(
    down: boolean,
    model: Object3D,
    groundAt: GroundAt | null,
    dt: number,
    flat = false,
  ): void {
    const { by } = this;
    if (!down) {
      this.landed[0] = 0;
      this.drop[0] = NaN;
      this.drop[2] = 0;
      const less = Math.max(0, Math.abs(by[0]!) - GIVES_BACK * dt);
      by[0] = Math.sign(by[0]!) * less;
      model.position.y += by[0];
      return;
    }
    const ground = groundAt ?? LEVEL;
    // (All that follows its matrices first: what lays a body along a slope goes by where the model stands.)
    model.updateWorldMatrix(true, false);
    model.updateMatrixWorld(true);
    // (The knees give, before anything lifts it: raised by its feet, one bent double stood up to fall.)
    this.up(this.legs, ground);
    by[0] = 0;
    if (!this.comesTo(this.parts, model, ground)) return;
    if (this.landed[0]! > 0) {
      const u = Math.min(1, this.landed[0]! / BACK_DOWN);
      const all = u * u * (3 - 2 * u);
      // (Three times over a picture, each a part of what the one before has left: all of it together is `all`.
      // Each by all of it, its head was down in two pictures.)
      const much = 1 - Math.cbrt(1 - all);
      if (flat) this.slopes(ground, all);
      for (let look = 0; look < 2; look++) {
        this.comesTo(this.trunk, model, ground);
        this.sinks(model, ground, much, flat);
        this.up(this.legs, ground);
      }
      this.comesTo(this.parts, model, ground);
      // (On a thigh it came up again by a hand's breadth of its back: that lies down once more.)
      if (flat) {
        this.bends(this.back[0]!, this.beyond.at(-2)!, along, ground, much, BACK_GIVES);
        for (let i = 0; i < this.neck.length; i++)
          this.bends(this.neck[i]!, this.skull, along, ground, much, NECK_GIVES);
      }
    }
    this.holds(model, ground, dt);
    this.up(this.arms, ground);
    if (
      this.landed[0]! > 0 ||
      above(this.seat, ground) < LANDS ||
      above(this.trunk, ground) < LANDS / 2 ||
      (this.drop[2]! > FELL && this.drop[1]! < STOPS)
    )
      this.landed[0] = this.landed[0]! + dt;
    this.drops(ground);
    this.follows(model, ground, dt);
    // (No elbow in the ground either; the hand stays down.)
    for (let i = 0; this.landed[0]! > 0 && i < this.arms.length; i++) {
      const { joints, shin, skin } = this.arms[i]!;
      if (above(shin, ground) > -0.01) continue;
      for (let k = 0; k < 2; k++) {
        joints[k + 1]!.getWorldPosition(way).sub(joints[k]!.getWorldPosition(joint)).setY(0);
        if (way.lengthSq() > 1e-4)
          this.bends(joints[k]!, k === 0 ? shin : skin, way.normalize(), ground, k, LEGS_GIVE);
      }
    }
    this.up(this.arms, ground);
  }

  /**
   * Nothing falls faster than it falls: its hips come down no sooner than that, whatever its clip and its join
   * have them do, and its legs stay on the ground and fold under it meanwhile. (Half a metre in three pictures:
   * one struck down bent double was pulled to the ground.)
   */
  private holds(model: Object3D, ground: Ground, dt: number): void {
    const { drop } = this;
    const high = this.hips.getWorldPosition(at).y;
    const under = ground(at.x, at.z);
    const was = drop[0]!;
    let early = Number.isNaN(was) ? 0 : was - (drop[1]! + G * dt) * dt - high;
    // (Landed, it settles: whatever held its seat up, a heel or a thigh, had let go of it all at once.)
    const settled = drop[3]! - SETTLES * dt - (high - under);
    if (this.landed[0]! > 0 && settled > early) early = settled;
    if (early > 0) {
      const by = early / (model.parent?.getWorldScale(at).y ?? 1);
      this.by[0] = this.by[0]! + by;
      model.position.y += by;
      model.updateWorldMatrix(false, true);
      for (let i = 0; i < this.legs.length; i++) {
        const { joints, skin } = this.legs[i]!;
        // (As the leg stretches its foot turns with it: another look.)
        for (let look = 0, left = early * REACHES; look < LOOKS && left > 0.005; look++) {
          const over = Math.min(left, above(skin, ground));
          if (!(over > 0.005)) break;
          joints[2].getWorldPosition(at);
          at.y -= over;
          this.stands(joints, at);
          left -= over;
        }
      }
      // (Nor a knee in the ground for it: each puts the other down again a little.)
      for (let look = 0; look < LOOKS; look++) {
        for (let i = 0; i < this.legs.length; i++) {
          const { joints, shin } = this.legs[i]!;
          if (above(shin, ground) > -0.01) continue;
          joints[1].getWorldPosition(way).sub(joints[0].getWorldPosition(joint)).setY(0);
          if (way.lengthSq() > 1e-4)
            this.bends(joints[0], shin, way.normalize(), ground, 0, LEGS_GIVE);
        }
        this.up(this.legs, ground);
      }
    }
    drop[4] = Number.isNaN(was) ? 0 : Math.max(0, -early);
    const now = high + Math.max(0, early);
    drop[1] = Number.isNaN(was) || dt <= 0 ? 0 : Math.max(0, (was - now) / dt);
    drop[0] = now;
    drop[2] = Math.max(drop[2]!, drop[1]!);
    drop[3] = now - under;
  }

  /**
   * It lay on a shoulder as its arm was still in the ground: brought up, that one took the shoulder along, and
   * all of it hung over the ground for a picture. It comes down after it, no faster than it falls.
   */
  private follows(model: Object3D, ground: Ground, dt: number): void {
    const { drop } = this;
    const over = Math.min(drop[4]!, above(this.parts, ground));
    if (!(over > 0.002) || dt <= 0) return;
    const by = over / (model.parent?.getWorldScale(at).y ?? 1);
    this.by[0] = this.by[0]! - by;
    model.position.y -= by;
    model.updateWorldMatrix(false, true);
    drop[0] = drop[0]! - over;
    drop[1] = drop[1]! + over / dt;
    drop[2] = Math.max(drop[2]!, drop[1]!);
    drop[3] = drop[3]! - over;
  }

  /** Moves it up or down until the lowest of these parts of it is on the ground. */
  private comesTo(parts: readonly Part[], model: Object3D, ground: Ground): boolean {
    const over = above(parts, ground);
    if (!Number.isFinite(over)) return false;
    const by = -over / (model.parent?.getWorldScale(at).y ?? 1);
    this.by[0] = this.by[0]! + by;
    model.position.y += by;
    model.updateWorldMatrix(false, true);
    return true;
  }
}
