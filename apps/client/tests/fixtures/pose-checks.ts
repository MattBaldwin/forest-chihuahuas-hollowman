/**
 * Pose checks on the real player rigs (#198), CPU-skinned in Node: how far the arms and hands
 * sink into the torso, and how far the lowest sole is off the ground.
 */
import { Matrix4, type Mesh, type Object3D, type SkinnedMesh, Vector3 } from 'three';

/** A body part read as a solid round its axis bone: the vertices skinned mostly to `bones`. */
interface Solid {
  axis: string;
  bones: readonly string[];
}

/** The torso (hips to chest) and each thigh. */
const SOLIDS: readonly Solid[] = [
  { axis: 'Torso', bones: ['Hips', 'Abdomen', 'Torso', 'Chest'] },
  { axis: 'UpperLegL', bones: ['UpperLegL'] },
  { axis: 'UpperLegR', bones: ['UpperLegR'] },
];
const ARM = ['LowerArm', 'Hand', 'Index', 'Middle', 'Ring', 'Pinky', 'Thumb'];

function boneGroup(name: string, prefixes: readonly string[]): boolean {
  return prefixes.some((p) => name === p || name.startsWith(p));
}

interface Classified {
  mesh: SkinnedMesh;
  /** Per solid, its vertices. */
  solids: number[][];
  arms: number[];
}

const classified = new WeakMap<Object3D, Classified[]>();

/** Vertices skinned mostly to each solid, and to the forearms and hands. */
export function classify(model: Object3D): Classified[] {
  const cached = classified.get(model);
  if (cached) return cached;
  const out: Classified[] = [];
  model.traverse((o) => {
    const mesh = o as SkinnedMesh;
    if (!mesh.isSkinnedMesh || !mesh.visible) return;
    const idx = mesh.geometry.getAttribute('skinIndex');
    const wts = mesh.geometry.getAttribute('skinWeight');
    if (!idx || !wts) return;
    const c: Classified = { mesh, solids: SOLIDS.map(() => []), arms: [] };
    for (let i = 0; i < idx.count; i++) {
      let best = 0;
      let joint = -1;
      for (let k = 0; k < 4; k++) {
        if (wts.getComponent(i, k) > best) {
          best = wts.getComponent(i, k);
          joint = idx.getComponent(i, k);
        }
      }
      const name = mesh.skeleton.bones[joint]?.name ?? '';
      const s = SOLIDS.findIndex((solid) => solid.bones.includes(name));
      if (s >= 0) c.solids[s]!.push(i);
      else if (boneGroup(name, ARM)) c.arms.push(i);
    }
    out.push(c);
  });
  classified.set(model, out);
  return out;
}

const HEIGHT_BIN = 0.03;
const ANGLE_BINS = 24;

/**
 * The deepest any forearm, hand or held-prop vertex sits inside the torso or a thigh (metres; 0
 * when none does). Each part is read as a star-shaped solid round its axis bone: per height band
 * and direction, its outermost vertex. A vertex inside that radius by more than `skin` (the
 * cloth's own thickness) is clipping. `props` are extra meshes held in the hands (the
 * flashlight), tested like the hands.
 */
export function armPenetration(model: Object3D, skin = 0.01, props: readonly Mesh[] = []): number {
  model.updateMatrixWorld(true);
  const parts = classify(model);
  const v = new Vector3();
  const key = (y: number, a: number) => Math.round(y / HEIGHT_BIN) * 100 + a;
  const angleBin = (x: number, z: number) =>
    Math.floor(((Math.atan2(z, x) + Math.PI) / (2 * Math.PI)) * ANGLE_BINS) % ANGLE_BINS;
  for (const { mesh } of parts) mesh.skeleton.update();
  // Points to test, in world space.
  const points: Vector3[] = [];
  for (const { mesh, arms } of parts)
    for (const i of arms)
      points.push(mesh.getVertexPosition(i, new Vector3()).applyMatrix4(mesh.matrixWorld));
  for (const prop of props) {
    prop.updateMatrixWorld(true);
    const pos = prop.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++)
      points.push(new Vector3().fromBufferAttribute(pos, i).applyMatrix4(prop.matrixWorld));
  }
  let worst = 0;
  SOLIDS.forEach((solid, s) => {
    const axisBone = model.getObjectByName(solid.axis);
    if (!axisBone) return;
    const toAxis = new Matrix4().copy(axisBone.matrixWorld).invert();
    // The bone frame is in the armature's units (centimetres): measure in metres.
    const unit = new Vector3().setFromMatrixScale(axisBone.matrixWorld).x;
    const radius = new Map<number, number>();
    for (const c of parts) {
      for (const i of c.solids[s]!) {
        c.mesh
          .getVertexPosition(i, v)
          .applyMatrix4(c.mesh.matrixWorld)
          .applyMatrix4(toAxis)
          .multiplyScalar(unit);
        const r = Math.hypot(v.x, v.z);
        const k = key(v.y, angleBin(v.x, v.z));
        if (r > (radius.get(k) ?? 0)) radius.set(k, r);
      }
    }
    // A low-poly mesh leaves gaps between vertices: read each bin as the largest radius within
    // two bins round and one band up or down.
    const filled = (y: number, a: number): number | undefined => {
      let best: number | undefined;
      const band = Math.round(y / HEIGHT_BIN);
      for (let db = -1; db <= 1; db++)
        for (let da = -2; da <= 2; da++) {
          const r = radius.get((band + db) * 100 + ((a + da + ANGLE_BINS) % ANGLE_BINS));
          if (r !== undefined && (best === undefined || r > best)) best = r;
        }
      return best;
    };
    for (const p of points) {
      v.copy(p).applyMatrix4(toAxis).multiplyScalar(unit);
      const limit = filled(v.y, angleBin(v.x, v.z));
      if (limit === undefined) continue;
      const depth = limit - skin - Math.hypot(v.x, v.z);
      if (depth > worst) worst = depth;
    }
  });
  return worst;
}
