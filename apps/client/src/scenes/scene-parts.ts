/**
 * The speed test's switches into the game scene (#412): each part of the frame off and on again
 * while the game runs. Nothing is disposed or rebuilt: what is switched off is taken off every
 * layer (so neither the picture nor the shadow pass draws it) and given its layers back after.
 */
import { Box3, type Object3D, type SkinnedMesh, type WebGLRenderer } from 'three';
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
