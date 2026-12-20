import {
  Box3,
  Group,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Mesh,
  BoxGeometry,
  Scene,
  Vector3,
  ShaderMaterial,
  ShaderChunk,
} from 'three';
import { describe, expect, it, vi } from 'vitest';
import { HeightFog } from '../src/engine/look/height-fog';
import { DEFAULT_LOOK } from '../src/engine/look/look-settings';
import { orbitPoint, SHOTS, shotFromSearch } from '../src/lookdev/shots';
import {
  createChihuahua,
  createDeadfall,
  createGround,
  createStream,
  createTent,
  groundHeight,
  inStream,
  STREAM_LEVEL,
} from '../src/lookdev/stand-ins';
import { createForest } from '../src/lookdev/stand-in-forest';
import { createHollowman } from '../src/lookdev/hollowman';

// Generating the procedural Hollowman body (#137) takes a few seconds on a loaded CI runner.
vi.setConfig({ testTimeout: 30_000 });

function heightOf(o: Group): number {
  o.updateMatrixWorld(true);
  let min = Infinity;
  let max = -Infinity;
  o.traverse((c) => {
    const m = c as Mesh;
    if (!m.isMesh) return;
    m.geometry.computeBoundingBox();
    const b = m.geometry.boundingBox!.clone().applyMatrix4(m.matrixWorld);
    min = Math.min(min, b.min.y);
    max = Math.max(max, b.max.y);
  });
  return max - min;
}

describe('look-dev stand-ins', () => {
  it('builds every scene element', () => {
    expect(createGround(20).geometry.attributes.color).toBeDefined();
    expect(createStream().position.y).toBe(STREAM_LEVEL);
    expect(createTent().children.length).toBeGreaterThan(4);
    const forest = createForest(groundHeight, inStream);
    expect(forest.near.reduce((n, m) => n + m.count, 0)).toBeGreaterThan(50);
    expect(forest.far.reduce((n, m) => n + m.count, 0)).toBeGreaterThan(50);
    // The same mixed late-autumn forest as the game: conifers, bare hardwoods and snags.
    expect(forest.kinds.CONIFER).toBeGreaterThan(20);
    expect(forest.kinds.HARDWOOD).toBeGreaterThan(20);
    expect(forest.kinds.SNAG).toBeGreaterThan(5);
    expect(createDeadfall().children.length).toBeGreaterThan(20);
  });

  it('matches the design silhouettes: a towering Hollowman and a small chihuahua with glowing eyes', () => {
    const h = createHollowman();
    // #137: about 2.7–3 m even in his stoop, noticeably taller than any player.
    expect(heightOf(h.root)).toBeGreaterThan(2.6);
    expect(heightOf(h.root)).toBeLessThanOrEqual(3);
    expect(h.eyes.color.g).toBeGreaterThan(1); // HDR: the eyes bloom
    // The eyes are his only light: nothing else on him is bright enough to bloom.
    const bright = new Set<unknown>();
    h.root.traverse((o) => {
      const mesh = o as {
        material?: { color?: { r: number; g: number; b: number }; vertexColors?: boolean };
        geometry?: { getAttribute(n: string): { array: ArrayLike<number> } | undefined };
      };
      const m = mesh.material;
      if (!m?.color) return;
      let k = Math.max(m.color.r, m.color.g, m.color.b);
      // A vertex-coloured material is as bright as its brightest vertex.
      const colors = m.vertexColors ? mesh.geometry?.getAttribute('color')?.array : undefined;
      if (colors) k *= Math.max(...Array.from(colors));
      if (k > 0.85) bright.add(m);
    });
    expect(new Set(bright)).toEqual(new Set([h.eyes]));
    const c = createChihuahua();
    // Real-life size (bible): 20–25 cm at the shoulder, ears included well under half a metre.
    c.root.updateMatrixWorld(true);
    const back = new Box3().setFromObject(c.root.getObjectByName('body')!);
    expect(back.max.y).toBeGreaterThanOrEqual(0.2);
    expect(back.max.y).toBeLessThanOrEqual(0.25);
    expect(heightOf(c.root)).toBeLessThan(0.45);
    expect(c.eyes.color.r).toBeGreaterThan(1);
  });

  it('carves a stream channel below the water line and keeps the camp flat', () => {
    expect(groundHeight(11, 0)).toBeLessThan(STREAM_LEVEL);
    expect(Math.abs(groundHeight(0.5, 0.5))).toBeLessThan(0.01);
  });
});

describe('shots', () => {
  it('parses known shot names only', () => {
    expect(shotFromSearch('?shot=wide')).toBe('wide');
    expect(shotFromSearch('?shot=nope')).toBeNull();
    expect(shotFromSearch('')).toBeNull();
    expect(Object.keys(SHOTS)).toEqual([
      'wide',
      'fire',
      'hollowman',
      'flashlight',
      'hollowmanClose',
      'forest',
      'heldClose',
      'heldMid',
      'beamSide',
      'fireClose',
      'heldWalk',
      'campFire',
      'campMoon',
    ]);
  });

  it('places orbit cameras in the player frame (right, up, forward)', () => {
    const at = { x: 1, y: 0.5, z: 2, yaw: 0 }; // facing -Z, right is +X
    expect(orbitPoint(at, [2, 1, 3])).toEqual([3, 1.5, -1]);
  });
});

describe('HeightFog', () => {
  it('drives fog from the look settings and patches fog chunks once per material', () => {
    const scene = new Scene();
    const fog = new HeightFog(scene);
    expect(scene.fog).toBe(fog.fog);
    fog.update(DEFAULT_LOOK, new Vector3(1, 0, 2), 9, 0.5);
    expect(fog.fog.density).toBe(DEFAULT_LOOK.fog.density);
    expect(fog.uniforms.hfFireTint.value).toBeCloseTo(DEFAULT_LOOK.fog.fireTint * 0.5);
    expect(fog.uniforms.hfFirePos.value.z).toBe(2);
    expect(fog.uniforms.hfFireColor.value.r).toBeGreaterThan(fog.uniforms.hfFireColor.value.b);

    const mat = new MeshStandardMaterial();
    const noFog = new ShaderMaterial();
    const root = new Group();
    root.add(
      new Mesh(new BoxGeometry(), [mat, new MeshBasicMaterial()]),
      new Mesh(new BoxGeometry(), noFog),
    );
    fog.applyTo(root);
    fog.applyTo(root);
    const shader = {
      uniforms: {} as Record<string, unknown>,
      vertexShader: '#include <fog_pars_vertex>\nvoid main(){\n#include <fog_vertex>\n}',
      fragmentShader: '#include <fog_pars_fragment>\nvoid main(){\n#include <fog_fragment>\n}',
    };
    mat.onBeforeCompile(shader as never, undefined as never);
    expect(shader.uniforms.hfFalloff).toBe(fog.uniforms.hfFalloff);
    expect(shader.vertexShader).toContain('vHfWorld = ( modelMatrix * hfWorld ).xyz');
    expect(shader.fragmentShader).toContain('hfFireWeight');
    expect(shader.fragmentShader).toContain('fogFactor');
    expect(mat.customProgramCacheKey()).toContain('hfog');
    expect(noFog.customProgramCacheKey()).not.toContain('hfog');
    // The chunks we patch still exist in this three.js version.
    for (const chunk of ['fog_vertex', 'fog_pars_vertex', 'fog_fragment', 'fog_pars_fragment']) {
      expect(ShaderChunk[chunk as keyof typeof ShaderChunk]).toBeTruthy();
    }
  });
});

describe('mergeStatic', () => {
  it('merges static meshes per material, keeps animated parts, and preserves world positions', async () => {
    const { mergeStatic } = await import('../src/engine/look/merge-static');
    const a = new MeshStandardMaterial();
    const b = new MeshStandardMaterial();
    const root = new Group();
    root.position.set(10, 0, 0);
    const m1 = new Mesh(new BoxGeometry(), a);
    m1.position.set(1, 0, 0);
    m1.castShadow = true;
    const m2 = new Mesh(new BoxGeometry(), a);
    m2.position.set(-1, 0, 0);
    const m3 = new Mesh(new BoxGeometry(), b);
    const anim = new Mesh(new BoxGeometry(), b);
    anim.position.set(0, 2, 0);
    const child = new Mesh(new BoxGeometry(), a);
    anim.add(child);
    root.add(m1, m2, m3, anim);
    const merged = mergeStatic(root, new Set([anim]));
    const meshes = merged.children as Mesh[];
    expect(meshes).toHaveLength(3); // a, b, and the kept animated mesh
    expect(meshes[0]!.castShadow).toBe(true);
    expect(merged.position.x).toBe(10);
    meshes[0]!.geometry.computeBoundingBox();
    expect(meshes[0]!.geometry.boundingBox!.min.x).toBeCloseTo(-1.5);
    expect(meshes[0]!.geometry.boundingBox!.max.x).toBeCloseTo(1.5);
    expect(meshes[2]).toBe(anim);
    expect(anim.position.y).toBeCloseTo(2);
    expect(anim.children).toContain(child);
  });
});
