import { readFileSync } from 'node:fs';
import { type InstancedMesh, type Material, type Mesh, ShaderLib, Texture, Vector3 } from 'three';
import { beforeAll, expect, it, vi } from 'vitest';
import { QUALITY_PRESETS } from '../src/engine/quality';
import { readBody } from '../src/scenes/look-trial/body';
import type { Crop } from '../src/scenes/look-trial/scatter';
import { CHAIRS, STAIRS, TOWER } from '../src/scenes/look-trial/layout';
import type { LookTrial } from '../src/scenes/look-trial/look-trial';
import { glowSeen, landBeam, lowestLook } from '../src/scenes/look-trial/beam';
import { crosshairPoint, pitchTo } from '../src/camera/crosshair';
import { ThirdPersonCamera } from '../src/camera/third-person-camera';
import { LAMP_REACH, lampMap } from '../src/scenes/look-trial/lamp-map';

/** What the textures show is no matter here, and painting them takes most of the time. */
vi.mock('../src/scenes/look-trial/textures', async (original) => {
  const { Texture } = await import('three');
  const real = Object.entries(await original<object>());
  return Object.fromEntries(
    real.map(([name, v]) => [name, typeof v === 'function' ? () => new Texture() : (v as unknown)]),
  );
});

/** Whether a material's shader looks for the mark (`aHold`) that makes a shape go as a whole. */
const reads = (m: Material) => {
  const shader = { ...ShaderLib.standard, uniforms: {} };
  m.onBeforeCompile(shader as never, null as never);
  return shader.vertexShader.includes('attribute float aHold');
};

let trial: LookTrial;
beforeAll(async () => {
  const trialModule = await import('../src/scenes/look-trial/look-trial');
  const still = (name: string) => ({
    shape: readBody(
      new Uint8Array(readFileSync(new URL(`../src/scenes/look-trial/${name}.bin`, import.meta.url)))
        .buffer,
    ).geometry,
    paint: { color: new Texture(), relief: new Texture() },
  });
  trial = new trialModule.LookTrial(QUALITY_PRESETS.MEDIUM, { dispose: () => undefined } as never, {
    standing: still('hollowed-standing'),
    sitting: still('hollowed-sitting'),
    guardian: still('guardian'),
  });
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
  const lanterns = (trial as unknown as { lanterns: Vector3[] }).lanterns;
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
        const near = lanterns.filter((o) => Math.hypot(o.x - x, o.z - z) < LAMP_REACH);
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
