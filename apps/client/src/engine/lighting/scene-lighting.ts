import {
  type Camera,
  Color,
  MathUtils,
  type Object3D,
  PointLight,
  type Scene,
  SpotLight,
  SRGBColorSpace,
  type Texture,
  Vector3,
  type WebGLRenderer,
  type WebGLRenderTarget,
} from 'three';
import { createFlicker } from '../look/flicker';
import type { LookSettings } from '../look/look-settings';
import { kelvinToRgb } from '../palette';
import type { QualityPreset } from '../quality';
import { createBeamCookie, FlashlightBeam, beamGroundHit } from './flashlight-beam';
import { updateHeldLights } from './held-light';
import {
  createFlashlightModel,
  FLASHLIGHT_SEGMENTS,
  FLASHLIGHT_SEGMENTS_LITE,
  type FlashlightModel,
} from './flashlight-model';
import { LIGHT_BUDGETS, type LightBudget, LightPlanner, type LightRequest } from './light-budget';

/**
 * The layer point-light (fire, torch, lantern) shadows draw. A cube shadow renders six times, and the
 * forest's instanced vegetation is never frustum-culled, so drawing everything would cost the whole
 * forest six times per point light. Only objects opted in with `castPointShadows` (people, camp
 * props) cast them; the flashlight's single spot shadow draws everything but its holder.
 */
export const POINT_SHADOW_LAYER = 4;

/**
 * Let an object's shadow-casting meshes cast fire, torch and lantern shadows. A mesh on no layer is
 * one that is never drawn, and stays so.
 */
export function castPointShadows(root: Object3D): void {
  root.traverse((o) => {
    if (o.castShadow && o.layers.mask !== 0) o.layers.enable(POINT_SHADOW_LAYER);
  });
}

/**
 * Whoever holds the shadowed flashlight, and all they hold, are on this layer in place of the usual
 * one (`keepFromOwnBeam`): their arm, back or stick stood right before the lamp in a blow, and cut
 * the beam along a straight edge (#413). The scene's camera must see it too (`seeHolders`); every
 * other light still throws their shadow.
 */
const HOLDER_LAYER = 5;
/** On nothing: a shadow camera with none but the usual layer borrows the viewer's, by three's rule. */
const NO_LAYER = 6;

/** Keep `root` and all it holds by now out of the flashlight's shadow. Cheap: once a frame. */
export function keepFromOwnBeam(root: Object3D): void {
  if (root.layers.isEnabled(0)) {
    root.layers.disable(0);
    root.layers.enable(HOLDER_LAYER);
  }
  for (const child of root.children) keepFromOwnBeam(child);
}

/** Let `camera` see those who hold a flashlight. */
export function seeHolders(camera: Object3D): void {
  camera.layers.enable(HOLDER_LAYER);
}

/** Local light sources a scene can have. Fire values come from the look; the rest from here. */
export const POINT_KINDS = ['FIRE', 'TORCH', 'LANTERN'] as const;
export type PointKind = (typeof POINT_KINDS)[number];

export interface PointStyle {
  kelvin: number;
  /** Candela at full strength. */
  intensity: number;
  /** Default reach in metres (the light's cut-off is `radius × reach`). */
  radius: number;
  /** Flicker depth (1 = the fire's signed-off two-layer flicker). */
  flicker: number;
  /** May take a shadowed slot when the budget has one. */
  shadows: boolean;
}

/**
 * Torch and lantern looks (agent's choice): a torch is a smaller, more restless fire; a lantern is
 * steady, warmer-white and short-reaching. Their gameplay radius comes from the sim later (#32);
 * `radius` here is only the default when a source is attached without one.
 */
export const POINT_STYLES: Readonly<Record<Exclude<PointKind, 'FIRE'>, PointStyle>> = {
  TORCH: { kelvin: 1800, intensity: 9, radius: 8, flicker: 1.4, shadows: true },
  LANTERN: { kelvin: 2300, intensity: 4, radius: 4, flicker: 0.35, shadows: true },
};

/** How far a point light's cut-off sits beyond its radius (the fire's signed-off 2.2). */
const REACH = 2.2;
/**
 * How the fire's light falls off with distance. From a metre up, light that falls off with the square
 * all but misses flat ground a few metres out; this one still warms it where the safe ground ends,
 * grass as well as bare earth.
 */
const FIRE_DECAY = 0.35;
/** …and it ends a little past there, so that what looks lit is safe. */
const FIRE_REACH = 1.2;
/**
 * A fire that burnt out, while its embers glow (#394): the fire's own light, low over the coals. It
 * shows them, the stones round them and a step of ground, and nothing that could look safe.
 */
const EMBERS = { kelvin: 1350, intensity: 4.5, reach: 1.45, down: 0.55 } as const;
/** How much of a fire's light is its embers' (0..1): as the flame dies it goes over into theirs. */
const embersShare = (s: { readonly embers: number; readonly strength: number }): number =>
  s.embers > 0 ? s.embers / (s.embers + s.strength) : 0;
const FLASHLIGHT_KELVIN = 5200;
const PENUMBRA = 0.5;
/** How the flashlight's spot falls off with distance (`LookSettings.flashlight.upright`). */
const BEAM_DECAY = 1.6;
/** Brightness of the volumetric-looking cone (kept well under the bloom threshold). */
const BEAM_STRENGTH = 0.034;

function kelvinColor(kelvin: number, target: Color): Color {
  const { r, g, b } = kelvinToRgb(kelvin);
  return target.setRGB(r, g, b, SRGBColorSpace);
}

/** Beam-cone order: the local flashlight first, then by distance from the viewer. */
function coneKey(f: FlashlightSource, viewer: Vector3): number {
  return f.local ? -1 : f.origin.distanceToSquared(viewer);
}

/** A flashlight in the scene. Move it each frame with `aim`; switch it with `on`. */
export class FlashlightSource {
  on = true;
  /** Brightness while on, 0..1: below 1 as it falters running low (#380). */
  level = 1;
  readonly local: boolean;
  readonly origin = new Vector3();
  readonly direction = new Vector3(0, 0, -1);
  readonly beam = new FlashlightBeam();
  /** @internal */
  readonly request: LightRequest;

  constructor(local: boolean) {
    this.local = local;
    this.request = {
      shape: 'SPOT',
      on: true,
      wantsShadow: local,
      pinned: local,
      x: 0,
      y: 0,
      z: 0,
      radius: 0,
      slot: -1,
      shadowed: false,
    };
  }

  /** Beam from `origin` (the lens) along `direction` (unit). */
  aim(origin: Vector3, direction: Vector3): void {
    this.origin.copy(origin);
    this.direction.copy(direction);
  }

  /** Whether a real spot light draws it this frame (false: the fakes only). */
  get real(): boolean {
    return this.request.slot >= 0;
  }
}

/** A fire, torch or lantern. Fixed at `position`, or following an object with `follow`. */
export class PointSource {
  readonly kind: PointKind;
  readonly position = new Vector3();
  /** Offset from the followed object's origin, in its local frame. */
  readonly offset = new Vector3();
  follow: Object3D | null = null;
  /** Light radius in metres (gameplay values come from the sim later). */
  radius: number;
  /** Output 0..1 (fuel); 0 is out. */
  strength = 1;
  /** A fire that is out: how brightly its embers glow (0..1). */
  embers = 0;
  /** Flicker × strength this frame, for flames and embers that pulse with the light. */
  level = 1;
  /** @internal */
  readonly request: LightRequest;
  /** @internal */
  readonly flicker: (t: number) => number;

  constructor(kind: PointKind, seed: string, radius: number, shadows: boolean) {
    this.kind = kind;
    this.radius = radius;
    this.flicker = createFlicker(seed);
    this.request = {
      shape: 'POINT',
      on: true,
      wantsShadow: shadows,
      pinned: false,
      x: 0,
      y: 0,
      z: 0,
      radius,
      slot: -1,
      shadowed: false,
    };
  }
}

export interface SceneLightingOptions {
  quality: QualityPreset;
  /** Ground height, for where remote beams beyond the light budget land (their fake pool). */
  groundAt?: (x: number, z: number) => number;
  /** Override the preset's budget (tests, look-dev, `SOFTWARE_LIGHT_BUDGET`). */
  budget?: LightBudget;
  /**
   * The software-rasterizer tier (with `SOFTWARE_LIGHT_BUDGET`): held flashlight models are built
   * with fewer lathe segments (`modelSegments`). ADR 0021.
   */
  lite?: boolean;
}

/**
 * Every local light in a scene (#28): the campfire, flashlights, torches and lanterns, drawn
 * through a fixed pool of real lights sized by the quality preset's light budget.
 *
 * - The pool is built once and every light in it stays in the scene: unused slots just have zero
 *   intensity, and an unused shadowed slot stops re-rendering its shadow map. So the number and
 *   kinds of lights never change in play, and no shader variant compiles when a player joins or
 *   switches a flashlight on.
 * - Each frame the budget planner hands the slots to the sources that matter most to the viewer
 *   (nearest to the edge of their light; the local flashlight always first). Only the local
 *   flashlight casts spot shadows; the fire takes the shadowed point slot on High and Ultra.
 * - Every flashlight also draws a static volumetric-looking cone, and one with no real light left
 *   draws a soft pool where its beam lands instead.
 *
 * Presentation only: no game rules. `update` allocates nothing.
 */
export class SceneLighting {
  readonly budget: LightBudget;
  readonly cookie: Texture;
  /** Pooled lights: shadowed slots first, then plain ones (as the planner numbers them). */
  readonly spots: SpotLight[] = [];
  readonly points: PointLight[] = [];
  private readonly planner: LightPlanner;
  private readonly flashlights: FlashlightSource[] = [];
  /**
   * A beam and a flashlight model that are never shown, kept for the life of the scene. Players
   * (and so their flashlights) usually arrive after the loading screen's shader warm-up; these let
   * the warm-up compile every flashlight shader anyway, and since they are never disposed their
   * programs stay cached for the players' own copies (#157: no compiles during play).
   */
  private readonly spareBeam = new FlashlightBeam();
  private readonly spareModel: FlashlightModel;
  /** Lathe segments for flashlight models in this scene (fewer on the software tier). */
  readonly modelSegments: number;
  private readonly sources: PointSource[] = [];
  private readonly requests: LightRequest[] = [];
  private readonly parent: Object3D;
  private readonly groundAt: ((x: number, z: number) => number) | null;
  private readonly color = new Color();
  private readonly beamColor = new Color();
  private readonly tmp = new Vector3();
  private readonly hit = new Vector3();
  private seq = 0;

  constructor(parent: Object3D, options: SceneLightingOptions) {
    const { quality } = options;
    this.parent = parent;
    this.groundAt = options.groundAt ?? null;
    this.modelSegments = options.lite ? FLASHLIGHT_SEGMENTS_LITE : FLASHLIGHT_SEGMENTS;
    this.spareModel = createFlashlightModel(this.modelSegments);
    this.spareBeam.addTo(parent);
    this.spareBeam.cone.visible = false;
    this.spareModel.root.visible = false;
    parent.add(this.spareModel.root);
    this.budget = options.budget ?? LIGHT_BUDGETS[quality.level];
    this.planner = new LightPlanner(this.budget);
    this.cookie = createBeamCookie();
    const shadowSize = Math.max(256, quality.shadowMapSize / 2);
    const spotCount = this.budget.spotShadowed + this.budget.spot;
    for (let i = 0; i < spotCount; i++) {
      const s = new SpotLight();
      s.name = `pool-spot-${i}`;
      // Every spot keeps the cookie, so the number of spot maps (part of the shader) is fixed.
      s.map = this.cookie;
      s.penumbra = PENUMBRA;
      s.decay = BEAM_DECAY;
      s.intensity = 0;
      s.castShadow = quality.shadows && i < this.budget.spotShadowed;
      if (s.castShadow) {
        s.shadow.mapSize.set(shadowSize, shadowSize);
        s.shadow.bias = -0.0005;
        s.shadow.normalBias = 0.02;
        s.shadow.camera.near = 0.1;
        s.shadow.camera.layers.enable(NO_LAYER);
      }
      parent.add(s, s.target);
      this.spots.push(s);
    }
    const pointCount = this.budget.pointShadowed + this.budget.point;
    for (let i = 0; i < pointCount; i++) {
      const p = new PointLight();
      p.name = `pool-point-${i}`;
      p.decay = 2;
      p.intensity = 0;
      p.castShadow = quality.shadows && i < this.budget.pointShadowed;
      if (p.castShadow) {
        p.shadow.mapSize.set(shadowSize, shadowSize);
        p.shadow.bias = -0.002;
        p.shadow.normalBias = 0.05;
        p.shadow.camera.near = 0.2;
        p.shadow.camera.layers.set(POINT_SHADOW_LAYER);
      }
      parent.add(p);
      this.points.push(p);
    }
  }

  /** Add a player's flashlight. `local` marks the one the viewer holds (shadowed, always real). */
  addFlashlight(local: boolean): FlashlightSource {
    const f = new FlashlightSource(local);
    f.beam.addTo(this.parent);
    this.flashlights.push(f);
    this.requests.push(f.request);
    return f;
  }

  /** Add the campfire (its colour, strength and flicker follow the look's `fire`). */
  addFire(position: { x: number; y: number; z: number }, radius: number): PointSource {
    const s = new PointSource('FIRE', `fire-${this.seq++}`, radius, true);
    s.position.set(position.x, position.y, position.z);
    this.sources.push(s);
    this.requests.push(s.request);
    return s;
  }

  /**
   * Attach a torch or lantern to an entity's object: the light follows it at `offset` (in the
   * object's local frame). Works for anything in the scene graph: a prop, a hand bone, a creature.
   */
  attach(
    object: Object3D,
    kind: Exclude<PointKind, 'FIRE'>,
    options: { offset?: { x: number; y: number; z: number }; radius?: number } = {},
  ): PointSource {
    const style = POINT_STYLES[kind];
    const s = new PointSource(
      kind,
      `${kind}-${this.seq++}`,
      options.radius ?? style.radius,
      style.shadows,
    );
    s.follow = object;
    if (options.offset) s.offset.set(options.offset.x, options.offset.y, options.offset.z);
    this.sources.push(s);
    this.requests.push(s.request);
    return s;
  }

  remove(source: FlashlightSource | PointSource): void {
    const r = this.requests.indexOf(source.request);
    if (r >= 0) this.requests.splice(r, 1);
    if (source instanceof FlashlightSource) {
      const i = this.flashlights.indexOf(source);
      if (i >= 0) this.flashlights.splice(i, 1);
      source.beam.dispose();
    } else {
      const i = this.sources.indexOf(source);
      if (i >= 0) this.sources.splice(i, 1);
    }
  }

  /**
   * Compile the beam cones' and fake pools' shaders now (behind the loading screen), so a remote
   * beam's fake pool never compiles mid-play when it first appears. `target` is where the scene is
   * drawn (the post pipeline's scene target): three.js builds a separate program per output
   * target (colour space, tone mapping), so compiling for the canvas would warm the wrong one.
   */
  warmUp(
    renderer: WebGLRenderer,
    scene: Scene,
    camera: Camera,
    target: WebGLRenderTarget | null = null,
  ): void {
    const hide = this.revealForWarmUp();
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    try {
      renderer.compile(this.parent, camera, scene);
    } finally {
      renderer.setRenderTarget(previous);
      hide();
    }
  }

  /**
   * Show every beam cone and fake pool so a shader warm-up that draws the scene (#157's
   * `warmShaders`) compiles them in the exact state play uses. Returns a function that hides them
   * again. Prefer this to `warmUp` wherever the caller runs a full warm-up frame.
   */
  revealForWarmUp(): () => void {
    const beams = [this.spareBeam, ...this.flashlights.map((f) => f.beam)];
    const shown = beams.map((b) => [b.cone.visible, b.pool.visible] as const);
    for (const b of beams) b.cone.visible = b.pool.visible = true;
    this.spareModel.root.visible = true;
    return () => {
      beams.forEach((b, i) => {
        b.cone.visible = shown[i]![0];
        b.pool.visible = shown[i]![1];
      });
      this.spareModel.root.visible = false;
    };
  }

  /**
   * Where `f`'s beam cone ranks for the budget's `beams` cap: how many lit flashlights come before
   * it (the local one first, then nearer the viewer, then earlier added). No allocation.
   */
  private coneRank(f: FlashlightSource, viewer: Vector3): number {
    if (!f.on) return Infinity;
    const d = coneKey(f, viewer);
    const at = this.flashlights.indexOf(f);
    let rank = 0;
    for (let i = 0; i < this.flashlights.length; i++) {
      const g = this.flashlights[i]!;
      if (g === f || !g.on) continue;
      const dg = coneKey(g, viewer);
      if (dg < d || (dg === d && i < at)) rank++;
    }
    return rank;
  }

  /** How many sources a real light draws, and how many only their fakes (for the stats line). */
  counts(): { real: number; fake: number } {
    let real = 0;
    let fake = 0;
    for (let i = 0; i < this.requests.length; i++) {
      const r = this.requests[i]!;
      if (!r.on) continue;
      if (r.slot >= 0) real++;
      else fake++;
    }
    return { real, fake };
  }

  /** Retune every light for this frame; `viewer` is the camera (or player) position. */
  /**
   * How far the viewer's camera is towards the upright rig (0 landscape, 1 portrait; #273). The
   * local beam blends towards `look.flashlight.upright` by it.
   */
  upright = 0;

  update(look: LookSettings, time: number, viewer: Vector3): void {
    for (let i = 0; i < this.sources.length; i++) this.prepareSource(this.sources[i]!, look, time);
    for (let i = 0; i < this.flashlights.length; i++) {
      const f = this.flashlights[i]!;
      const r = f.request;
      r.on = f.on;
      r.x = f.origin.x;
      r.y = f.origin.y;
      r.z = f.origin.z;
    }
    this.planner.plan(this.requests, viewer.x, viewer.y, viewer.z);
    updateHeldLights(this.flashlights, viewer);

    for (let i = 0; i < this.spots.length; i++) this.spots[i]!.intensity = 0;
    for (let i = 0; i < this.points.length; i++) this.points[i]!.intensity = 0;

    const fl = look.flashlight;
    const halfAngle = (fl.angleDeg * Math.PI) / 180;
    const coneCap = this.budget.beams ?? Infinity;
    kelvinColor(FLASHLIGHT_KELVIN, this.beamColor);
    for (let i = 0; i < this.flashlights.length; i++) {
      const f = this.flashlights[i]!;
      const slot = f.request.slot;
      if (slot >= 0) {
        const s = this.spots[slot]!;
        s.position.copy(f.origin);
        s.target.position.copy(f.origin).addScaledVector(f.direction, 10);
        s.target.updateMatrixWorld();
        s.color.copy(this.beamColor);
        const u = f.local ? this.upright : 0;
        s.intensity = (fl.intensity + (fl.upright.intensity - fl.intensity) * u) * f.level;
        s.angle = halfAngle + ((fl.upright.angleDeg - fl.angleDeg) * u * Math.PI) / 180;
        s.decay = BEAM_DECAY + (fl.upright.decay - BEAM_DECAY) * u;
        s.distance = fl.range;
      }
      let pool: Vector3 | null = null;
      if (f.on && slot < 0 && this.groundAt)
        pool = beamGroundHit(f.origin, f.direction, fl.range * 0.7, this.groundAt, this.hit);
      const groundY = this.groundAt ? this.groundAt(f.origin.x, f.origin.z) : -1e6;
      f.beam.update(
        f.origin,
        f.direction,
        halfAngle,
        this.beamColor,
        f.on ? BEAM_STRENGTH * fl.beam * f.level : 0,
        groundY,
        look.fog.density,
        pool,
        coneCap === Infinity || this.coneRank(f, viewer) < coneCap,
      );
    }
    for (let i = 0; i < this.sources.length; i++) {
      const src = this.sources[i]!;
      const slot = src.request.slot;
      if (slot < 0) continue;
      const p = this.points[slot]!;
      p.position.set(src.request.x, src.request.y, src.request.z);
      p.distance = src.radius * (src.kind === 'FIRE' ? FIRE_REACH : REACH);
      if (src.kind === 'FIRE') {
        const w = embersShare(src);
        kelvinColor(MathUtils.lerp(look.fire.kelvin, EMBERS.kelvin, w), p.color);
        p.intensity = look.fire.intensity * src.level + EMBERS.intensity * src.embers * w;
        p.decay = MathUtils.lerp(FIRE_DECAY, 2, w);
        p.distance = MathUtils.lerp(p.distance, EMBERS.reach, w);
      } else {
        const style = POINT_STYLES[src.kind];
        kelvinColor(style.kelvin, p.color);
        p.intensity = style.intensity * src.level;
        p.decay = 2;
      }
      if (p.castShadow) p.shadow.camera.far = p.distance;
    }
    // A shadowed slot nobody holds keeps its (unused) map instead of re-rendering it.
    for (let i = 0; i < this.spots.length; i++) {
      const s = this.spots[i]!;
      if (s.castShadow) s.shadow.autoUpdate = s.intensity > 0;
    }
    for (let i = 0; i < this.points.length; i++) {
      const p = this.points[i]!;
      if (p.castShadow) p.shadow.autoUpdate = p.intensity > 0;
    }
  }

  private prepareSource(s: PointSource, look: LookSettings, time: number): void {
    if (s.follow) {
      this.tmp.copy(s.offset);
      s.follow.localToWorld(this.tmp);
      s.position.copy(this.tmp);
    }
    const depth = s.kind === 'FIRE' ? look.fire.flicker : POINT_STYLES[s.kind].flicker;
    s.level = Math.max(0, s.strength * (1 + (s.flicker(time) - 1) * depth));
    const r = s.request;
    const w = s.kind === 'FIRE' ? embersShare(s) : 0;
    r.on = s.strength > 0 || w > 0;
    r.x = s.position.x;
    r.y = s.position.y - EMBERS.down * w;
    r.z = s.position.z;
    // A low fire counts as a full one: its light shows the safe ground, so no lamp takes its place.
    r.radius =
      s.kind === 'FIRE'
        ? MathUtils.lerp(Math.max(s.radius, look.fire.radius), EMBERS.reach, w)
        : s.radius;
  }

  dispose(): void {
    for (const f of this.flashlights) f.beam.dispose();
    this.spareBeam.dispose();
    this.spareModel.dispose();
    for (const s of this.spots) {
      s.shadow.map?.dispose();
      s.removeFromParent();
      s.target.removeFromParent();
    }
    for (const p of this.points) {
      p.shadow.map?.dispose();
      p.removeFromParent();
    }
    this.cookie.dispose();
    this.flashlights.length = 0;
    this.sources.length = 0;
    this.requests.length = 0;
  }
}
