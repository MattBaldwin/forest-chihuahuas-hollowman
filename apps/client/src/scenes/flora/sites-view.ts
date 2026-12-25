import type { LandmarkDef, PoiPartDef } from '@fch/content';
import type { LandmarkSite, PoiSite } from '@fch/worldgen';
import {
  type BufferGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  type Material,
  MeshStandardMaterial,
  type Object3D,
  Quaternion,
  Vector3,
} from 'three';
import { buildPlaceholderGeometry } from './prop-geometry';

/**
 * Models with more vertices than this are drawn one mesh per place. A ring-wide batch surrounds the
 * camera, so it is never out of view: every copy is drawn, behind the player and in every shadow
 * map too. That is only worth one draw call for the smallest props (#259).
 */
export const BATCH_MAX_VERTICES = 900;

export interface SitesView {
  root: Group;
  /** Solid site meshes the camera must not clip into. */
  collidables: Object3D[];
  dispose(): void;
}

/**
 * Draws points of interest (each part where worldgen put it) and landmark slots, from their
 * content placeholders: one instanced mesh per part or landmark kind (one per place for all
 * but the smallest models, `BATCH_MAX_VERTICES`).
 */
export function createSitesView(opts: {
  pois: readonly PoiSite[];
  landmarks: readonly LandmarkSite[];
  parts: readonly PoiPartDef[];
  landmarkDefs: readonly LandmarkDef[];
  /** A textured material to share (the vegetation's stone); the view does not dispose it. */
  material?: Material;
  /**
   * Shared models by part or landmark ID (built once, reused by every ring's view, #31); the
   * view does not dispose them. Without it, each view builds and owns its own.
   */
  geometries?: ReadonlyMap<string, BufferGeometry>;
}): SitesView {
  const root = new Group();
  root.name = 'sites';
  const disposables: { dispose(): void }[] = [];
  let material = opts.material;
  if (!material) {
    material = new MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
    disposables.push(material);
  }
  const collidables: Object3D[] = [];
  const m = new Matrix4();
  const q = new Quaternion();
  const one = new Vector3(1, 1, 1);
  const p = new Vector3();
  const Y = new Vector3(0, 1, 0);

  const draw = (
    name: string,
    geometry: BufferGeometry,
    spots: readonly { x: number; y: number; z: number; yaw: number }[],
    solid: boolean,
  ) => {
    if (spots.length > 1 && geometry.attributes.position!.count > BATCH_MAX_VERTICES) {
      for (const spot of spots) draw(name, geometry, [spot], solid);
      return;
    }
    const mesh = new InstancedMesh(geometry, material, spots.length);
    mesh.name = name;
    spots.forEach((s, i) => {
      q.setFromAxisAngle(Y, s.yaw);
      mesh.setMatrixAt(i, m.compose(p.set(s.x, s.y, s.z), q, one));
    });
    mesh.computeBoundingSphere();
    // Placed once and never moved.
    mesh.matrixAutoUpdate = false;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    root.add(mesh);
    disposables.push(mesh);
    if (solid) collidables.push(mesh);
  };
  // A shared model, or one this view builds (and so disposes).
  const model = (id: string, placeholder: Parameters<typeof buildPlaceholderGeometry>[0]) => {
    const shared = opts.geometries?.get(id);
    if (shared) return shared;
    const own = buildPlaceholderGeometry(placeholder);
    disposables.push(own);
    return own;
  };

  const byPart = new Map<string, { x: number; y: number; z: number; yaw: number }[]>();
  for (const site of opts.pois) {
    for (const part of site.parts) {
      const list = byPart.get(part.part) ?? [];
      list.push(part);
      byPart.set(part.part, list);
    }
  }
  for (const [id, spots] of byPart) {
    const def = opts.parts.find((d) => d.id === id);
    if (!def) continue;
    draw(`poi-part:${id}`, model(id, def.placeholder), spots, def.blocker !== undefined);
  }
  const byLandmark = new Map<string, LandmarkSite[]>();
  for (const l of opts.landmarks)
    byLandmark.set(l.landmark, [...(byLandmark.get(l.landmark) ?? []), l]);
  for (const [id, spots] of byLandmark) {
    const def = opts.landmarkDefs.find((d) => d.id === id);
    if (!def) continue;
    draw(`landmark:${id}`, model(id, def.placeholder), spots, true);
  }
  return {
    root,
    collidables,
    dispose() {
      for (const d of disposables) d.dispose();
    },
  };
}
