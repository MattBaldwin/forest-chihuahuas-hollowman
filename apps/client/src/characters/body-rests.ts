/**
 * One struck down rests on the ground with what is lowest of it as it is drawn (#440). Its fall is a clip
 * that was fitted to the ground when it was loaded (`body-ground.ts`), on whatever was lowest there: for a
 * third of a second that was one stiff arm. Anything that posed the body besides moved that arm away, and
 * the whole body hung 25 cm over the grass; or it put the feet 12 cm into it. An arm carries nobody: it is
 * the legs, the trunk and the head that come to lie, and a hand that would be under the ground is brought up.
 *
 * Where the skin is, is read once per model. Nothing is allocated per frame.
 */
import { Matrix4, type Object3D, type SkinnedMesh, Vector3 } from 'three';
import { type Arm, bringWrist, type Trunk } from './arm-stop';
import type { GroundAt } from './ground-contact';

type Ground = NonNullable<GroundAt>;
import { spread } from './drawn-hand';

/** So many places stand for the skin of each bone. */
const PLACES = 30;
/** Up again, it gives back what it was moved by this fast (m/s). */
const GIVES_BACK = 0.6;
/** When a hand left in the air goes down, from the hit on (s). */
const DROPS = [0.3, 0.9] as const;
/** It lies so high over the ground (m): pressed down to it, its forearm was in it. */
const LIGHTLY = 0.04;
/** So near the line from its hips to its head a hand lies on its body (m). */
const ITS_BODY = 0.24;
/** So often a hand is brought up out of the ground. */
const LOOKS = 3;

interface Limb {
  readonly joints: Arm;
  readonly own: ReadonlySet<Object3D>;
  readonly skin: Part[];
}

/** A place on the skin, as it goes with the two bones that hold it most: in the frame of each. */
interface Place {
  readonly joints: readonly [number, number];
  readonly at: readonly [Vector3, Vector3];
  /** How much of it goes with the second. */
  readonly other: number;
}
interface Part {
  readonly places: readonly Place[];
  /** The bones of the body these belong to. */
  readonly bones: readonly Object3D[];
}

const at = new Vector3();
const second = new Vector3();
const low = new Vector3();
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
  const order = [0, 1, 2, 3];
  const strongest = (v: number) => {
    order.sort((a, b) => skinWeight!.getComponent(v, b) - skinWeight!.getComponent(v, a));
    return [order[0]!, order[1]!] as const;
  };
  for (let v = 0; v < position!.count; v++) {
    const joint = skinIndex!.getComponent(v, strongest(v)[0]);
    if (!all.has(joint)) all.set(joint, new Map());
    all.get(joint)!.set(new Vector3().fromBufferAttribute(position!, v), v);
  }
  const out = new Map<number, readonly Place[]>();
  for (const [joint, own] of all) {
    const places = spread([...own.keys()], PLACES).map((p): Place => {
      const v = own.get(p)!;
      const [a, b] = strongest(v);
      const joints = [skinIndex!.getComponent(v, a), skinIndex!.getComponent(v, b)] as const;
      const [much, less] = [skinWeight!.getComponent(v, a), skinWeight!.getComponent(v, b)];
      return {
        joints,
        at: [p.clone().applyMatrix4(into[joints[0]]!), p.clone().applyMatrix4(into[joints[1]]!)],
        other: less / (much + less),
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
    low.y = Infinity;
    for (let k = 0; k < places.length; k++) {
      const place = places[k]!;
      at.copy(place.at[0]).applyMatrix4(bones[place.joints[0]]!.matrixWorld);
      second.copy(place.at[1]).applyMatrix4(bones[place.joints[1]]!.matrixWorld);
      at.lerp(second, place.other);
      if (at.y < low.y) low.copy(at);
    }
    const under = ground(low.x, low.z);
    if (Number.isFinite(under)) least = Math.min(least, low.y - under);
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
  /** Since it was struck down (s). */
  private readonly fallen = new Float64Array(1);
  /** How far the body is moved for it, up positive (m). */
  private readonly by = new Float64Array(1);

  private readonly hips: Object3D;
  private readonly head: Object3D;

  constructor(model: Object3D, trunk: Trunk, arms: readonly Arm[], legs: readonly Arm[]) {
    this.hips = trunk.hips;
    this.head = trunk.head;
    const held = new Set<Object3D>();
    for (const [upper] of arms) upper.traverse((o) => held.add(o));
    const parts: Part[] = [];
    const limb = (joints: Arm) => {
      const own = new Set<Object3D>();
      joints[2].traverse((o) => own.add(o));
      return { joints, own, skin: [] as Part[] };
    };
    this.arms = arms.map(limb);
    this.legs = legs.map(limb);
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
          parts.push({ bones, places: places.filter((p) => p.at[0].length() < half) });
        }
        for (const { own, skin } of [...this.arms, ...this.legs])
          if (own.has(bone)) skin.push({ bones, places });
      }
    });
    this.parts = parts;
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
        bringWrist(joints, at);
      }
    }
  }

  /** A hand that is still in the air comes down last, and lies there; not one that is on its own body. */
  private drops(ground: Ground): void {
    const u = Math.min(1, Math.max(0, (this.fallen[0]! - DROPS[0]) / (DROPS[1] - DROPS[0])));
    const much = u * u * (3 - 2 * u);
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

  /** `down`: it falls or lies, on this ground. Moves `model` up or down, last of all. */
  update(down: boolean, model: Object3D, groundAt: GroundAt | null, dt: number): void {
    const { by, parts } = this;
    if (!down) {
      this.fallen[0] = 0;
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
    const over = above(parts, ground);
    if (!Number.isFinite(over)) return;
    by[0] = -over / (model.parent?.getWorldScale(at).y ?? 1);
    model.position.y += by[0];
    model.updateWorldMatrix(false, true);
    this.up(this.arms, ground);
    this.fallen[0] = this.fallen[0]! + dt;
    this.drops(ground);
  }
}
