import type { Appearance } from '@fch/protocol';
import type { Figure } from '@fch/content';
import {
  type BufferGeometry,
  Color,
  Float32BufferAttribute,
  type Material,
  Matrix4,
  type Mesh,
  type Object3D,
  PropertyBinding,
  Vector3,
  BufferGeometry as Geometry,
} from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { aimBone } from './ik';
import { PlayerView } from './player-view';
import type { LoadedPlayerRigs } from './rig-loader';

/**
 * A body that will never move again: the player rig posed once and baked to a plain mesh in the
 * layout of `buildPlaceholderGeometry` (position, normal, uv, colour), so it draws in the same
 * batch and shader as the props around it: no skeleton, no material of its own (#259).
 */

/** Turn `bone` until `child` lies along `dir`: x to the body's left, y up, z the way it faces. */
type Aim = readonly [bone: string, child: string, dir: readonly [number, number, number]];

/** Parents before children. Limbs are uneven: nobody goes limp symmetrically. */
const POSES: Readonly<Record<Figure['pose'], readonly Aim[]>> = {
  // Folded over its own lap, face hidden, hands fallen open on the ground.
  SITTING: [
    ['Abdomen', 'Torso', [0.03, 0.93, 0.36]],
    ['Torso', 'Neck', [0.1, 0.72, 0.68]],
    ['Neck', 'Head', [0.12, 0.05, 1]],
    ['UpperLeg.L', 'LowerLeg.L', [0.42, 0.16, 0.9]],
    ['LowerLeg.L', 'Foot.L', [-0.1, -0.24, 0.96]],
    ['UpperLeg.R', 'LowerLeg.R', [-0.3, 0.05, 0.95]],
    ['LowerLeg.R', 'Foot.R', [-0.18, -0.12, 0.98]],
    ['UpperArm.L', 'LowerArm.L', [0.3, -0.9, 0.3]],
    ['LowerArm.L', 'Hand.L', [0.12, -0.72, 0.68]],
    ['UpperArm.R', 'LowerArm.R', [-0.36, -0.88, 0.18]],
    ['LowerArm.R', 'Hand.R', [0.1, -0.78, 0.62]],
  ],
  // Straight out on its back (posed standing, then laid down), the head rolled to one side.
  LYING: [
    ['Neck', 'Head', [0.2, 0.98, 0.05]],
    ['UpperArm.L', 'LowerArm.L', [0.3, -0.95, 0.02]],
    ['LowerArm.L', 'Hand.L', [-0.1, -0.98, 0.16]],
    ['UpperArm.R', 'LowerArm.R', [-0.3, -0.95, 0.02]],
    ['LowerArm.R', 'Hand.R', [0.1, -0.98, 0.16]],
  ],
};

function pose(model: Object3D, aims: readonly Aim[]): void {
  const find = (name: string) => model.getObjectByName(PropertyBinding.sanitizeNodeName(name));
  const from = new Vector3();
  const child = new Vector3();
  const to = new Vector3();
  model.updateMatrixWorld(true);
  for (const [name, next, [x, y, z]] of aims) {
    const bone = find(name);
    const end = find(next);
    if (!bone || !end) continue;
    bone.getWorldPosition(from);
    end.getWorldPosition(child);
    // The body faces -Z, with its left hand at -X.
    aimBone(bone, from, child, to.set(-x, y, -z).add(from));
  }
}

/** Smooth normals across seams: vertices in one place share one normal. */
function smoothNormals(p: Float32Array): Float32Array {
  const sums = new Map<string, Vector3>();
  const keys: string[] = [];
  const [a, b, c] = [new Vector3(), new Vector3(), new Vector3()];
  for (let i = 0; i < p.length; i += 9) {
    a.fromArray(p, i);
    b.fromArray(p, i + 3).sub(a);
    c.fromArray(p, i + 6).sub(a);
    b.cross(c);
    for (let k = 0; k < 9; k += 3) {
      const key = [0, 1, 2].map((j) => Math.round(p[i + k + j]! * 5000)).join();
      keys.push(key);
      const s = sums.get(key);
      if (s) s.add(b);
      else sums.set(key, b.clone());
    }
  }
  for (const s of sums.values()) s.normalize();
  const out = new Float32Array(p.length);
  keys.forEach((k, i) => sums.get(k)!.toArray(out, i * 3));
  return out;
}

/** Vertices closer than this (metres) become one: a still body needs no more detail. */
const WELD = 0.012;

/**
 * The triangles left when each vertex moves to the first one found in its cell: the dense face,
 * hair and hands lose most of theirs, the clothes few. Returns the corners to keep, and moves
 * `p` in place.
 */
function weld(p: Float32Array): number[] {
  const first = new Map<string, number>();
  const cell: number[] = [];
  for (let i = 0; i < p.length; i += 3) {
    const key = [0, 1, 2].map((k) => Math.round(p[i + k]! / WELD)).join();
    const at = first.get(key) ?? i;
    if (at === i) first.set(key, i);
    else p.copyWithin(i, at, at + 3);
    cell.push(at);
  }
  const keep: number[] = [];
  for (let t = 0; t < cell.length; t += 3) {
    const [a, b, c] = [cell[t], cell[t + 1], cell[t + 2]];
    if (a !== b && b !== c && a !== c) keep.push(t, t + 1, t + 2);
  }
  return keep;
}

/** The chosen corners of a flat attribute array. */
function pick(from: Float32Array, size: number, keep: readonly number[]): Float32Array {
  const out = new Float32Array(keep.length * size);
  keep.forEach((v, i) => {
    for (let k = 0; k < size; k++) out[i * size + k] = from[v * size + k]!;
  });
  return out;
}

function shownIn(o: Object3D, root: Object3D): boolean {
  for (let n: Object3D | null = o; n && n !== root.parent; n = n.parent)
    if (!n.visible) return false;
  return true;
}

/** Pose and bake a body wearing `appearance`. The rigs are only read. */
export function bakeFigure(
  rigs: LoadedPlayerRigs,
  appearance: Appearance,
  figure: Figure,
): BufferGeometry {
  const view = new PlayerView(rigs);
  view.setAppearance(appearance);
  pose(view.root, POSES[figure.pose]);
  const parts: BufferGeometry[] = [];
  const v = new Vector3();
  view.root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh || mesh.userData.fchDepthTwin === true || !shownIn(mesh, view.root)) return;
    const material = mesh.material as Material & { color?: Color; transparent: boolean };
    const g = mesh.geometry;
    const n = g.index ? g.index.count : g.attributes.position!.count;
    const position = new Float32Array(n * 3);
    const uv = new Float32Array(n * 2);
    const color = new Float32Array(n * 3);
    // Eyes gone to dark hollows; everything else keeps the colour the appearance gave it.
    const c =
      material.name.startsWith('Eye') && material.name !== 'Eyebrows'
        ? new Color('#0a0a0a')
        : (material.color ?? new Color(1, 1, 1));
    for (let i = 0; i < n; i++) {
      const at = g.index ? g.index.getX(i) : i;
      mesh
        .getVertexPosition(at, v)
        .applyMatrix4(mesh.matrixWorld)
        .toArray(position, i * 3);
      uv[i * 2] = v.x * 1.7 + v.z;
      uv[i * 2 + 1] = v.y * 1.7 + v.z * 0.6;
      c.toArray(color, i * 3);
    }
    const keep = weld(position);
    const kept = pick(position, 3, keep);
    const part = new Geometry();
    part.setAttribute('position', new Float32BufferAttribute(kept, 3));
    part.setAttribute('normal', new Float32BufferAttribute(smoothNormals(kept), 3));
    part.setAttribute('uv', new Float32BufferAttribute(pick(uv, 2, keep), 2));
    part.setAttribute('color', new Float32BufferAttribute(pick(color, 3, keep), 3));
    parts.push(part);
  });
  view.dispose();
  const body = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (figure.pose === 'LYING') body.applyMatrix4(new Matrix4().makeRotationX(Math.PI / 2));
  else body.applyMatrix4(new Matrix4().makeRotationY(Math.PI));
  // It rests on its lowest point, a little sunk in: soft things do not balance on the ground.
  body.computeBoundingBox();
  const { min, max } = body.boundingBox!;
  body.translate(
    figure.pose === 'LYING' ? -(min.x + max.x) / 2 : 0,
    -min.y - 0.02,
    figure.pose === 'LYING' ? -(min.z + max.z) / 2 : 0,
  );
  body.rotateY(figure.yaw);
  body.translate(...figure.at);
  return body;
}
