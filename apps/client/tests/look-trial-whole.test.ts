import { BufferGeometry, type InstancedMesh, type Material, type Mesh, ShaderLib } from 'three';
import { expect, it, vi } from 'vitest';
import { QUALITY_PRESETS } from '../src/engine/quality';
import type { Crop } from '../src/scenes/look-trial/scatter';
import { CHAIRS, STAIRS, TOWER } from '../src/scenes/look-trial/layout';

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

it('lets nothing people left be cut open near the camera but what has to be', async () => {
  vi.stubGlobal('document', { createElement: canvas });
  const { LookTrial } = await import('../src/scenes/look-trial/look-trial');
  const still = () => new BufferGeometry();
  const trial = new LookTrial(QUALITY_PRESETS.MEDIUM, { dispose: () => undefined } as never, {
    standing: still(),
    sitting: still(),
    guardian: still(),
  });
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
  vi.unstubAllGlobals();
}, 60_000);
