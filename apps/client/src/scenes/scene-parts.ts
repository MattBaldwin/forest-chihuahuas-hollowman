/**
 * The speed test's switches into the game scene (#412): each part of the frame off and on again
 * while the game runs. Nothing is disposed or rebuilt: what is switched off is taken off every
 * layer (so neither the picture nor the shadow pass draws it) and given its layers back after.
 */
import { nearFirst } from './look-trial/flag';
import {
  Box3,
  type BufferGeometry,
  MeshBasicMaterial,
  MeshLambertMaterial,
  type Scene,
  type InstancedMesh,
  type Material,
  type Mesh,
  type Object3D,
  type SkinnedMesh,
  type WebGLRenderer,
} from 'three';
import { overlayQuery } from '../engine/perf/overlay-query';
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
  /** The forest drawn nearest first, or in its own order (#419); absent without the forest. */
  setNearFirst?(on: boolean): void;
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
/** The shadow code compiled out of a shader (as `&cover=unshaded`'s material does it). */
export const UNSHADED = '#undef USE_SHADOWMAP\n';

/**
 * The same material with no shadow lookups: its own program, the shadow code compiled out of both
 * shaders. The original is left as it is (the crowns share it with the cover).
 */
export function unshadedTwin(from: Material): Material {
  const twin = new (from.constructor as new () => Material)().copy(from);
  twin.onBeforeCompile = (shader, renderer) => {
    from.onBeforeCompile(shader, renderer);
    shader.vertexShader = UNSHADED + shader.vertexShader;
    shader.fragmentShader = UNSHADED + shader.fragmentShader;
  };
  twin.customProgramCacheKey = () => `${from.customProgramCacheKey()}|unshaded`;
  return twin;
}

/**
 * The forest's leaf cards (cut out of a leaf atlas: `&cover=unshaded` changes only these). Stones,
 * wood and the old world's plants among the low meshes keep their own materials.
 */
export function isLeafCard(m: Material): boolean {
  return (
    m.customProgramCacheKey().startsWith('look-trial|') &&
    (m as Material & { map?: unknown }).map != null &&
    m.alphaTest > 0
  );
}

/**
 * The forest's solid plants under `&grass=opaque` (#419), each with the leaf card it stands in for.
 * A solid material is drawn from the leaf atlas but cuts nothing away (alpha test 0), so it is told
 * by sharing a leaf card's atlas; stones and wood have no leaf card with their map.
 */
export function solidLeaves(materials: Iterable<Material>): Map<Material, Material> {
  const all = [...materials];
  const card = new Map<unknown, Material>();
  for (const m of all) if (isLeafCard(m)) card.set((m as Material & { map?: unknown }).map, m);
  const out = new Map<Material, Material>();
  for (const m of all) {
    const leaf = card.get((m as Material & { map?: unknown }).map);
    if (leaf && m.alphaTest === 0 && m.customProgramCacheKey().startsWith('look-trial|'))
      out.set(m, leaf);
  }
  return out;
}

/** Within this distance (m) cover keeps the forest's nine-tap shadow filter (`coverFarShade`). */
export const NEAR_SHADE_M = 15;
const NINE_TAPS = `    shadow = 0.0;
    for ( int j = 0; j < 3; j ++ )
      for ( int i = 0; i < 3; i ++ )
        shadow += wu[ i ] * wv[ j ] * texture( shadowMap, vec3( base + vec2( du[ i ], dv[ j ] ), shadowCoord.z ) );
    shadow /= 144.0;`;

/** The forest's shadow filter with one hardware sample instead of nine beyond `NEAR_SHADE_M`. */
export function farShade(fragmentShader: string): string {
  if (!fragmentShader.includes(NINE_TAPS)) {
    // Not thrown: this runs inside a frame. The row then measures the cover as it is.
    console.error('coverFarShade: the forest changed its shadow filter; the cover is drawn as is');
    return fragmentShader;
  }
  return fragmentShader.replace(
    NINE_TAPS,
    `    if ( length( vViewPosition ) > ${NEAR_SHADE_M.toFixed(1)} ) shadow = texture( shadowMap, shadowCoord.xyz );
    else {
${NINE_TAPS}
    }`,
  );
}

/** The same material with its shadow filter cheap from `NEAR_SHADE_M` on: its own program. */
export function farShadeTwin(from: Material): Material {
  const twin = new (from.constructor as new () => Material)().copy(from);
  twin.onBeforeCompile = (shader, renderer) => {
    from.onBeforeCompile(shader, renderer);
    shader.fragmentShader = farShade(shader.fragmentShader);
  };
  twin.customProgramCacheKey = () => `${from.customProgramCacheKey()}|far-shade`;
  return twin;
}

/**
 * A plant's vertex shader without its wind: the wind's sway is multiplied by nothing, so the
 * compiler drops the work that makes it (the speed test's `plantsStill`).
 */
export function still(vertexShader: string): string {
  // The sway is `aWind`, or `bend` where a leaf takes its bough's (#419).
  return vertexShader.replace(
    /transformed\.xz \+= (aWind|bend) \*/g,
    'transformed.xz += 0.0 * $1 *',
  );
}

/** The WebGL 2 calls that draw (`draws` off drops them). */
const DRAW_CALLS = [
  'drawArrays',
  'drawElements',
  'drawArraysInstanced',
  'drawElementsInstanced',
  'drawRangeElements',
] as const;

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
  /** The context's draw calls while `draws` is off, given back after. */
  const drawn = new Map<string, { own: boolean; fn: unknown }>();
  let plainAll: MeshBasicMaterial | null = null;
  /** Each stilled material's own compile hooks, given back. */
  const stilled = new Map<Material, Pick<Material, 'onBeforeCompile' | 'customProgramCacheKey'>>();
  /** Each unshaded cover mesh's own material, and the unshaded twin of each material. */
  const twinned = {
    coverShaded: new Map<Mesh, Material>(),
    coverFarShade: new Map<Mesh, Material>(),
  };
  const twinsOf = {
    coverShaded: new Map<Material, Material>(),
    coverFarShade: new Map<Material, Material>(),
  };
  /** Each solid plant mesh's own material while `grassOpaque` is off. */
  const unsolid = new Map<Mesh, Material>();
  /** Each halved geometry's own draw range, given back. */
  const halved = new Map<BufferGeometry, { start: number; count: number }>();
  const plantMaterials = () => {
    const out = new Set<Material>();
    for (const o of meshesUnder(deps.plants(), () => true)) {
      const list = (o as Mesh).material;
      for (const m of Array.isArray(list) ? list : [list]) out.add(m);
    }
    return out;
  };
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
        case 'draws': {
          const gl = deps.three.getContext() as unknown as Record<string, unknown>;
          if (!on) {
            for (const name of DRAW_CALLS)
              if (!drawn.has(name) && typeof gl[name] === 'function') {
                drawn.set(name, { own: Object.hasOwn(gl, name), fn: gl[name] });
                gl[name] = () => undefined;
              }
          } else {
            for (const [name, { own, fn }] of drawn)
              if (own) gl[name] = fn;
              else delete gl[name];
            drawn.clear();
          }
          return;
        }
        case 'shading': {
          const scene = deps.scene as Scene;
          if (!on) {
            plainAll ??= new MeshBasicMaterial({ color: 0x55605a });
            scene.overrideMaterial = plainAll;
          } else {
            scene.overrideMaterial = null;
            plainAll?.dispose();
            plainAll = null;
          }
          return;
        }
        case 'plantsStill':
          if (!on) {
            for (const m of plantMaterials()) {
              if (stilled.has(m)) continue;
              const own = {
                onBeforeCompile: m.onBeforeCompile,
                customProgramCacheKey: m.customProgramCacheKey,
              };
              stilled.set(m, own);
              m.onBeforeCompile = function (shader, renderer) {
                own.onBeforeCompile.call(this, shader, renderer);
                shader.vertexShader = still(shader.vertexShader);
              };
              m.customProgramCacheKey = function () {
                return `${own.customProgramCacheKey.call(this)}|still`;
              };
              m.needsUpdate = true;
            }
          } else {
            for (const [m, own] of stilled) {
              Object.assign(m, own);
              m.needsUpdate = true;
            }
            stilled.clear();
          }
          return;
        case 'plantTrisHalf':
          if (!on) {
            for (const o of meshesUnder(deps.plants(), () => true)) {
              const g = (o as Mesh).geometry;
              if (halved.has(g)) continue;
              halved.set(g, { ...g.drawRange });
              const all = g.index ? g.index.count : (g.getAttribute('position')?.count ?? 0);
              const count = Math.min(g.drawRange.count, all - g.drawRange.start);
              g.setDrawRange(g.drawRange.start, Math.floor(count / 6) * 3);
            }
          } else {
            for (const [g, { start, count }] of halved) g.setDrawRange(start, count);
            halved.clear();
          }
          return;
        case 'coverShaded':
        case 'coverFarShade': {
          const from = twinned[part];
          if (!on) {
            const box = new Box3();
            // The solid plants of `&grass=opaque` are cover too (#419).
            const solids = solidLeaves(plantMaterials());
            for (const o of meshesUnder(deps.plants(), (x) => isGroundCover(x, box))) {
              const mesh = o as Mesh;
              if (from.has(mesh) || Array.isArray(mesh.material)) continue;
              const own = mesh.material as Material;
              if (!isLeafCard(own) && !solids.has(own)) continue;
              let twin = twinsOf[part].get(own);
              if (!twin) {
                twin = part === 'coverShaded' ? unshadedTwin(own) : farShadeTwin(own);
                twinsOf[part].set(own, twin);
              }
              from.set(mesh, own);
              mesh.material = twin;
            }
          } else {
            for (const [mesh, own] of from) mesh.material = own;
            from.clear();
            // The twins are kept: switched on again, they need no compiling.
          }
          return;
        }
        case 'drawOrder':
          // Off: nearest first. On: the order the page asked for (`&order=near` or not).
          deps.setNearFirst?.(!on || nearFirst());
          return;
        case 'grassOpaque':
          if (!on) {
            const solids = solidLeaves(plantMaterials());
            if (solids.size === 0) {
              // Not thrown: the row then measures nothing, and says why.
              console.error('grassOpaque: no solid plants on this page (it needs &grass=opaque)');
              return;
            }
            for (const o of meshesUnder(deps.plants(), () => true)) {
              const mesh = o as Mesh;
              if (unsolid.has(mesh) || Array.isArray(mesh.material)) continue;
              const leaf = solids.get(mesh.material as Material);
              if (!leaf) continue;
              unsolid.set(mesh, mesh.material as Material);
              mesh.material = leaf;
            }
          } else {
            for (const [mesh, own] of unsolid) mesh.material = own;
            unsolid.clear();
          }
          return;
        case 'gpuQuery':
          overlayQuery.cached = on;
          return;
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
