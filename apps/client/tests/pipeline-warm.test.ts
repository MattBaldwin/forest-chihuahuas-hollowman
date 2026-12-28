import {
  BoxGeometry,
  DepthTexture,
  DirectionalLight,
  FloatType,
  HalfFloatType,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  type Object3D,
  PerspectiveCamera,
  PointLight,
  Scene,
  Vector4,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import { describe, expect, it } from 'vitest';
import {
  MAX_SKIPPED,
  PROBE_LAYER,
  PipelineWarmQueue,
  SLOW_FRAME_MS,
  probeTarget,
  warmQueueWanted,
} from '../src/engine/pipeline-warm';

/** What a render would draw, as three.js picks it: shown, on the camera's layers, material on. */
function drawnBy(scene: Scene, camera: { layers: { test(l: unknown): boolean } }): Object3D[] {
  const out: Object3D[] = [];
  const walk = (o: Object3D) => {
    if (!o.visible) return;
    const m = o as Mesh;
    const counts = !(o as InstancedMesh).isInstancedMesh || (o as InstancedMesh).count > 0;
    if (o.layers.test(camera.layers as never) && m.isMesh && counts) {
      if ((m.material as MeshBasicMaterial).visible) out.push(o);
    }
    o.children.forEach(walk);
  };
  walk(scene);
  return out;
}

interface Frame {
  target: unknown;
  drawn: Object3D[];
  lights: Object3D[];
  shadowLayers: number[];
  shadowUpdate: boolean;
}

/** A renderer stand-in that records each render the queue makes. */
function fakeRenderer(scene: Scene) {
  const frames: Frame[] = [];
  let target: WebGLRenderTarget | null = null;
  let face = 0;
  let level = 0;
  const viewport = new Vector4(0, 0, 390, 844);
  const lights = () => {
    const l: (DirectionalLight | PointLight)[] = [];
    scene.traverse((o) => {
      if ((o as DirectionalLight).isLight) l.push(o as DirectionalLight);
    });
    return l;
  };
  const renderer = {
    shadowMap: { autoUpdate: true, needsUpdate: false },
    info: {
      autoReset: true,
      render: { calls: 120, triangles: 9000, points: 0, lines: 0, frame: 7 },
    },
    getRenderTarget: () => target,
    getActiveCubeFace: () => face,
    getActiveMipmapLevel: () => level,
    setRenderTarget: (t: WebGLRenderTarget | null, f = 0, lv = 0) => {
      target = t;
      face = f;
      level = lv;
      if (!t) viewport.set(0, 0, 390, 844);
    },
    setViewport: (v: Vector4) => viewport.copy(v),
    getViewport: (v: Vector4) => v.copy(viewport),
    render: (s: Scene, camera: PerspectiveCamera) => {
      const r = renderer.info.render;
      r.calls += 3;
      r.frame += 1;
      frames.push({
        target,
        drawn: drawnBy(s, camera),
        lights: lights().filter((l) => l.layers.test(camera.layers)),
        shadowLayers: lights().map((l) => l.shadow.camera.layers.mask),
        shadowUpdate: renderer.shadowMap.autoUpdate || renderer.shadowMap.needsUpdate,
      });
    },
  };
  return { renderer: renderer as unknown as WebGLRenderer & typeof renderer, frames };
}

function world() {
  const scene = new Scene();
  const box = new BoxGeometry();
  const sun = new DirectionalLight();
  sun.castShadow = true;
  const lamp = new PointLight();
  lamp.castShadow = true;
  lamp.shadow.camera.layers.set(4);
  // In view: the game draws it; never the queue's.
  const tree = new Mesh(box, new MeshStandardMaterial());
  // Behind the player.
  const fire = new Mesh(box, new MeshStandardMaterial());
  fire.position.set(0, 0, 50);
  // A pool before any fight.
  const blood = new InstancedMesh(box, new MeshStandardMaterial(), 16);
  blood.count = 0;
  // Off by day, in a hidden group.
  const flameMaterial = new MeshBasicMaterial();
  flameMaterial.visible = false;
  const flame = new Mesh(box, flameMaterial);
  const lanterns = new Mesh(box, new MeshBasicMaterial());
  lanterns.visible = false;
  lanterns.add(flame);
  scene.add(sun, lamp, tree, fire, blood, lanterns);
  const sceneTarget = new WebGLRenderTarget(390, 844, { type: HalfFloatType, samples: 4 });
  sceneTarget.depthTexture = new DepthTexture(390, 844, FloatType);
  const camera = new PerspectiveCamera(60, 390 / 844, 0.1, 400);
  camera.position.set(1, 2, 3);
  return {
    scene,
    sun,
    lamp,
    tree,
    fire,
    blood,
    flame,
    flameMaterial,
    lanterns,
    sceneTarget,
    camera,
  };
}

/** Everything the queue may touch, for a before/after comparison. */
function snapshot(
  w: ReturnType<typeof world>,
  renderer: ReturnType<typeof fakeRenderer>['renderer'],
) {
  const objects: Object3D[] = [];
  w.scene.traverse((o) => objects.push(o));
  return {
    objects: objects.map((o) => ({
      visible: o.visible,
      layers: o.layers.mask,
      culled: o.frustumCulled,
      count: (o as InstancedMesh).count ?? null,
      material: ((o as Mesh).material as MeshBasicMaterial | undefined)?.visible ?? null,
      shadowLayers: (o as DirectionalLight).shadow?.camera.layers.mask ?? null,
    })),
    camera: { layers: w.camera.layers.mask, position: w.camera.position.toArray() },
    target: renderer.getRenderTarget(),
    viewport: renderer.getViewport(new Vector4()).toArray(),
    shadows: { ...renderer.shadowMap },
    info: { autoReset: renderer.info.autoReset, render: { ...renderer.info.render } },
  };
}

describe('PipelineWarmQueue (#353)', () => {
  it('draws each kind alone, in its own frame, into a 1×1 target, with every light, and puts everything back', () => {
    const w = world();
    const { renderer, frames } = fakeRenderer(w.scene);
    const before = snapshot(w, renderer);
    const queue = new PipelineWarmQueue(renderer, w.scene, w.camera, w.sceneTarget, [
      w.fire,
      w.blood,
      w.flame,
    ]);
    const done = [queue.frame(16), queue.frame(16), queue.frame(16)];
    expect(done).toEqual([false, false, true]);

    expect(frames.map((f) => f.drawn)).toEqual([[w.fire], [w.blood], [w.flame]]);
    for (const f of frames) {
      expect(f.lights).toEqual([w.sun, w.lamp]);
      // The shadow pass sees the kind only.
      expect(f.shadowLayers).toEqual([(1 << PROBE_LAYER) >>> 0, (1 << PROBE_LAYER) >>> 0]);
      expect(f.shadowUpdate).toBe(true);
      const t = f.target as WebGLRenderTarget;
      expect([t.width, t.height, t.samples, t.texture.type]).toEqual([1, 1, 4, HalfFloatType]);
      expect(t.depthTexture?.type).toBe(FloatType);
      expect(t).not.toBe(w.sceneTarget);
    }
    expect(snapshot(w, renderer)).toEqual(before);
    expect([w.flameMaterial.visible, w.lanterns.visible, w.blood.count]).toEqual([false, false, 0]);
    expect(queue.done).toEqual({ drawn: 3, skipped: 0, frames: 3 });
  });

  it('leaves the shadow maps alone while the game holds them (a still frame)', () => {
    const w = world();
    const { renderer, frames } = fakeRenderer(w.scene);
    renderer.shadowMap.autoUpdate = false;
    new PipelineWarmQueue(renderer, w.scene, w.camera, w.sceneTarget, [w.fire]).frame(16);
    expect(frames[0]!.shadowUpdate).toBe(false);
    expect(renderer.shadowMap).toEqual({ autoUpdate: false, needsUpdate: false });
  });

  it(`skips a frame after one over ${SLOW_FRAME_MS} ms, but never more than ${MAX_SKIPPED} in a row`, () => {
    const w = world();
    const { renderer, frames } = fakeRenderer(w.scene);
    const queue = new PipelineWarmQueue(renderer, w.scene, w.camera, w.sceneTarget, [
      w.fire,
      w.blood,
    ]);
    // A slow phone: every frame 150 ms.
    const log: boolean[] = [];
    for (let i = 0; i < 10 && !queue.finished; i++) {
      const before = frames.length;
      queue.frame(150);
      log.push(frames.length > before);
    }
    expect(log).toEqual([false, false, false, true, false, false, false, true]);
    expect(queue.done).toEqual({ drawn: 2, skipped: 6, frames: 8 });
  });

  it('gets through a scene of 63 kinds within 70 frames at 60 fps, then frees its target', () => {
    const w = world();
    const { renderer } = fakeRenderer(w.scene);
    const kinds = Array.from({ length: 63 }, () => {
      const m = new Mesh(new BoxGeometry(), new MeshBasicMaterial());
      w.scene.add(m);
      return m;
    });
    const queue = new PipelineWarmQueue(renderer, w.scene, w.camera, w.sceneTarget, kinds);
    let disposed = 0;
    const target = (queue as unknown as { target: WebGLRenderTarget }).target;
    target.addEventListener('dispose', () => disposed++);
    let frames = 0;
    while (!queue.frame(16)) frames++;
    expect(frames + 1).toBeLessThanOrEqual(70);
    expect(disposed).toBe(1);
    expect((queue as unknown as { target: unknown }).target).toBeNull();
    // Done: nothing more drawn, nothing more allocated.
    expect(queue.frame(16)).toBe(true);
  });

  it('passes over a kind taken out of the scene since (a cell streamed out)', () => {
    const w = world();
    const { renderer, frames } = fakeRenderer(w.scene);
    w.scene.remove(w.fire);
    const queue = new PipelineWarmQueue(renderer, w.scene, w.camera, w.sceneTarget, [
      w.fire,
      w.blood,
    ]);
    expect(queue.frame(16)).toBe(true);
    expect(frames.map((f) => f.drawn)).toEqual([[w.blood]]);
  });

  it('frees everything when the game leaves before it is done', () => {
    const w = world();
    const { renderer, frames } = fakeRenderer(w.scene);
    const queue = new PipelineWarmQueue(renderer, w.scene, w.camera, w.sceneTarget, [
      w.fire,
      w.blood,
    ]);
    queue.frame(16);
    queue.dispose();
    expect(queue.finished).toBe(true);
    expect(queue.frame(16)).toBe(true);
    expect(frames).toHaveLength(1);
  });

  it('makes its target in the scene target’s formats, its own textures', () => {
    const w = world();
    const t = probeTarget(w.sceneTarget);
    expect([t.width, t.height, t.samples, t.texture.type, t.depthBuffer]).toEqual([
      1,
      1,
      4,
      HalfFloatType,
      true,
    ]);
    expect(t.texture).not.toBe(w.sceneTarget.texture);
    expect(t.depthTexture).not.toBe(w.sceneTarget.depthTexture);
    expect(t.depthTexture?.type).toBe(FloatType);
  });

  it('runs unless the page asks it off (test 5 compares a phone with and without)', () => {
    expect([
      warmQueueWanted(''),
      warmQueueWanted('?bench=test5'),
      warmQueueWanted('?warmqueue=off'),
    ]).toEqual([true, true, false]);
  });
});
