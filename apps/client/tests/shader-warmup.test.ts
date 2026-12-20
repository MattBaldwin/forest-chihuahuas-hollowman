import {
  BoxGeometry,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  type WebGLRenderer,
} from 'three';
import { describe, expect, it } from 'vitest';
import { warmShaders } from '../src/engine/shader-warmup';

/** A renderer stand-in: the warm-up only needs `compileAsync` and the program list. */
function fakeRenderer(onCompile: () => void): WebGLRenderer {
  const programs: unknown[] = [];
  return {
    info: { programs },
    compileAsync: () => {
      onCompile();
      programs.push({}, {});
      return Promise.resolve();
    },
  } as unknown as WebGLRenderer;
}

describe('warmShaders (#157)', () => {
  it('compiles unculled with one instance per mesh, then renders the frame as the game would', async () => {
    const scene = new Scene();
    const geometry = new BoxGeometry();
    const material = new MeshBasicMaterial();
    const forest = new InstancedMesh(geometry, material, 20_000);
    const empty = new InstancedMesh(geometry, material, 64);
    empty.count = 0;
    const log = new Mesh(geometry, material);
    scene.add(forest, empty, log);
    const extra = new Mesh(geometry, material);

    const seen: unknown[] = [];
    const renderer = fakeRenderer(() =>
      seen.push({ forest: forest.count, empty: empty.count, culled: log.frustumCulled }),
    );
    const result = await warmShaders(renderer, scene, new PerspectiveCamera(), {
      extras: [extra],
      renderFrame: () => {
        seen.push({
          forest: forest.count,
          culled: log.frustumCulled,
          extraIn: extra.parent === scene,
        });
      },
    });

    expect(seen).toEqual([
      { forest: 1, empty: 1, culled: false },
      { forest: 20_000, culled: true, extraIn: true },
    ]);
    expect([forest.count, empty.count]).toEqual([20_000, 0]);
    expect([forest.frustumCulled, empty.frustumCulled, log.frustumCulled]).toEqual([
      true,
      true,
      true,
    ]);
    expect(extra.parent).toBeNull();
    expect(result.compiled).toBe(2);
  });
});
