/**
 * The speed test's switches into the game scene (#412): each part of the frame off and on again
 * while the game runs. Nothing is disposed or rebuilt: what is switched off is taken off every
 * layer (so neither the picture nor the shadow pass draws it) and given its layers back after.
 */
import {
  Box3,
  MeshLambertMaterial,
  type InstancedMesh,
  type Material,
  type Mesh,
  type Object3D,
  type SkinnedMesh,
  type WebGLRenderer,
} from 'three';
import type { SceneParts, ScenePart } from '../engine/perf/scene-director';

/** Scattered things at most this tall (metres, as modelled) are ground cover; taller are trees. */
export const GROUND_COVER_HEIGHT = 2.5;

export interface ScenePartsDeps {
  three: WebGLRenderer;
  /** What the forest's scattered plants hang under (the look trial's scatter), if drawn. */
  plants(): readonly Object3D[];
  /** The scene's people: player and wild views. Skinned meshes anywhere under `scene` count too. */
  people(): readonly Object3D[];
  scene: Object3D;
  /** The render scale now, and a way to set it. */
  scale(): number;
  setScale(scale: number): void;
  setPost(on: boolean): void;
  setSimulation(on: boolean): void;
  /** Take in the simulation's messages (snapshots, motion, events), or drop them unread. */
  setMessages(on: boolean): void;
}

/** The render scales of the clock test's `lowScale` and `tinyScale` (#412). */
export const LOW_SCALE = 0.6;
export const TINY_SCALE = 0.15;

/** What of each thinned part's meshes is drawn. */
const THIN: Partial<Record<ScenePart, number>> = {
  plantsHalf: 0.5,
  coverQuarter: 0.25,
  treesHalf: 0.5,
};
/** Its own draw hooks, given back when the part is whole again. */
type Hooks = Pick<InstancedMesh, 'onBeforeRender' | 'onAfterRender'>;

/**
 * Draws `share` of what the forest put in `m` this frame, for the picture and its shadow alike: the
 * count is given back straight after each draw (the forest sets it as it likes).
 */
function thin(m: InstancedMesh, share: number): Hooks {
  const own = { onBeforeRender: m.onBeforeRender, onAfterRender: m.onAfterRender };
  let full = 0;
  m.onBeforeRender = function (...args) {
    own.onBeforeRender.apply(this, args);
    full = m.count;
    m.count = Math.ceil(full * share);
  };
  m.onAfterRender = function (...args) {
    m.count = full;
    own.onAfterRender.apply(this, args);
  };
  return own;
}

/** Whether a scattered model is ground cover (else a tree), by its modelled height. */
export function isGroundCover(object: Object3D, box = new Box3()): boolean {
  const geometry = (
    object as { geometry?: { boundingBox: Box3 | null; computeBoundingBox(): void } }
  ).geometry;
  if (!geometry) return false;
  if (!geometry.boundingBox) geometry.computeBoundingBox();
  box.copy(geometry.boundingBox!);
  return box.max.y - box.min.y <= GROUND_COVER_HEIGHT;
}

export function sceneParts(deps: ScenePartsDeps): SceneParts {
  const hidden = new Map<ScenePart, Map<Object3D, number>>();
  let baseScale = 1;
  /** The scale before each scale part, given back when it is on again. */
  const scaledFrom = new Map<ScenePart, number>();
  const thinned = new Map<ScenePart, Map<InstancedMesh, Hooks>>();
  /** Each swapped mesh's own material and shadow, given back. */
  const plain = new Map<Mesh, { material: Mesh['material']; receiveShadow: boolean }>();
  const plainOf = new Map<Material, MeshLambertMaterial>();
  const cut = new Set<Material>();
  const meshesUnder = (roots: readonly Object3D[], keep: (o: Object3D) => boolean) => {
    const out: Object3D[] = [];
    for (const root of roots)
      root.traverse((o) => {
        if ((o as { isMesh?: boolean }).isMesh && keep(o)) out.push(o);
      });
    return out;
  };
  const objects = (part: ScenePart): Object3D[] => {
    const box = new Box3();
    switch (part) {
      case 'groundCover':
        return meshesUnder(deps.plants(), (o) => isGroundCover(o, box));
      case 'trees':
        return meshesUnder(deps.plants(), (o) => !isGroundCover(o, box));
      case 'people': {
        const skinned: Object3D[] = [];
        deps.scene.traverse((o) => {
          if ((o as SkinnedMesh).isSkinnedMesh) skinned.push(o);
        });
        return [...new Set([...deps.people(), ...skinned])];
      }
      default:
        return [];
    }
  };
  return {
    set(part, on) {
      switch (part) {
        case 'shadows':
          // The shadow pass is skipped; the map drawn last is still read.
          deps.three.shadowMap.autoUpdate = on;
          if (on) deps.three.shadowMap.needsUpdate = true;
          return;
        case 'post':
          deps.setPost(on);
          return;
        case 'simulation':
          deps.setSimulation(on);
          return;
        case 'messages':
          deps.setMessages(on);
          return;
        case 'halfResolution':
          if (!on) baseScale = deps.scale();
          deps.setScale(on ? baseScale : baseScale / 2);
          return;
        case 'lowScale':
        case 'tinyScale':
          if (!on) {
            if (!scaledFrom.has(part)) scaledFrom.set(part, deps.scale());
            deps.setScale(part === 'lowScale' ? LOW_SCALE : TINY_SCALE);
          } else if (scaledFrom.has(part)) {
            deps.setScale(scaledFrom.get(part)!);
            scaledFrom.delete(part);
          }
          return;
        case 'plantsHalf':
        case 'coverQuarter':
        case 'treesHalf': {
          if (!on) {
            if (thinned.has(part)) return;
            const box = new Box3();
            const keep =
              part === 'plantsHalf'
                ? () => true
                : part === 'coverQuarter'
                  ? (o: Object3D) => isGroundCover(o, box)
                  : (o: Object3D) => !isGroundCover(o, box);
            const meshes = meshesUnder(deps.plants(), (o) => 'isInstancedMesh' in o && keep(o));
            thinned.set(
              part,
              new Map(
                meshes.map((m) => [m as InstancedMesh, thin(m as InstancedMesh, THIN[part]!)]),
              ),
            );
          } else {
            for (const [m, hooks] of thinned.get(part) ?? []) Object.assign(m, hooks);
            thinned.delete(part);
          }
          return;
        }
        case 'coverPlain': {
          if (!on) {
            const box = new Box3();
            for (const o of meshesUnder(deps.plants(), (x) => isGroundCover(x, box))) {
              const mesh = o as Mesh;
              const was = mesh.material;
              if (plain.has(mesh) || Array.isArray(was)) continue;
              plain.set(mesh, { material: was, receiveShadow: mesh.receiveShadow });
              const from = was as Material & Partial<MeshLambertMaterial>;
              let to = plainOf.get(from);
              if (!to) {
                to = new MeshLambertMaterial({
                  color: from.color,
                  map: from.map ?? null,
                  alphaTest: from.alphaTest,
                  alphaToCoverage: from.alphaToCoverage,
                  vertexColors: from.vertexColors,
                  side: from.side,
                  fog: false,
                });
                plainOf.set(from, to);
              }
              mesh.material = to;
              mesh.receiveShadow = false;
            }
          } else {
            for (const [mesh, was] of plain) Object.assign(mesh, was);
            plain.clear();
            for (const m of plainOf.values()) m.dispose();
            plainOf.clear();
          }
          return;
        }
        case 'alphaCut':
          if (!on) {
            for (const o of meshesUnder(deps.plants(), () => true)) {
              const list = (o as Mesh).material;
              for (const m of Array.isArray(list) ? list : [list])
                if (m.alphaToCoverage && !cut.has(m)) {
                  cut.add(m);
                  m.alphaToCoverage = false;
                  m.needsUpdate = true;
                }
            }
          } else {
            for (const m of cut) {
              m.alphaToCoverage = true;
              m.needsUpdate = true;
            }
            cut.clear();
          }
          return;
      }
      if (!on) {
        const masks = new Map<Object3D, number>();
        // Layers are each object's own, not inherited: every object under each root goes.
        for (const root of objects(part))
          root.traverse((o) => {
            if (masks.has(o)) return;
            masks.set(o, o.layers.mask);
            o.layers.mask = 0;
          });
        hidden.set(part, masks);
      } else {
        for (const [o, mask] of hidden.get(part) ?? []) o.layers.mask = mask;
        hidden.delete(part);
      }
    },
  };
}
