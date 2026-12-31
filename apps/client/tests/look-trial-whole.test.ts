import { readFileSync } from 'node:fs';
import { createRng } from '@fch/shared';
import {
  type InstancedMesh,
  type Material,
  type Mesh,
  PerspectiveCamera,
  ShaderLib,
  type Sphere,
  Texture,
  Vector3,
} from 'three';
import { beforeAll, expect, it, vi } from 'vitest';
import { QUALITY_PRESETS } from '../src/engine/quality';
import { readBody } from '../src/scenes/look-trial/body';
import type { Crop } from '../src/scenes/look-trial/scatter';
import { CAMPSITE, CHAIRS, STAIRS, TOWER } from '../src/scenes/look-trial/layout';
import type { LookTrial } from '../src/scenes/look-trial/look-trial';
import { airReach, glowSeen, landBeam, lowestLook } from '../src/scenes/look-trial/beam';
import { crosshairPoint, pitchTo } from '../src/camera/crosshair';
import { STAND_OFF } from '../src/scenes/look-trial/boom';
import { ThirdPersonCamera } from '../src/camera/third-person-camera';
import { type Lamp, lampMap, reachOf } from '../src/scenes/look-trial/lamp-map';

/** What the textures show is no matter here, and painting them takes most of the time. */
vi.mock('../src/scenes/look-trial/textures', async (original) => {
  const { Texture } = await import('three');
  const real = Object.entries(await original<object>());
  const none = Object.fromEntries(
    real.map(([name, v]) => [name, typeof v === 'function' ? () => new Texture() : (v as unknown)]),
  );
  const all = new Proxy({}, { get: () => new Texture() });
  return { ...none, painting: () => ({ next: () => ({ done: true, value: all }) }) };
});

/** Whether a material's shader looks for the mark (`aHold`) that makes a shape go as a whole. */
const reads = (m: Material) => {
  const shader = { ...ShaderLib.standard, uniforms: {} };
  m.onBeforeCompile(shader as never, null as never);
  return shader.vertexShader.includes('attribute float aHold');
};

const build = async (level: 'MEDIUM' | 'LOW') => {
  const trialModule = await import('../src/scenes/look-trial/look-trial');
  const still = (name: string) => ({
    shape: readBody(
      new Uint8Array(readFileSync(new URL(`../src/scenes/look-trial/${name}.bin`, import.meta.url)))
        .buffer,
    ).geometry,
    paint: { color: new Texture(), relief: new Texture() },
  });
  return new trialModule.LookTrial(QUALITY_PRESETS[level], { dispose: () => undefined } as never, {
    standing: still('hollowed-standing'),
    sitting: still('hollowed-sitting'),
    guardian: still('guardian'),
  });
};
let trial: LookTrial;
beforeAll(async () => {
  trial = await build('MEDIUM');
}, 60_000);

it('lets nothing people left be cut open near the camera but what has to be', () => {
  trial.root.updateMatrixWorld(true);
  const crops = (trial as unknown as { plants: { rows: { crop: Crop; meshes: Mesh[] }[] } }).plants;
  const where = new Map<Mesh, Float32Array>();
  for (const { crop, meshes } of crops.rows) for (const m of meshes) where.set(m, crop.matrices);
  const cut = new Set<string>();
  let whole = 0;
  trial.root.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh || (o as InstancedMesh).isInstancedMesh !== where.has(mesh)) return;
    const { material } = mesh;
    // Where a shader reads the mark and the shape lacks it, it is cut open metre by metre.
    if (Array.isArray(material) || !reads(material)) return;
    if (mesh.geometry.getAttribute('aHold')) return void whole++;
    const m = where.get(mesh) ?? mesh.matrixWorld.elements;
    const [x, z] = [m[12]!, m[14]!];
    const near = (s: { x: number; z: number }, r: number) => Math.hypot(x - s.x, z - s.z) < r;
    if (material === (trial as unknown as { eyes: Material }).eyes) return; // go with their watcher
    // Too big to vanish; with someone in it; ankle-high, out of the camera's way.
    if (near(TOWER, 0.1)) cut.add('tower');
    else if (near(CHAIRS, 0.7)) cut.add('taken chair');
    else if (near(STAIRS, 5.5)) cut.add('boots at the stairs');
    else cut.add(`${mesh.name || 'something'} at ${x.toFixed(1)}, ${z.toFixed(1)}`);
  });
  // Marked too late, a shape misses it: the scatter draws copies of what it has when added.
  expect([...cut].sort()).toEqual(['boots at the stairs', 'taken chair', 'tower']);
  expect(whole).toBeGreaterThan(60);
});

it('lights the ground round every lantern, however far off the camera is', () => {
  const lanterns = (trial as unknown as { lanterns: Lamp[] }).lanterns;
  expect(lanterns.length).toBeGreaterThan(3);
  const { map, area } = lampMap(lanterns);
  const data = map.image.data as Float32Array;
  const [x0, z0, w, d] = area.toArray() as [number, number, number, number];
  const lit = (x: number, z: number) =>
    [0, 1, 2].flatMap((n) => {
      const at = ((Math.floor(z - z0) + n * d) * w + Math.floor(x - x0)) * 4;
      return data[at + 3] ? [`${data[at]!.toFixed(2)} ${data[at + 2]!.toFixed(2)}`] : [];
    });
  for (const l of lanterns)
    for (let a = 0; a < 6.28; a += 0.4)
      for (const r of [0, 2, 4, 6]) {
        const [x, z] = [l.x + r * Math.cos(a), l.z + r * Math.sin(a)];
        const near = lanterns.filter((o) => Math.hypot(o.x - x, o.z - z) < reachOf(o));
        // More than three at one place would show a seam where the next is left out.
        expect(near.length).toBeLessThanOrEqual(3);
        for (const o of near) expect(lit(x, z)).toContain(`${o.x.toFixed(2)} ${o.z.toFixed(2)}`);
      }
});

it('has no glow left by the time the camera gets into the beam, from any side', () => {
  const lens = new Vector3(0, 1.2, 0);
  const aim = new Vector3(0.1, -0.1, -1).normalize();
  const eye = new Vector3();
  // Inside the cone that is drawn: 11 m long, 2.6 m wide at its end.
  const inside = () => {
    const along = eye.clone().sub(lens).dot(aim);
    const out = eye.clone().sub(lens).addScaledVector(aim, -along).length();
    return along > 0 && along < 11 && out < (along * 2.6) / 11;
  };
  let entered = 0;
  for (let k = 0; k < 24; k++) {
    // Straight through, and out at the other side, 0.15 m a frame.
    const from = new Vector3(8 * Math.cos(k), 1.5 + Math.sin(3 * k), -4 - 9 * Math.sin(k));
    const to = new Vector3(-from.x, 1, -8 - from.z);
    let last: number | null = null;
    const steps = Math.ceil(from.distanceTo(to) / 0.15);
    for (let i = 0; i <= steps; i++) {
      eye.lerpVectors(from, to, i / steps);
      const share = glowSeen(eye, lens, aim);
      if (inside()) entered++;
      if (inside()) expect(share).toBe(0);
      if (last !== null) expect(Math.abs(share - last)).toBeLessThan(0.2);
      last = share;
    }
  }
  expect(entered).toBeGreaterThan(100);
  // Over the player's own shoulder it is all there.
  expect(glowSeen(new Vector3(0.4, 2.3, 4), lens, aim)).toBe(1);
});

it('ends the lit air at the trunk the beam falls on, and draws it back evenly', () => {
  const lens = new Vector3(0, 1, 0);
  const aim = new Vector3(0, 0, -1);
  const at = (x: number, z = -4) => airReach(lens, aim, 9, [{ x, z, r: 0.5 }]);
  expect(at(0)).toBeCloseTo(3.5);
  expect([at(2.5), at(0, 4), at(0, -12)]).toEqual([9, 9, 9]);
  // A view that turns past it, two degrees a frame.
  for (let x = -3; x < 3; x += 0.14) expect(Math.abs(at(x + 0.14) - at(x))).toBeLessThan(1.6);
});

it('ends the lit air at a tent’s door, from wherever the beam goes in', async () => {
  const { columnsOf } = await import('../src/scenes/look-trial/look-trial');
  const lens = new Vector3(0, 1, 0);
  for (const yaw of [0, 0.4, -0.75]) {
    const [cos, sin] = [Math.cos(yaw), Math.sin(yaw)];
    // Its door is 2 m off, straight ahead, and the beam would land on its floor.
    const [w, h, d] = [1.46, 1.9, 2.5].map((v) => v * 1.12) as [number, number, number];
    // A slab takes the room nobody walks in along with it.
    const slab = { x: -4.8 * sin, z: -4.8 * cos, yaw, w: w + STAND_OFF, d: d + STAND_OFF, h };
    const tent = columnsOf(slab);
    const air = airReach(lens, new Vector3(-sin, 0, -cos), 5, tent);
    expect(air).toBeGreaterThan(1.8);
    expect(air).toBeLessThan(2.1);
  }
});

it.each([
  ['upright', 390 / 844],
  ['on its side', 844 / 390],
])('the beam grows and shrinks evenly as the view tilts, %s', (_, aspect) => {
  const at = { x: 3, y: 0.4, z: -5 };
  const dir = new Vector3();
  const point = new Vector3();
  // Where a held lamp is: at the hip, a little ahead and to the side.
  const lens = new Vector3(at.x + 0.25, at.y + 1, at.z - 0.35);
  const lengths: number[] = [];
  for (let degrees = -85; degrees <= 85; degrees++) {
    const view = new ThirdPersonCamera();
    view.setAspect(aspect);
    const pitch = (degrees * Math.PI) / 180;
    view.update({ focus: at, yaw: 0, pitch, aiming: false, side: 1 }, 1);
    const eye = view.camera.position;
    view.camera.updateMatrixWorld();
    view.camera.getWorldDirection(dir);
    crosshairPoint(eye, dir, at.y, view.portraitAmount, point);
    landBeam(eye, at, point, view.portraitAmount);
    const aim = point.clone().sub(lens).normalize();
    expect(aim.z).toBeLessThan(0);
    // As far as the light carries, or to the ground.
    lengths.push(Math.min(11, aim.y < 0 ? (lens.y - at.y) / -aim.y : Infinity));
  }
  expect(Math.max(...lengths)).toBe(11);
  expect(Math.min(...lengths)).toBeGreaterThan(1);
  for (let i = 1; i < lengths.length; i++)
    expect(Math.abs(lengths[i]! / lengths[i - 1]! - 1), `${i - 86} to ${i - 85}`).toBeLessThan(0.1);
});

it.each([
  ['upright', 390 / 844],
  ['on its side', 844 / 390],
])('looking as far down as one may, view, aim and beam agree, %s', (_, aspect) => {
  const at = { x: 3, y: 0.4, z: -5 };
  const view = new ThirdPersonCamera();
  view.setAspect(aspect);
  const look = lowestLook(view.rig.aimTilt);
  view.update({ focus: at, yaw: 0, pitch: look, aiming: false, side: 1 }, 1);
  view.camera.updateMatrixWorld();
  const dir = view.camera.getWorldDirection(new Vector3());
  const degrees = (rad: number) => (rad * 180) / Math.PI;
  expect(degrees(Math.asin(dir.y))).toBeCloseTo(-60, 1);
  const point = crosshairPoint(view.camera.position, dir, at.y, view.portraitAmount, new Vector3());
  // What the game sends (`aimPitchOffset`): the aim from the player to that point.
  const held = at.y + 1;
  const sent = look + view.portraitAmount * (pitchTo(at.x, held, at.z, point) - look);
  landBeam(view.camera.position, at, point, view.portraitAmount);
  // The drawn beam, measured from where the sent aim starts.
  const drawn = Math.atan2(point.y - held, Math.hypot(point.x - at.x, point.z - at.z));
  expect(Math.abs(degrees(drawn - sent)), `${degrees(drawn)}, ${degrees(sent)}`).toBeLessThan(6);
});

it('keeps the ropes and ties on what people made, however little room there is', () => {
  // More than the game itself draws besides the plants (triangles), or nothing would have to give way.
  const others = 170_000;
  const shown = trial as unknown as {
    plants: {
      others: number;
      near: number;
      drawn: number;
      update(camera: PerspectiveCamera, now: number): void;
      rows: { crop: Crop; cells: { sphere: Sphere; shown: number }[] }[];
    };
  };
  const { plants } = shown;
  plants.others = others;
  const made = plants.rows.filter((r) => r.crop.keep && r.crop.levels.length > 1);
  expect(made.length).toBeGreaterThan(10);
  const camera = new PerspectiveCamera(50, 844 / 390, 0.1, 300);
  let [close, tightest, now] = [0, 1, 0];
  for (let x = -20; x <= 20; x += 8)
    for (let z = -74; z <= 10; z += 7)
      for (let turn = 0; turn < 6; turn++) {
        camera.position.set(x, 2.6 + trial.heightAt(x, z), z);
        camera.rotation.set(0, turn, 0);
        plants.update(camera, (now += 5));
        tightest = Math.min(tightest, plants.near);
        expect(plants.drawn).toBeLessThan(715_000);
        for (const { cells } of made)
          for (const c of cells)
            if (c.shown >= 0 && Math.hypot(c.sphere.center.x - x, c.sphere.center.z - z) < 11) {
              close++;
              expect(c.shown).toBe(0);
            }
      }
  // The squeeze was on, and there was something to keep.
  expect(tightest).toBeLessThan(0.6);
  expect(close).toBeGreaterThan(200);
});

it.each([0, 45, 90, 135, 180, 225, 270, 315])(
  'has them back before a player running up from %d° can miss them',
  (deg) => {
    const { plants } = trial as unknown as {
      plants: {
        others: number;
        update(camera: PerspectiveCamera, now: number): void;
        rows: { crop: Crop; cells: { sphere: Sphere; shown: number; done: number }[] }[];
      };
    };
    plants.others = 119_100;
    const made = plants.rows.filter((r) => r.crop.keep && r.crop.levels.length > 1);
    const camera = new PerspectiveCamera(50, 844 / 390, 0.1, 300);
    const tent = { x: CAMPSITE.x + 0.9, z: CAMPSITE.z - 1.4 };
    let now = 1000 * (1 + deg); // later than the direction before
    // Running in from 24 m, 30 frames a second.
    const [dx, dz] = [Math.sin((deg * Math.PI) / 180), Math.cos((deg * Math.PI) / 180)];
    for (let d = 24; d > 4; d -= 5.5 / 30) {
      const [x, z] = [tent.x + dx * d, tent.z + dz * d];
      camera.position.set(x, 2.6 + trial.heightAt(x, z), z);
      camera.lookAt(tent.x, 1, tent.z);
      plants.update(camera, (now += 1 / 30));
      for (const { cells } of made)
        for (const { sphere, shown } of cells)
          if (shown >= 0 && Math.hypot(sphere.center.x - x, sphere.center.z - z) < 9)
            expect(shown).toBe(0);
    }
  },
);

it('shows on Low what people made from as far as on Medium, and stays inside the limit', async () => {
  const low = await build('LOW');
  type Shown = {
    plants: {
      others: number;
      detail: number;
      drawn: number;
      update(camera: PerspectiveCamera, now: number): void;
      rows: { crop: Crop }[];
    };
  };
  const reach = (t: LookTrial) => {
    const { plants } = t as unknown as Shown;
    return plants.rows
      .filter((r) => r.crop.keep)
      .map((r) => Math.min(60, Math.round(r.crop.levels.at(-1)!.until * plants.detail)));
  };
  expect(reach(low)).toEqual(reach(trial));
  const { plants } = low as unknown as Shown;
  plants.others = 119_100;
  const camera = new PerspectiveCamera(50, 844 / 390, 0.1, 300);
  let now = 0;
  for (let x = -20; x <= 20; x += 8)
    for (let z = -74; z <= 10; z += 7)
      for (let turn = 0; turn < 6; turn++) {
        camera.position.set(x, 2.6 + low.heightAt(x, z), z);
        camera.rotation.set(0, turn, 0);
        plants.update(camera, (now += 5));
        expect(plants.drawn).toBeLessThan(290_000);
      }
}, 60_000);

it('never shows a light without the post that carries it', async () => {
  for (const t of [trial, await build('LOW')]) {
    const { plants, flames } = t as unknown as {
      plants: { rows: { crop: Crop }[] };
      flames: Material;
    };
    const spots = (c: Crop) =>
      Array.from({ length: c.matrices.length / 16 }, (_, i) =>
        [12, 14].map((k) => c.matrices[i * 16 + k]!.toFixed(2)).join(),
      );
    const low = ({ levels: [near] }: Crop) => {
      near!.geometry.computeBoundingBox();
      return near!.geometry.boundingBox!.max.y < 0.5;
    };
    const carried = new Map<string, number>();
    for (const { crop } of plants.rows)
      if (crop.keep) for (const at of spots(crop)) carried.set(at, crop.levels.at(-1)!.until);
    let lights = 0;
    for (const { crop } of plants.rows)
      // A candle stands on the ground: no post carries it.
      if (crop.material === flames && crop.levels.length > 1 && !low(crop))
        for (const at of spots(crop)) {
          lights++;
          expect(carried.get(at)).toBeGreaterThanOrEqual(crop.levels.at(-1)!.until);
        }
    expect(lights).toBeGreaterThan(20);
  }
}, 60_000);

it('covers the ground at a player’s feet as finely on its side as upright', async () => {
  const rng = createRng('look-trial/feet-test');
  const spots = Array.from({ length: 24 }, () => [rng.float(-14, 16), rng.float(-60, 14)] as const);
  for (const [t, within] of [
    [trial, 7.5],
    [await build('LOW'), 3],
  ] as const) {
    const { plants } = t as unknown as {
      plants: {
        others: number;
        near: number;
        update(camera: PerspectiveCamera, now: number): void;
        rows: { crop: Crop; cells: { sphere: Sphere; shown: number }[] }[];
      };
    };
    // Less than the game itself brings (about 175 k, on Low 131 k), or most views would say nothing.
    plants.others = 119_100;
    const cover = plants.rows.filter((r) => r.crop.floor);
    expect(cover.length).toBeGreaterThan(8);
    let [seen, gave, now] = [0, 0, 0];
    for (const [x, z] of spots)
      for (const aspect of [390 / 844, 844 / 390]) {
        const { camera } = new ThirdPersonCamera();
        camera.aspect = aspect;
        camera.updateProjectionMatrix();
        camera.position.set(x, 2.6 + t.heightAt(x, z), z);
        // Put there afresh: carried a little way, models would still be changing.
        camera.position.x += 90;
        plants.update(camera, (now += 5));
        camera.position.x -= 90;
        plants.update(camera, (now += 5));
        // Where all else has given way and some heading is still over the limit, this does too.
        if (plants.near < 0.195) {
          gave++;
          continue;
        }
        for (const { crop, cells } of cover)
          for (const { sphere, shown } of cells)
            if (
              shown >= 0 &&
              Math.hypot(sphere.center.x - x, sphere.center.z - z) < Math.min(within, crop.floor!)
            ) {
              seen++;
              expect(shown).toBe(0);
            }
      }
    expect(gave, 'views of 48').toBeLessThan(t === trial ? 4 : 16);
    expect(seen).toBeGreaterThan(300);
  }
}, 60_000);
