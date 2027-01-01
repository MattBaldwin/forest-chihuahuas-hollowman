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
import { type Arm, bringWrist } from './arm-stop';
import { spread } from './drawn-hand';

/** So many places stand for the skin of each bone. */
const PLACES = 18;
/** Up again, it gives back what it was moved by this fast (m/s). */
const GIVES_BACK = 0.6;
/** So often a hand is brought up out of the ground. */
const LOOKS = 3;

interface Part {
  readonly bone: Object3D;
  readonly places: readonly Vector3[];
}

const at = new Vector3();
const read = new WeakMap<object, ReadonlyMap<number, readonly Vector3[]>>();

/** By the joint each vertex goes with most: places on the skin, in that bone's frame. */
function skinOf(mesh: SkinnedMesh): ReadonlyMap<number, readonly Vector3[]> {
  const cached = read.get(mesh.geometry);
  if (cached) return cached;
  const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
  const all = new Map<number, Vector3[]>();
  const into = mesh.skeleton.boneInverses.map((m) =>
    new Matrix4().multiplyMatrices(m, mesh.bindMatrix),
  );
  for (let v = 0; v < position!.count; v++) {
    let most = 0;
    for (let k = 1; k < 4; k++)
      if (skinWeight!.getComponent(v, k) > skinWeight!.getComponent(v, most)) most = k;
    const joint = skinIndex!.getComponent(v, most);
    if (!all.has(joint)) all.set(joint, []);
    all
      .get(joint)!
      .push(new Vector3().fromBufferAttribute(position!, v).applyMatrix4(into[joint]!));
  }
  const out = new Map([...all].map(([joint, places]) => [joint, spread(places, PLACES)] as const));
  read.set(mesh.geometry, out);
  return out;
}

/** How low the lowest place of these is (world; `Infinity`: there are none). */
function lowest(parts: readonly Part[]): number {
  let low = Infinity;
  for (let i = 0; i < parts.length; i++) {
    const { bone, places } = parts[i]!;
    for (let k = 0; k < places.length; k++)
      low = Math.min(low, at.copy(places[k]!).applyMatrix4(bone.matrixWorld).y);
  }
  return low;
}

export class BodyRests {
  private readonly parts: readonly Part[];
  private readonly arms: readonly (readonly [Arm, readonly Part[]])[];
  /** How far the body is moved for it, up positive (m). */
  private readonly by = new Float64Array(1);

  constructor(model: Object3D, arms: readonly Arm[]) {
    const held = new Set<Object3D>();
    for (const [upper] of arms) upper.traverse((o) => held.add(o));
    const parts: Part[] = [];
    const hands = arms.map((arm) => {
      const own = new Set<Object3D>();
      arm[2].traverse((o) => own.add(o));
      return [arm, own, [] as Part[]] as const;
    });
    model.traverse((o) => {
      const mesh = o as SkinnedMesh;
      if (!mesh.isSkinnedMesh || !mesh.visible) return;
      for (const [joint, places] of skinOf(mesh)) {
        const bone = mesh.skeleton.bones[joint];
        if (!bone) continue;
        if (!held.has(bone)) parts.push({ bone, places });
        for (const [, own, skin] of hands) if (own.has(bone)) skin.push({ bone, places });
      }
    });
    this.parts = parts;
    this.arms = hands.map(([arm, , skin]) => [arm, skin]);
  }

  /** `down`: it falls or lies, over ground that is `ground` high there (world). Moves `model` up or down, last of all. */
  update(down: boolean, model: Object3D, ground: number, dt: number): void {
    const { by, parts } = this;
    if (!down || !Number.isFinite(ground)) {
      const less = Math.max(0, Math.abs(by[0]!) - GIVES_BACK * dt);
      by[0] = Math.sign(by[0]!) * less;
      model.position.y += by[0];
      return;
    }
    model.updateWorldMatrix(true, true);
    const low = lowest(parts);
    if (!Number.isFinite(low)) return;
    by[0] = (ground - low) / (model.parent?.getWorldScale(at).y ?? 1);
    model.position.y += by[0];
    model.updateWorldMatrix(false, true);
    for (let i = 0; i < this.arms.length; i++) {
      const [arm, skin] = this.arms[i]!;
      // (As the arm bends the hand turns with it: a second look.)
      for (let look = 0; look < LOOKS; look++) {
        const under = ground - lowest(skin);
        if (!(under > 0.002) || under === Infinity) break;
        arm[2].getWorldPosition(at);
        at.y += under;
        bringWrist(arm, at);
      }
    }
  }
}
