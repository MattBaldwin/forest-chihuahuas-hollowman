import type { Log } from '@fch/worldgen';
import {
  type BufferGeometry,
  DynamicDrawUsage,
  Group,
  InstancedBufferAttribute,
  InstancedMesh,
  Matrix4,
  Quaternion,
  type Texture,
  Vector3,
} from 'three';
import type { PbrMaps } from '../../engine/lighting/campfire-maps';
import { hash3 } from '../gathering/node-geometry';
import { createLogMaterial } from './log-material';
import {
  LOG_ASPECTS,
  LOG_MODEL_RADIUS,
  LOG_SHAPES,
  type LogDetail,
  aspectIndex,
  buildLogModel,
  modelLength,
} from './log-model';

/** Logs nearer the camera than this get the detailed model (limb stubs, round silhouette). */
export const LOG_NEAR_DISTANCE = 28;
/** Logs further than this are not drawn: the fog has long swallowed them. */
export const LOG_DRAW_DISTANCE = 120;
/** Refill the instance lists once the camera has moved this far. */
const REFRESH_DISTANCE = 4;
const DETAILS: readonly LogDetail[] = ['NEAR', 'FAR'];

export interface DeadfallView {
  /** Named `deadfall`, as are its meshes (one per model variant and detail level). */
  readonly root: Group;
  readonly meshes: readonly InstancedMesh[];
  /** Refill the instances around the camera (cheap when it has not moved far). */
  update(eye: { x: number; z: number }): void;
  /** Swap in the scanned bark set once it has loaded. */
  useBark(maps: PbrMaps): void;
  /** Logs drawn after the last update, at each detail level. */
  readonly drawn: { near: number; far: number };
  dispose(): void;
}

interface Placed {
  x: number;
  z: number;
  /** Mesh index per detail (variant × detail). */
  variant: number;
  matrix: Matrix4;
  moss: number;
  tint: number;
}

/**
 * Per-log variety (#247) from the log's own seeded worldgen values (position, feature, size):
 * which shape variant, which end lies which way, a slight roll, how mossy, how dark.
 */
function variety(log: Log) {
  const xi = Math.round(log.x * 64);
  const zi = Math.round(log.z * 64);
  const h = (k: number) => hash3(xi, zi, log.featureId, 911 + k);
  return {
    shape: Math.min(LOG_SHAPES - 1, Math.floor(h(0) * LOG_SHAPES)),
    flip: h(1) < 0.5,
    roll: (h(2) - 0.5) * 0.5,
    moss: 0.15 + h(3) * 0.8,
    tint: 0.8 + h(4) * 0.3,
  };
}

/**
 * How a log is drawn: its model variant (aspect × shape, as `buildLogModel(aspect, shape)`),
 * its world matrix, and its per-instance moss amount and bark tint.
 */
export function logInstance(log: Log): {
  variant: number;
  matrix: Matrix4;
  moss: number;
  tint: number;
} {
  const v = variety(log);
  const aspect = aspectIndex(log.length, log.radius);
  return {
    variant: aspect * LOG_SHAPES + v.shape,
    matrix: logMatrix(log, aspect, v.flip, v.roll),
    moss: v.moss,
    tint: v.tint,
  };
}

const Y = new Vector3(0, 1, 0);
const X = new Vector3(1, 0, 0);

/**
 * The world matrix of a log's model: the model's +Y axis along the log's pitched axis (the same
 * rotation as its capsule collider), its underside (+X) turned to face down, a small roll, optionally end for end (a half turn
 * about the model's down axis, which keeps the underside down), scaled to the log's radius and
 * length.
 */
export function logMatrix(log: Log, aspect: number, flip: boolean, roll: number): Matrix4 {
  const half = (Math.PI / 2 - log.pitch) / 2;
  const sh = Math.sin(half);
  const q = new Quaternion(Math.sin(log.yaw) * sh, 0, -Math.cos(log.yaw) * sh, Math.cos(half));
  // That turn takes the model's (cos yaw, 0, sin yaw) to the downward normal of the axis, so a
  // turn of −yaw about the model's axis first brings its underside (+X) there, whatever the
  // heading (#247 review: without it a log heading west lay with its underside up).
  q.multiply(new Quaternion().setFromAxisAngle(Y, roll - log.yaw));
  if (flip) q.multiply(new Quaternion().setFromAxisAngle(X, Math.PI));
  const k = log.radius / LOG_MODEL_RADIUS;
  return new Matrix4().compose(
    new Vector3(log.x, log.y, log.z),
    q,
    new Vector3(k, log.length / modelLength(aspect), k),
  );
}

/**
 * Deadfall logs (#247): instanced models, a detailed one near the camera and a light one
 * further out, each log scaled and turned from its worldgen values. Presentation only; the sim
 * collides with the log's capsule, which the model stays inside (within one radius).
 */
export function createDeadfallView(
  logs: readonly Log[],
  moss: Texture | null = null,
): DeadfallView {
  const root = new Group();
  root.name = 'deadfall';
  const mat = createLogMaterial(moss);
  const variants = LOG_ASPECTS.length * LOG_SHAPES;
  const geometries: BufferGeometry[] = [];
  const meshes: InstancedMesh[] = [];
  const placed: Placed[] = logs.map((log) => ({ x: log.x, z: log.z, ...logInstance(log) }));
  const perVariant = new Array<number>(variants).fill(0);
  for (const p of placed) perVariant[p.variant]!++;
  const attrs: InstancedBufferAttribute[] = [];
  for (const detail of DETAILS) {
    for (let a = 0; a < LOG_ASPECTS.length; a++) {
      for (let s = 0; s < LOG_SHAPES; s++) {
        const capacity = Math.max(1, perVariant[a * LOG_SHAPES + s]!);
        const g = buildLogModel(a, s, detail);
        const attr = new InstancedBufferAttribute(new Float32Array(capacity * 2), 2);
        attr.setUsage(DynamicDrawUsage);
        g.setAttribute('instanceLog', attr);
        geometries.push(g);
        attrs.push(attr);
        const mesh = new InstancedMesh(g, mat.material, capacity);
        mesh.name = 'deadfall';
        mesh.instanceMatrix.setUsage(DynamicDrawUsage);
        mesh.count = 0;
        // Instances span the draw distance; the list is culled by range.
        mesh.frustumCulled = false;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        root.add(mesh);
        meshes.push(mesh);
      }
    }
  }

  let last: { x: number; z: number } | null = null;
  const drawn = { near: 0, far: 0 };

  const view: DeadfallView = {
    root,
    meshes,
    drawn,
    update(eye) {
      if (last && Math.hypot(eye.x - last.x, eye.z - last.z) < REFRESH_DISTANCE) return;
      last = { x: eye.x, z: eye.z };
      for (const m of meshes) m.count = 0;
      drawn.near = 0;
      drawn.far = 0;
      const near2 = LOG_NEAR_DISTANCE * LOG_NEAR_DISTANCE;
      const far2 = LOG_DRAW_DISTANCE * LOG_DRAW_DISTANCE;
      for (const p of placed) {
        const dx = p.x - eye.x;
        const dz = p.z - eye.z;
        const d2 = dx * dx + dz * dz;
        if (d2 > far2) continue;
        const isNear = d2 <= near2;
        const k = (isNear ? 0 : variants) + p.variant;
        const mesh = meshes[k]!;
        const i = mesh.count++;
        mesh.setMatrixAt(i, p.matrix);
        attrs[k]!.setXY(i, p.moss, p.tint);
        if (isNear) drawn.near++;
        else drawn.far++;
      }
      for (const [k, m] of meshes.entries()) {
        m.instanceMatrix.needsUpdate = true;
        attrs[k]!.needsUpdate = true;
      }
    },
    useBark(maps) {
      mat.useBark(maps);
    },
    dispose() {
      for (const g of geometries) g.dispose();
      for (const m of meshes) m.dispose();
      mat.dispose();
      root.clear();
    },
  };
  // Until a camera reports in, draw around the camp.
  view.update({ x: 0, z: 0 });
  return view;
}
