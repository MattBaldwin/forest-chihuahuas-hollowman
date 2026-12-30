import { loadGameContent } from '@fch/content';
import { createSim, FLAT_GROUND, initSim } from '@fch/sim';
import {
  Bone,
  Box3,
  Group,
  Mesh,
  type MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  type PointLight,
  Scene,
  type ShaderMaterial,
  type SpotLight,
  Vector3,
  ShaderLib,
} from 'three';
import { describe, expect, it } from 'vitest';
import { FlashlightHold, HOLD_TUNING, solveTwoBone } from '../src/characters/flashlight-hold';
import { aimFromYawPitch, PlayerFlashlight } from '../src/characters/player-flashlight';
import { CampfireView } from '../src/engine/lighting/campfire-view';
import { beamGroundHit, cookieProfile } from '../src/engine/lighting/flashlight-beam';
import {
  createFlashlightModel,
  FLASHLIGHT_LENGTH,
  FLASHLIGHT_SEGMENTS,
  FLASHLIGHT_SEGMENTS_LITE,
} from '../src/engine/lighting/flashlight-model';
import {
  LIGHT_BUDGETS,
  type LightRequest,
  LightPlanner,
  SLOT_HYSTERESIS,
  SOFTWARE_LIGHT_BUDGET,
} from '../src/engine/lighting/light-budget';
import {
  castPointShadows,
  POINT_SHADOW_LAYER,
  SceneLighting,
  seeHolders,
} from '../src/engine/lighting/scene-lighting';
import { DEFAULT_LOOK } from '../src/engine/look/look-settings';
import { FRAME_BUDGETS } from '../src/engine/perf/budgets';
import { QUALITY_LEVELS, QUALITY_PRESETS } from '../src/engine/quality';

function req(over: Partial<LightRequest>): LightRequest {
  return {
    shape: 'SPOT',
    on: true,
    wantsShadow: false,
    pinned: false,
    x: 0,
    y: 0,
    z: 0,
    radius: 0,
    slot: -1,
    shadowed: false,
    ...over,
  };
}

describe('light budget', () => {
  it('stays inside the frame budget (#156): shadow lights and the local flashlight shadow', () => {
    for (const level of QUALITY_LEVELS) {
      const b = LIGHT_BUDGETS[level];
      const frame = FRAME_BUDGETS[level];
      // `shadowLights` counts every shadow-casting light except the local flashlight, so the
      // moon (whenever shadows are on) plus the shadowed fire, torch and lantern slots.
      const moon = QUALITY_PRESETS[level].shadows ? 1 : 0;
      expect(moon + b.pointShadowed).toBeLessThanOrEqual(frame.shadowLights);
      expect(b.spotShadowed).toBeLessThanOrEqual(frame.localFlashlightShadow ? 1 : 0);
      expect(b.spotShadowed > 0).toBe(frame.localFlashlightShadow);
    }
  });

  it('matches the audit: shadow casters per preset, fire shadow High/Ultra only', () => {
    expect(LIGHT_BUDGETS.LOW.spotShadowed + LIGHT_BUDGETS.LOW.pointShadowed).toBe(0);
    expect(LIGHT_BUDGETS.MEDIUM.spotShadowed).toBe(1);
    expect(LIGHT_BUDGETS.MEDIUM.pointShadowed).toBe(0);
    expect(LIGHT_BUDGETS.HIGH.pointShadowed).toBe(1);
    expect(LIGHT_BUDGETS.ULTRA.pointShadowed).toBe(2);
    for (const level of QUALITY_LEVELS)
      expect(LIGHT_BUDGETS[level].spotShadowed).toBeLessThanOrEqual(1);
  });

  it('keeps one real light for the nearest fire on a software rasterizer, flashlights faked', () => {
    expect(SOFTWARE_LIGHT_BUDGET).toEqual({
      spotShadowed: 0,
      spot: 0,
      pointShadowed: 0,
      point: 1,
      beams: 2,
    });
    const planner = new LightPlanner(SOFTWARE_LIGHT_BUDGET);
    const local = req({ shape: 'SPOT', pinned: true, wantsShadow: true });
    const fire = req({ shape: 'POINT', z: 4 });
    planner.plan([local, fire], 0, 0, 0);
    expect(local.slot).toBe(-1);
    expect(fire).toMatchObject({ slot: 0, shadowed: false });
  });

  it('gives the local flashlight the shadowed slot and remote ones the nearest plain slots', () => {
    const planner = new LightPlanner({ spotShadowed: 1, spot: 2, pointShadowed: 0, point: 0 });
    const local = req({ pinned: true, wantsShadow: true, z: 50 });
    const far = req({ z: 30 });
    const near = req({ z: 5 });
    const mid = req({ z: 10 });
    planner.plan([far, local, near, mid], 0, 0, 0);
    expect(local).toMatchObject({ slot: 0, shadowed: true });
    expect(near).toMatchObject({ slot: 1, shadowed: false });
    expect(mid).toMatchObject({ slot: 2, shadowed: false });
    expect(far.slot).toBe(-1);
  });

  it('never shadows a remote flashlight, even with a free shadowed slot', () => {
    const planner = new LightPlanner({ spotShadowed: 1, spot: 1, pointShadowed: 0, point: 0 });
    const remote = req({ z: 1 });
    planner.plan([remote], 0, 0, 0);
    expect(remote).toMatchObject({ slot: 1, shadowed: false });
  });

  it('ranks point lights by distance to the edge of their light, and skips lights that are off', () => {
    const planner = new LightPlanner({ spotShadowed: 0, spot: 0, pointShadowed: 1, point: 1 });
    const fire = req({ shape: 'POINT', wantsShadow: true, z: 12, radius: 9 }); // edge 3 m away
    const lantern = req({ shape: 'POINT', wantsShadow: true, z: 6, radius: 4 }); // edge 2 m away
    const torch = req({ shape: 'POINT', wantsShadow: true, z: 1, radius: 8, on: false });
    planner.plan([fire, lantern, torch], 0, 0, 0);
    expect(lantern).toMatchObject({ slot: 0, shadowed: true });
    expect(fire).toMatchObject({ slot: 1, shadowed: false });
    expect(torch.slot).toBe(-1);
  });

  it('keeps a slot through small changes (hysteresis)', () => {
    const planner = new LightPlanner({ spotShadowed: 0, spot: 1, pointShadowed: 0, point: 0 });
    const a = req({ z: 10 });
    const b = req({ z: 11 });
    planner.plan([a, b], 0, 0, 0);
    expect(a.slot).toBe(0);
    b.z = 10 - SLOT_HYSTERESIS + 1; // closer, but not by enough to take the slot
    planner.plan([a, b], 0, 0, 0);
    expect(a.slot).toBe(0);
    b.z = 10 - SLOT_HYSTERESIS - 1;
    planner.plan([a, b], 0, 0, 0);
    expect(b.slot).toBe(0);
    expect(a.slot).toBe(-1);
  });
});

describe('SceneLighting', () => {
  const lightCount = (scene: Scene) => {
    let spots = 0;
    let points = 0;
    let shadows = 0;
    scene.traverse((o) => {
      const l = o as { isSpotLight?: boolean; isPointLight?: boolean; castShadow?: boolean };
      if (l.isSpotLight) spots++;
      if (l.isPointLight) points++;
      if ((l.isSpotLight || l.isPointLight) && l.castShadow && o.visible) shadows++;
    });
    return { spots, points, shadows };
  };

  it('keeps the same lights, all visible, as players join and switch flashlights', () => {
    for (const level of QUALITY_LEVELS) {
      const scene = new Scene();
      const lighting = new SceneLighting(scene, { quality: QUALITY_PRESETS[level] });
      const before = lightCount(scene);
      const budget = LIGHT_BUDGETS[level];
      expect(before.spots).toBe(budget.spot + budget.spotShadowed);
      expect(before.points).toBe(budget.point + budget.pointShadowed);
      lighting.addFire({ x: 0, y: 1, z: 0 }, 9);
      const local = lighting.addFlashlight(true);
      const remotes = Array.from({ length: 9 }, () => lighting.addFlashlight(false));
      remotes.forEach((r, i) => r.aim(new Vector3(i * 2, 1, 0), new Vector3(0, 0, -1)));
      const viewer = new Vector3(0, 2, 5);
      lighting.update(DEFAULT_LOOK, 0, viewer);
      local.on = false;
      lighting.update(DEFAULT_LOOK, 0.1, viewer);
      expect(lightCount(scene)).toEqual(before);
      scene.traverse((o) => expect(o.visible || !(o as { isLight?: boolean }).isLight).toBe(true));
      // Every flashlight still shows its cone; beyond the cap, only fakes.
      const { real, fake } = lighting.counts();
      expect(real + fake).toBe(1 + 9); // fire + 9 remotes on (local is off)
      expect(fake).toBe(Math.max(0, 9 - budget.spot));
      lighting.dispose();
    }
  });

  it('only shadows the local flashlight, and the fire only on High and Ultra', () => {
    for (const level of QUALITY_LEVELS) {
      const scene = new Scene();
      const lighting = new SceneLighting(scene, { quality: QUALITY_PRESETS[level] });
      const fire = lighting.addFire({ x: 0, y: 1, z: 0 }, 9);
      const local = lighting.addFlashlight(true);
      const remote = lighting.addFlashlight(false);
      local.aim(new Vector3(0, 1, 2), new Vector3(0, 0, -1));
      remote.aim(new Vector3(1, 1, 2), new Vector3(0, 0, -1));
      lighting.update(DEFAULT_LOOK, 0, new Vector3(0, 2, 4));
      expect(remote.request.shadowed).toBe(false);
      expect(local.request.shadowed).toBe(QUALITY_PRESETS[level].shadows);
      expect(fire.request.shadowed).toBe(level === 'HIGH' || level === 'ULTRA');
      // The lit shadowed spot is the local flashlight, at its lens.
      const lit = lighting.spots.find((s) => s.intensity > 0 && s.castShadow);
      if (QUALITY_PRESETS[level].shadows) expect(lit?.position.toArray()).toEqual([0, 1, 2]);
      lighting.dispose();
    }
  });

  it('reaches further with the local beam on an upright phone only (#273)', () => {
    const fl = DEFAULT_LOOK.flashlight;
    const lighting = new SceneLighting(new Scene(), { quality: QUALITY_PRESETS.HIGH });
    const local = lighting.addFlashlight(true);
    const remote = lighting.addFlashlight(false);
    local.aim(new Vector3(0, 1, 2), new Vector3(0, 0, -1));
    remote.aim(new Vector3(1, 1, 2), new Vector3(0, 0, -1));
    const spotAt = (x: number) =>
      lighting.spots.find((s) => s.intensity > 0 && s.position.x === x)!;
    const deg = (r: number) => (r * 180) / Math.PI;
    const viewer = new Vector3(0, 2, 4);
    // Landscape: the look's beam, as before, for every flashlight.
    lighting.update(DEFAULT_LOOK, 0, viewer);
    for (const x of [0, 1]) {
      expect(spotAt(x).intensity).toBe(fl.intensity);
      expect(deg(spotAt(x).angle)).toBeCloseTo(fl.angleDeg, 6);
      expect(spotAt(x).decay).toBe(1.6);
    }
    // Upright: the viewer's own beam falls off more gently (a figure 10-12 m out shows), with
    // less source intensity and a slightly wider cone; other players' beams are unchanged.
    lighting.upright = 1;
    lighting.update(DEFAULT_LOOK, 0, viewer);
    expect(spotAt(0).intensity).toBe(fl.upright.intensity);
    expect(deg(spotAt(0).angle)).toBeCloseTo(fl.upright.angleDeg, 6);
    expect(spotAt(0).decay).toBe(fl.upright.decay);
    expect(spotAt(1).intensity).toBe(fl.intensity);
    expect(spotAt(1).decay).toBe(1.6);
    // At 10 m the upright beam is brighter; at 4 m it is no brighter than in landscape.
    const at = (d: number, i: number, decay: number) => i / d ** decay;
    expect(at(10, fl.upright.intensity, fl.upright.decay)).toBeGreaterThan(
      1.3 * at(10, fl.intensity, 1.6),
    );
    expect(at(4, fl.upright.intensity, fl.upright.decay)).toBeLessThan(
      1.15 * at(4, fl.intensity, 1.6),
    );
    lighting.dispose();
  });

  it('draws point-light shadows only from opted-in casters, never the whole forest', () => {
    const lighting = new SceneLighting(new Scene(), { quality: QUALITY_PRESETS.ULTRA });
    const shadowed = lighting.points.filter((p) => p.castShadow);
    expect(shadowed.length).toBeGreaterThan(0);
    for (const p of shadowed) {
      expect(p.shadow.camera.layers.isEnabled(POINT_SHADOW_LAYER)).toBe(true);
      expect(p.shadow.camera.layers.isEnabled(0)).toBe(false);
    }
    // The flashlight's spot shadow keeps the default layers: trees still shadow the beam.
    for (const s of lighting.spots.filter((x) => x.castShadow))
      expect(s.shadow.camera.layers.isEnabled(POINT_SHADOW_LAYER)).toBe(false);
    const person = new Group();
    const body = new Object3D();
    body.castShadow = true;
    const decal = new Object3D();
    person.add(body, decal);
    castPointShadows(person);
    expect(body.layers.isEnabled(POINT_SHADOW_LAYER)).toBe(true);
    expect(body.layers.isEnabled(0)).toBe(true); // still drawn by the camera
    expect(decal.layers.isEnabled(POINT_SHADOW_LAYER)).toBe(false);
    lighting.dispose();
  });

  it('stops re-rendering an unused shadow map and lays a fake pool for unlit remote beams', () => {
    const scene = new Scene();
    const lighting = new SceneLighting(scene, {
      quality: QUALITY_PRESETS.MEDIUM,
      groundAt: () => 0,
      budget: { spotShadowed: 1, spot: 0, pointShadowed: 0, point: 1 },
    });
    const local = lighting.addFlashlight(true);
    const remote = lighting.addFlashlight(false);
    remote.aim(new Vector3(0, 1.3, 0), new Vector3(0, -0.4, -1).normalize());
    local.on = false;
    lighting.update(DEFAULT_LOOK, 0, new Vector3());
    expect(lighting.spots[0]!.shadow.autoUpdate).toBe(false);
    expect(remote.real).toBe(false);
    expect(remote.beam.pool.visible).toBe(true);
    expect(remote.beam.pool.position.y).toBeCloseTo(0.03, 2);
    expect(remote.beam.cone.visible).toBe(true);
    local.on = true;
    lighting.update(DEFAULT_LOOK, 0, new Vector3());
    expect(lighting.spots[0]!.shadow.autoUpdate).toBe(true);
    lighting.dispose();
  });

  it('draws beam cones only for the nearest flashlights on the software tier, pools for all', () => {
    const scene = new Scene();
    const lighting = new SceneLighting(scene, {
      quality: QUALITY_PRESETS.HIGH,
      groundAt: () => 0,
      budget: SOFTWARE_LIGHT_BUDGET,
      lite: true,
    });
    const down = new Vector3(0, -0.4, -1).normalize();
    const remotes = [30, 4, 12, 8].map((x) => {
      const f = lighting.addFlashlight(false);
      f.aim(new Vector3(x, 1.3, 0), down);
      return f;
    });
    const local = lighting.addFlashlight(true);
    local.aim(new Vector3(50, 1.3, 0), down);
    lighting.update(DEFAULT_LOOK, 0, new Vector3(0, 1.6, 0));
    expect(SOFTWARE_LIGHT_BUDGET.beams).toBe(2);
    // The local beam always, then the nearest remote one (x = 4).
    expect(local.beam.cone.visible).toBe(true);
    expect(remotes.map((f) => f.beam.cone.visible)).toEqual([false, true, false, false]);
    expect(remotes.every((f) => f.beam.pool.visible)).toBe(true);
    // A flashlight switched off frees its cone for the next nearest.
    remotes[1]!.on = false;
    lighting.update(DEFAULT_LOOK, 0, new Vector3(0, 1.6, 0));
    expect(remotes.map((f) => f.beam.cone.visible)).toEqual([false, false, false, true]);
    // The software tier's held flashlights are built coarser.
    expect(lighting.modelSegments).toBe(FLASHLIGHT_SEGMENTS_LITE);
    lighting.dispose();
  });

  it('draws every beam cone when the budget sets no cap (any GPU preset)', () => {
    const lighting = new SceneLighting(new Scene(), {
      quality: QUALITY_PRESETS.LOW,
      groundAt: () => 0,
    });
    const beams = [0, 1, 2, 3, 4].map((x) => {
      const f = lighting.addFlashlight(false);
      f.aim(new Vector3(x, 1.3, 0), new Vector3(0, -0.4, -1).normalize());
      return f;
    });
    lighting.update(DEFAULT_LOOK, 0, new Vector3());
    for (const level of QUALITY_LEVELS) expect(LIGHT_BUDGETS[level].beams).toBeUndefined();
    expect(beams.every((f) => f.beam.cone.visible)).toBe(true);
    expect(lighting.modelSegments).toBe(FLASHLIGHT_SEGMENTS);
    lighting.dispose();
  });

  it('attaches a lantern to an object and follows it', () => {
    const scene = new Scene();
    const lighting = new SceneLighting(scene, { quality: QUALITY_PRESETS.MEDIUM });
    const prop = new Object3D();
    scene.add(prop);
    const lantern = lighting.attach(prop, 'LANTERN', { offset: { x: 0, y: 2, z: 0 } });
    prop.position.set(5, 0, 3);
    prop.updateMatrixWorld();
    lighting.update(DEFAULT_LOOK, 1, new Vector3(5, 1, 5));
    expect(lantern.position.toArray()).toEqual([5, 2, 3]);
    const lit = lighting.points.find((p) => p.intensity > 0)!;
    expect(lit.position.toArray()).toEqual([5, 2, 3]);
    lantern.strength = 0;
    lighting.update(DEFAULT_LOOK, 1, new Vector3(5, 1, 5));
    expect(lighting.points.every((p) => p.intensity === 0)).toBe(true);
    lighting.dispose();
  });

  it('the fire warms the ground as far as it keeps enemies out, and not much further (#394)', async () => {
    await initSim();
    const content = loadGameContent();
    const sim = createSim({
      seed: 'light',
      mode: 'SINGLE_PLAYER',
      content,
      staticWorld: FLAT_GROUND,
      campfireOn: true,
    });
    const lighting = new SceneLighting(new Scene(), { quality: QUALITY_PRESETS.MEDIUM });
    const fire = lighting.addFire({ x: 0, y: 1, z: 0 }, DEFAULT_LOOK.fire.radius);
    const { fuelMax } = sim.campfire!.state();
    for (const share of [1, 0.5, 0.25, 0.125, 0.06, 0.03]) {
      // (Growing eases in: a few seconds for the light to be as large as its fuel.)
      for (let t = 0; t < 200; t++) {
        sim.campfire!.setFuel(share * fuelMax);
        sim.tickOnce();
      }
      const { radius, fullRadius, safeRadius } = sim.campfire!.state();
      fire.radius = DEFAULT_LOOK.fire.radius * (radius / fullRadius);
      lighting.update(DEFAULT_LOOK, 0, new Vector3(0, 1, 3));
      const p = lighting.points.find((q) => q.intensity > 0)!;
      /** Light on flat ground `r` metres out, as three.js draws a point light, without the flicker. */
      const onGround = (r: number) => {
        const d = Math.hypot(r, p.position.y);
        const end = Math.max(0, 1 - (d / p.distance) ** 4) ** 2;
        return ((p.intensity / fire.level) * end * (p.position.y / d)) / d ** p.decay;
      };
      expect(onGround(safeRadius), `${share}: at the edge`).toBeGreaterThan(0.12);
      expect(onGround(safeRadius * 1.4), `${share}: past it`).toBeLessThan(0.01);
    }
    lighting.dispose();
  });

  it('a fire burning low keeps its light when a lamp is nearer (#394)', () => {
    const lighting = new SceneLighting(new Scene(), {
      quality: QUALITY_PRESETS.LOW,
      budget: { ...LIGHT_BUDGETS.LOW, point: 1 },
    });
    const fire = lighting.addFire({ x: 0, y: 1, z: 0 }, DEFAULT_LOOK.fire.radius);
    const lamp = new Object3D();
    lamp.position.set(1.5, 2, -1);
    lighting.attach(lamp, 'LANTERN');
    for (const share of [1, 0.65, 0.33, 0.3]) {
      fire.radius = DEFAULT_LOOK.fire.radius * share;
      fire.strength = share;
      for (const [x, z] of [
        [4, 0],
        [4, -4],
        [-4, 4],
      ] as const) {
        lighting.update(DEFAULT_LOOK, 0, new Vector3(x, 4, z));
        expect(fire.request.slot, `${share} from ${x}, ${z}`).toBe(0);
      }
    }
    lighting.dispose();
  });

  it('the embers of a dead fire light a step of ground and no more, by the fire’s own light (#394)', () => {
    const lighting = new SceneLighting(new Scene(), { quality: QUALITY_PRESETS.LOW });
    const fire = lighting.addFire({ x: 0, y: 1, z: 0 }, 9);
    const pool = lighting.points.length;
    fire.radius = 0;
    fire.strength = 0;
    const lit = () => lighting.points.filter((p) => p.intensity > 0);
    lighting.update(DEFAULT_LOOK, 0, new Vector3(0, 1, 8));
    expect(lit()).toHaveLength(0);
    let before = Infinity;
    for (const glow of [1, 0.6, 0.2]) {
      fire.embers = glow;
      lighting.update(DEFAULT_LOOK, 0, new Vector3(0, 1, 8));
      expect(lit()).toHaveLength(1);
      const p = lit()[0]!;
      // Nothing beyond a metre and a bit of ground, far from what a burning fire keeps safe.
      expect(Math.sqrt(p.distance ** 2 - p.position.y ** 2)).toBeLessThan(1.4);
      expect(p.color.r).toBeGreaterThan(p.color.g * 3);
      expect(p.intensity).toBeLessThan(before);
      before = p.intensity;
    }
    expect(lighting.points).toHaveLength(pool);
    fire.embers = 0;
    lighting.update(DEFAULT_LOOK, 0, new Vector3(0, 1, 8));
    expect(lit()).toHaveLength(0);
    lighting.dispose();
  });

  it('flickers the fire around its signed-off intensity', () => {
    const lighting = new SceneLighting(new Scene(), { quality: QUALITY_PRESETS.LOW });
    const fire = lighting.addFire({ x: 0, y: 1, z: 0 }, 9);
    const levels: number[] = [];
    for (let t = 0; t < 10; t += 0.05) {
      lighting.update(DEFAULT_LOOK, t, new Vector3(0, 1, 3));
      levels.push(fire.level);
    }
    expect(Math.min(...levels)).toBeGreaterThan(0.7);
    expect(Math.max(...levels)).toBeLessThan(1.3);
    expect(Math.max(...levels) - Math.min(...levels)).toBeGreaterThan(0.1);
    lighting.dispose();
  });
});

describe('flashlight cookie', () => {
  it('is a static soft hotspot that never brightens outwards (no rings or speckles)', () => {
    expect(cookieProfile(0)).toBeCloseTo(1, 5);
    expect(cookieProfile(1)).toBe(0);
    let prev = Infinity;
    for (let r = 0; r <= 1; r += 0.01) {
      const v = cookieProfile(r);
      expect(v).toBeLessThanOrEqual(prev + 1e-9);
      prev = v;
    }
  });
});

describe('beamGroundHit', () => {
  it('finds where a downward beam meets the ground, and misses an upward one', () => {
    const out = new Vector3();
    const hit = beamGroundHit(
      new Vector3(0, 2, 0),
      new Vector3(0, -1, -1).normalize(),
      20,
      () => 0,
      out,
    );
    expect(hit).not.toBeNull();
    expect(out.z).toBeCloseTo(-2, 1);
    expect(out.y).toBe(0);
    expect(beamGroundHit(new Vector3(0, 2, 0), new Vector3(0, 1, 0), 20, () => 0, out)).toBeNull();
  });
});

describe('solveTwoBone', () => {
  it('reaches a reachable target with the given bone lengths, elbow towards the pole', () => {
    const elbow = new Vector3();
    const wrist = new Vector3();
    const root = new Vector3(0, 1.4, 0);
    const target = new Vector3(0.1, 1.1, -0.4);
    solveTwoBone(root, 0.3, 0.27, target, new Vector3(0, -1, 0), elbow, wrist);
    expect(wrist.distanceTo(target)).toBeLessThan(1e-6);
    expect(elbow.distanceTo(root)).toBeCloseTo(0.3, 6);
    expect(elbow.distanceTo(wrist)).toBeCloseTo(0.27, 6);
    expect(elbow.y).toBeLessThan((root.y + wrist.y) / 2);
  });

  it('stretches towards an unreachable target without exceeding the chain', () => {
    const elbow = new Vector3();
    const wrist = new Vector3();
    solveTwoBone(
      new Vector3(),
      0.3,
      0.3,
      new Vector3(0, 0, -5),
      new Vector3(0, -1, 0),
      elbow,
      wrist,
    );
    expect(wrist.length()).toBeLessThanOrEqual(0.6);
    expect(wrist.z).toBeLessThan(-0.59);
  });
});

/** A minimal right arm with the shared skeleton's (sanitised) bone names, along +X. */
function makeArm(): { body: Group; hand: Bone } {
  const body = new Group();
  const chest = new Bone();
  chest.position.set(0, 1.4, 0);
  const named = (name: string, x: number, y = 0, z = 0) => {
    const b = new Bone();
    b.name = name;
    b.position.set(x, y, z);
    return b;
  };
  const upper = named('UpperArmR', -0.18);
  const fore = named('LowerArmR', 0, -0.3);
  const hand = named('HandR', 0, -0.27);
  fore.add(hand);
  upper.add(fore);
  chest.add(upper);
  body.add(chest);
  // Hand frame: fingers along -Y, index towards -Z, pinky +Z, thumb on the palm side (-X).
  for (const f of ['Index', 'Middle', 'Ring', 'Pinky']) {
    const z = { Index: -0.03, Middle: -0.01, Ring: 0.01, Pinky: 0.03 }[f]!;
    const b2 = named(`${f}2R`, 0, -0.09, z);
    const b3 = named(`${f}3R`, 0, -0.03);
    b2.add(b3);
    hand.add(b2);
  }
  const thumb = named('Thumb2R', -0.02, -0.03, -0.03);
  hand.add(thumb);
  return { body, hand };
}

describe('flashlight model', () => {
  it('reads in the hand: utility-light size, not a black metal, with a moonlight rim', () => {
    const model = createFlashlightModel();
    // #211 targets: a 15–20 cm tube, about 2.5 cm across, the head flaring to 3.5–4 cm.
    expect(FLASHLIGHT_LENGTH).toBeGreaterThanOrEqual(0.15);
    expect(FLASHLIGHT_LENGTH).toBeLessThanOrEqual(0.2);
    const box = new Box3().setFromObject(model.root.children[0]!);
    const size = box.getSize(new Vector3());
    expect(Math.max(size.x, size.z)).toBeGreaterThanOrEqual(0.035);
    expect(Math.max(size.x, size.z)).toBeLessThanOrEqual(0.043);
    const barrel = model.root.children[0] as Mesh;
    const material = barrel.material as MeshStandardMaterial;
    // No environment map in the scene: a metal would lose its diffuse response and read black.
    expect(material.metalness).toBeLessThanOrEqual(0.3);
    expect(material.customProgramCacheKey()).toBe('flashlight-rim');
    const shader = {
      uniforms: {} as Record<string, { value: unknown }>,
      fragmentShader: 'void main() {\n#include <emissivemap_fragment>\n}',
      vertexShader: '',
    };
    material.onBeforeCompile(shader as never, undefined as never);
    expect(shader.fragmentShader).toContain('totalEmissiveRadiance += uRim');
    expect(shader.uniforms.uRim).toBeDefined();
    // The lens sits just past the head, where the beam starts.
    expect(model.lens.position.y).toBeGreaterThan(FLASHLIGHT_LENGTH);
    model.dispose();
  });
});

describe('FlashlightHold', () => {
  it('puts the flashlight in the hand and aims the beam where asked', () => {
    const { body, hand } = makeArm();
    const hold = new FlashlightHold(createFlashlightModel());
    hold.bind(body);
    expect(hold.bound).toBe(true);
    expect(hold.model.root.parent).toBe(hand);
    const aim = aimFromYawPitch(0, 0.1, new Vector3());
    const lens = new Vector3();
    const beam = new Vector3();
    for (let i = 0; i < 120; i++) hold.update(aim, 0, true, 1 / 60, lens, beam);
    expect(hold.weight).toBeGreaterThan(0.99);
    // Exactly along the aim's heading, tipped down by the droop so the beam meets the ground.
    const drooped = aimFromYawPitch(0, 0.1 - HOLD_TUNING.droop, new Vector3());
    expect(beam.angleTo(drooped)).toBeLessThan(0.01);
    // The lens is at the front of the flashlight, out in front of the shoulder.
    const handPos = hand.getWorldPosition(new Vector3());
    expect(lens.distanceTo(handPos)).toBeLessThan(0.25);
    expect(lens.z).toBeLessThan(-0.15);
  });

  it('lowers the arm when switched off but keeps the flashlight in hand', () => {
    const { body, hand } = makeArm();
    const hold = new FlashlightHold(createFlashlightModel());
    hold.bind(body);
    const aim = new Vector3(0, 0, -1);
    const lens = new Vector3();
    const beam = new Vector3();
    for (let i = 0; i < 120; i++) hold.update(aim, 0, false, 1 / 60, lens, beam);
    expect(hold.weight).toBeLessThan(0.01);
    expect(hold.model.root.parent).toBe(hand);
  });

  it('re-binds to a new body (a body-frame change) and ignores bodies without the bones', () => {
    const hold = new FlashlightHold(createFlashlightModel());
    const a = makeArm();
    const b = makeArm();
    hold.bind(a.body);
    hold.bind(b.body);
    expect(hold.model.root.parent).toBe(b.hand);
    hold.bind(new Group());
    expect(hold.bound).toBe(false);
    expect(hold.model.root.parent).toBeNull();
  });

  it('builds a coarser barrel for the software tier, with vertex colours to match', () => {
    const full = createFlashlightModel();
    const lite = createFlashlightModel(FLASHLIGHT_SEGMENTS_LITE);
    const count = (m: typeof full) =>
      (m.root.children[0] as Mesh).geometry.attributes.position!.count;
    const colours = (m: typeof full) =>
      (m.root.children[0] as Mesh).geometry.attributes.color!.count;
    expect(count(lite)).toBeLessThan(count(full) / 2);
    expect(colours(lite)).toBe(count(lite));
    expect(colours(full)).toBe(count(full));
    full.dispose();
    lite.dispose();
  });
});

describe('the shadow in the viewer’s own beam (#413)', () => {
  it('leaves out whoever holds it and all they hold, whenever they took it up; nobody else', () => {
    const scene = new Scene();
    const lighting = new SceneLighting(scene, { quality: QUALITY_PRESETS.HIGH });
    const camera = new PerspectiveCamera();
    seeHolders(camera);
    const [mine, theirs] = [true, false].map((local) => {
      const root = new Group();
      const body = new Mesh();
      body.castShadow = true;
      root.add(new Group().add(body));
      castPointShadows(root);
      scene.add(root);
      const light = new PlayerFlashlight(lighting, local);
      const frame = () => light.update(root, new Vector3(0, 0, -1), 0, 1 / 60);
      frame();
      const club = new Mesh(); // taken in the hand later on
      body.add(club);
      frame();
      const never = new Mesh(); // a part that is not drawn at all stays so
      never.layers.disableAll();
      body.add(never);
      frame();
      return { body, club, never };
    });
    const spot = scene.getObjectByName('pool-spot-0') as SpotLight;
    expect(spot.castShadow).toBe(true);
    // As three picks what goes into a shadow map: the shadow camera's own layers, if it has any but
    // the usual one, or else the viewer's (which are the sun's).
    const own = spot.shadow.camera.layers;
    expect(own.mask & ~1).not.toBe(0);
    for (const part of [mine!.body, mine!.club]) {
      expect(part.layers.test(own)).toBe(false);
      expect(part.layers.test(camera.layers)).toBe(true);
    }
    for (const part of [theirs!.body, theirs!.club, new Mesh()]) {
      expect(part.layers.test(own)).toBe(true);
      expect(part.layers.test(camera.layers)).toBe(true);
    }
    expect(mine!.never.layers.mask).toBe(0);
    // The other side of it: an enemy in the beam still throws a shadow there; and by a fire that
    // throws shadows (High and Ultra) everybody does, the holder too.
    const enemy = new Mesh();
    enemy.castShadow = true;
    castPointShadows(enemy);
    expect(enemy.layers.test(own)).toBe(true);
    const fires: PointLight[] = [];
    scene.traverse((o) => {
      const light = o as PointLight;
      if (light.isPointLight && light.castShadow) fires.push(light);
    });
    expect(fires.length).toBeGreaterThan(0);
    for (const fire of fires)
      for (const part of [mine!.body, theirs!.body, enemy])
        expect(part.layers.test(fire.shadow.camera.layers)).toBe(true);
    lighting.dispose();
  });
});

describe('CampfireView', () => {
  it('draws the whole fire in a handful of calls and follows the light’s flicker', () => {
    const fire = new CampfireView('test-fire');
    const draws: string[] = [];
    fire.root.traverse((o) => {
      if ((o as Mesh).isMesh || (o as { isPoints?: boolean }).isPoints) draws.push(o.type);
    });
    // Logs, stones, ash, coals (merged), flames, smoke and embers: one draw each.
    expect(draws.length).toBe(7);
    // The logs and the coals share one program (playable 8: Low had 42 for 40): one key, and the
    // same shader text from both, the uniform `uCoal` choosing which is shaded.
    const shared: MeshStandardMaterial[] = [];
    fire.root.traverse((o) => {
      const m = (o as Mesh).material as MeshStandardMaterial | undefined;
      if (m?.customProgramCacheKey?.() === 'campfire-fire' && !shared.includes(m)) shared.push(m);
    });
    expect(shared).toHaveLength(2);
    const compiled = shared.map((m) => {
      const shader = {
        uniforms: {} as Record<string, { value: unknown }>,
        vertexShader: ShaderLib.standard.vertexShader,
        fragmentShader: ShaderLib.standard.fragmentShader,
      };
      m.onBeforeCompile(shader as never, null as never);
      return shader;
    });
    expect(compiled[0]!.fragmentShader).toBe(compiled[1]!.fragmentShader);
    expect(compiled.map((c) => c.uniforms.uCoal!.value).sort()).toEqual([0, 1]);
    // The program's key is the same only with the same maps: the coals' change nothing.
    const [logs, coals] = compiled[0]!.uniforms.uCoal!.value === 0 ? shared : [...shared].reverse();
    for (const key of ['map', 'normalMap', 'roughnessMap'] as const)
      expect(!!coals![key], key).toBe(!!logs![key]);
    expect(coals!.normalScale.toArray()).toEqual([0, 0]);
    fire.update(2, 0.7, 1);
    const flames = (fire.root.children[0]!.children as Mesh[]).find(
      (m) => (m.material as ShaderMaterial).uniforms?.uCore,
    )!;
    expect((flames.material as ShaderMaterial).uniforms.uLevel!.value).toBe(0.7);
    expect((flames.material as ShaderMaterial).uniforms.uTime!.value).toBe(2);
    fire.dispose();
  });

  it('builds a lighter fire for the software tier: coarser, no smoke, normal maps or shadows', () => {
    const measure = (fire: CampfireView) => {
      let vertices = 0;
      let draws = 0;
      let casts = false;
      let normalMaps = false;
      fire.root.traverse((o) => {
        const m = o as Mesh;
        if (!m.isMesh && !(o as { isPoints?: boolean }).isPoints) return;
        draws++;
        vertices += m.geometry.attributes.position!.count;
        casts ||= m.castShadow;
        normalMaps ||= Boolean((m.material as MeshStandardMaterial).normalMap);
      });
      return { vertices, draws, casts, normalMaps };
    };
    const full = new CampfireView('test-fire');
    const lite = new CampfireView('test-fire', undefined, 'LITE');
    const f = measure(full);
    const l = measure(lite);
    expect(f).toMatchObject({ draws: 7, casts: true, normalMaps: true });
    // Logs, stones, ash, coals, flames and embers: the smoke column is left out.
    expect(l).toMatchObject({ draws: 6, casts: false, normalMaps: false });
    expect(l.vertices).toBeLessThan(f.vertices / 4);
    full.dispose();
    lite.dispose();
  });
});
