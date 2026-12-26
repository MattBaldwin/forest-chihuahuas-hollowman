import {
  BoxGeometry,
  type InstancedMesh,
  type Material,
  type Mesh,
  PerspectiveCamera,
  ShaderLib,
  type Vector3,
} from 'three';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { QUALITY_PRESETS } from '../src/engine/quality';
import type { Crop } from '../src/scenes/look-trial/scatter';
import { CHAIRS, STAIRS, TOWER, TRAIL_LINE } from '../src/scenes/look-trial/layout';
import type { LookTrial } from '../src/scenes/look-trial/look-trial';
import { setScript, T } from '../src/scenes/look-trial/uniforms';

/** Every texture is painted on a canvas, which there is none of here: what is painted is no matter. */
const canvas = () => {
  const paint = new Proxy(
    {},
    {
      get: (_, name) =>
        name === 'getImageData' || name === 'createImageData'
          ? (...a: number[]) => {
              const [w, h] = a.slice(-2) as [number, number];
              return { data: new Uint8ClampedArray(w * h * 4), width: w, height: h };
            }
          : () => ({ addColorStop: () => undefined }),
      set: () => true,
    },
  );
  return { width: 1, height: 1, getContext: () => paint };
};

/** Whether a material's shader looks for the mark (`aHold`) that makes a shape go as a whole. */
const reads = (m: Material) => {
  const shader = { ...ShaderLib.standard, uniforms: {} };
  m.onBeforeCompile(shader as never, null as never);
  return shader.vertexShader.includes('attribute float aHold');
};

let trial: LookTrial;
beforeAll(async () => {
  vi.stubGlobal('document', { createElement: canvas });
  const trialModule = await import('../src/scenes/look-trial/look-trial');
  const still = () => new BoxGeometry();
  trial = new trialModule.LookTrial(QUALITY_PRESETS.MEDIUM, { dispose: () => undefined } as never, {
    standing: still(),
    sitting: still(),
    guardian: still(),
  });
}, 60_000);
afterAll(() => vi.unstubAllGlobals());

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

it('hands light from one lantern to the next in the dark, never between two frames', () => {
  setScript(0);
  const { lanterns } = trial as unknown as { lanterns: Vector3[] };
  const camera = new PerspectiveCamera();
  const burning = (x: number, y: number, z: number) => {
    camera.position.set(x, y, z);
    trial.cull(camera);
    const out = new Map<string, number>();
    for (const v of T.ltLamps.value) if (v.w) out.set(`${v.x} ${v.z}`, v.w);
    return out;
  };
  let last: Map<string, number> | null = null;
  const seen = new Set<string>();
  for (const [i, a] of TRAIL_LINE.slice(0, -1).entries()) {
    const b = TRAIL_LINE[i + 1]!;
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / 0.15);
    for (let k = 0; k < steps; k++) {
      const x = a.x + ((b.x - a.x) * k) / steps;
      const z = a.z + ((b.z - a.z) * k) / steps;
      const now = burning(x, trial.heightAt(x, z) + 2, z);
      for (const key of new Set([...now.keys(), ...(last ?? now).keys()])) {
        seen.add(key);
        const step = Math.abs((now.get(key) ?? 0) - ((last ?? now).get(key) ?? 0));
        // A run covers 0.15 m in a frame: a tenth of a second at least, from dark to bright.
        expect(step, `${key} from ${x.toFixed(1)}, ${z.toFixed(1)}`).toBeLessThan(0.5);
      }
      last = now;
    }
  }
  expect(seen.size).toBeGreaterThan(3);
  // Whoever comes up to one finds it alight.
  for (const { x, y, z } of lanterns)
    expect(burning(x, y, z + 2.5).get(`${x} ${z}`), `${x}, ${z}`).toBeGreaterThan(0.9);
});
