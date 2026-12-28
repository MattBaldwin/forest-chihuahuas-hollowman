import { requestRedraw } from '../engine/still-frame';
import type { Figure, LandmarkDef, PoiPartDef, ZoneDef } from '@fch/content';
import { BOUNDARY_WOBBLE, type LandmarkSite, type PoiSite } from '@fch/worldgen';
import type { BufferGeometry, Material, Object3D } from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { AssetManager } from '../assets/asset-manager';
import { zoneBundleResource } from '../assets/zone-bundles';
import {
  radialResource,
  type RadialGroup,
  STREAM_PREFETCH_M,
  STREAM_RELEASE_M,
  ZoneStreamer,
} from '../assets/zone-streamer';
import { buildPlaceholderGeometry } from './flora/prop-geometry';
import { createSitesView, type SitesView } from './flora/sites-view';
import type { TerrainView } from './terrain-view';

export interface ZoneSceneryOptions {
  zones: readonly ZoneDef[];
  /** The camera's far plane (the preset's draw distance). */
  viewDistance: number;
  assets: AssetManager;
  terrain: TerrainView;
  sites: {
    pois: readonly PoiSite[];
    landmarks: readonly LandmarkSite[];
    parts: readonly PoiPartDef[];
    landmarkDefs: readonly LandmarkDef[];
    material?: Material;
  };
  /** Where streamed-in site meshes go. */
  parent: Object3D;
  /** Applied to each streamed-in group before it is added (fog). */
  prepare?: (root: Object3D) => void;
}

export interface ZoneScenery {
  readonly streamer: ZoneStreamer;
  /** Follow the camera (call every frame; cheap when nothing changes). */
  update(camera: { x: number; z: number }): void;
  /**
   * Stream in what can be seen from this position and resolve once the ring it is in has
   * everything loaded. Only that ring's bundle downloads now; the others wait for
   * `openDownloads` (the first frame), so they never delay the first playable moment.
   */
  ready(at: { x: number; z: number }): Promise<void>;
  /**
   * Add the bodies that content places in its models (`poi-part.figure`), baked by `bake`. Call
   * once the player rigs are loaded and before `ready`: models already on screen do not change.
   */
  addFigures(bake: (figure: Figure) => BufferGeometry): void;
  /** Let every resident ring's bundle download (call after the first frame). */
  openDownloads(): void;
  /** Terrain chunks and site groups currently built. */
  shown(): { chunks: number; sites: number };
  dispose(): void;
}

/**
 * Every site model the world uses, built once (behind the loading screen) and shared by each
 * ring's view, so loading a ring only places instances: no geometry is built mid-play.
 */
function siteModels(opts: ZoneSceneryOptions['sites']): Map<string, BufferGeometry> {
  const models = new Map<string, BufferGeometry>();
  const used = new Set<string>();
  for (const p of opts.pois) for (const part of p.parts) used.add(part.part);
  for (const l of opts.landmarks) used.add(l.landmark);
  for (const def of [...opts.parts, ...opts.landmarkDefs]) {
    if (used.has(def.id)) models.set(def.id, buildPlaceholderGeometry(def.placeholder));
  }
  return models;
}

/** Sites of one ring, drawn as one batch (one instanced mesh per part kind). */
function siteGroups(
  opts: ZoneSceneryOptions['sites'],
  geometries: ReadonlyMap<string, BufferGeometry>,
  parent: Object3D,
  prepare: (root: Object3D) => void,
): RadialGroup[] {
  const rings = new Map<number, { pois: PoiSite[]; landmarks: LandmarkSite[] }>();
  const of = (ring: number) => {
    let g = rings.get(ring);
    if (!g) rings.set(ring, (g = { pois: [], landmarks: [] }));
    return g;
  };
  for (const p of opts.pois) of(p.ring).pois.push(p);
  for (const l of opts.landmarks) of(l.ring).landmarks.push(l);
  return [...rings.values()].map(({ pois, landmarks }) => {
    let lo = Infinity;
    let hi = 0;
    for (const s of [...pois, ...landmarks]) {
      const d = Math.hypot(s.x, s.z);
      lo = Math.min(lo, Math.max(0, d - s.radius));
      hi = Math.max(hi, d + s.radius);
    }
    let view: SitesView | null = null;
    return {
      lo,
      hi,
      show() {
        if (view) return;
        view = createSitesView({ ...opts, pois, landmarks, geometries });
        prepare(view.root);
        parent.add(view.root);
        requestRedraw(); // a paused game's held picture shows it (#354)
      },
      hide() {
        if (!view) return;
        view.root.removeFromParent();
        view.dispose();
        view = null;
        requestRedraw();
      },
    };
  });
}

/** Terrain chunks: hidden and their GPU buffers freed when out of reach, drawn again when near. */
function chunkGroups(terrain: TerrainView): RadialGroup[] {
  return terrain.chunks.map((chunk) => {
    for (const m of chunk.meshes) m.visible = false;
    return {
      lo: chunk.lo,
      hi: chunk.hi,
      show() {
        for (const m of chunk.meshes) m.visible = true;
      },
      hide() {
        for (const m of chunk.meshes) {
          m.visible = false;
          // Frees the GL buffers; the typed arrays stay, so drawing it again re-uploads them.
          m.geometry.dispose();
        }
      },
    };
  });
}

/**
 * The game's zone streaming (#31): one `ZoneStreamer` following the camera, holding each nearby
 * ring's asset bundle, terrain chunks and sites. Presentation only; the sim's colliders for the
 * whole world are loaded regardless, so nothing a player can touch ever streams.
 */
export function createZoneScenery(opts: ZoneSceneryOptions): ZoneScenery {
  let open = false;
  const first = new Set<number>();
  const waiting: (() => void)[] = [];
  const whenAllowed = (ring: number) =>
    open || first.has(ring)
      ? Promise.resolve()
      : new Promise<void>((resolve) => waiting.push(resolve));
  const streamer = new ZoneStreamer(
    opts.zones.map((z) => ({ ring: z.ring, inner: z.innerRadius, outer: z.outerRadius })),
    {
      view: opts.viewDistance,
      prefetch: STREAM_PREFETCH_M,
      release: STREAM_RELEASE_M,
      wobble: BOUNDARY_WOBBLE,
    },
  );
  const terrain = radialResource('terrain-chunks', streamer, chunkGroups(opts.terrain));
  const models = siteModels(opts.sites);
  const sites = radialResource(
    'sites',
    streamer,
    siteGroups(opts.sites, models, opts.parent, opts.prepare ?? (() => {})),
  );
  streamer.add(zoneBundleResource(opts.assets, whenAllowed)).add(terrain).add(sites);
  return {
    streamer,
    update(camera) {
      streamer.update(Math.hypot(camera.x, camera.z));
    },
    ready(at) {
      const r = Math.hypot(at.x, at.z);
      const ring = streamer.ringAt(r);
      first.add(ring);
      streamer.update(r);
      return streamer.ready(ring);
    },
    addFigures(bake) {
      for (const def of opts.sites.parts) {
        const model = models.get(def.id);
        if (!model || !def.figure) continue;
        const body = bake(def.figure);
        const both = mergeGeometries([model, body], false);
        model.copy(both);
        model.computeBoundingSphere();
        body.dispose();
        both.dispose();
      }
    },
    openDownloads() {
      if (open) return;
      open = true;
      for (const resolve of waiting.splice(0)) resolve();
    },
    shown() {
      return { chunks: terrain.shown(), sites: sites.shown() };
    },
    dispose() {
      streamer.dispose();
      for (const g of models.values()) g.dispose();
      // Cancelled loads see their ring released and stop.
      open = true;
      for (const resolve of waiting.splice(0)) resolve();
    },
  };
}
