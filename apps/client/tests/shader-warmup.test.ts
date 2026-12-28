import {
  Bone,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  Group,
  type Object3D,
  Points,
  PointsMaterial,
  Skeleton,
  SkinnedMesh,
  SphereGeometry,
  MeshStandardMaterial,
  ShaderMaterial,
  WebGLRenderTarget,
  InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Scene,
  type WebGLRenderer,
} from 'three';
import { describe, expect, it } from 'vitest';
import {
  firstOfEach,
  isSoftwareRenderer,
  sceneTextures,
  warmShaders,
} from '../src/engine/shader-warmup';

/** A renderer stand-in: the warm-up only needs `compileAsync` and the program list. */
function fakeRenderer(onCompile: (texture?: unknown) => void): WebGLRenderer {
  const programs: unknown[] = [];
  let target: unknown = null;
  return {
    info: { programs },
    getRenderTarget: () => target,
    setRenderTarget: (t: unknown) => {
      target = t;
    },
    get boundTarget() {
      return target;
    },
    compileAsync: () => {
      onCompile();
      programs.push({}, {});
      return Promise.resolve();
    },
    initTexture: (t: unknown) => onCompile(t),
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
    // The same kind as the log: drawn culled in the frame, as before (#353).
    const twin = new Mesh(geometry, material);
    scene.add(forest, empty, log, twin);
    const extra = new Mesh(geometry, material);

    const seen: unknown[] = [];
    const renderer = fakeRenderer((texture) =>
      seen.push(
        texture
          ? { upload: texture }
          : { forest: forest.count, empty: empty.count, culled: log.frustumCulled },
      ),
    );
    const result = await warmShaders(renderer, scene, new PerspectiveCamera(), {
      extras: [extra],
      renderFrame: () => {
        seen.push({
          forest: forest.count,
          culled: log.frustumCulled,
          twinCulled: twin.frustumCulled,
          extraIn: extra.parent === scene,
        });
      },
    });

    expect(seen).toEqual([
      { forest: 1, empty: 1, culled: false },
      // One of each kind unculled in the frame (#353): the log, not its twin.
      { forest: 20_000, culled: false, twinCulled: true, extraIn: true },
    ]); // no textures in this scene
    expect([forest.count, empty.count]).toEqual([20_000, 0]);
    expect([
      forest.frustumCulled,
      empty.frustumCulled,
      log.frustumCulled,
      twin.frustumCulled,
    ]).toEqual([true, true, true, true]);
    expect(extra.parent).toBeNull();
    expect(result.compiled).toBe(2);
  });
});

describe('one of each kind in the warm-up frame (#353)', () => {
  it('draws each material on each vertex layout once, whatever its state, and puts it all back', async () => {
    const scene = new Scene();
    const box = new BoxGeometry();
    const ball = new SphereGeometry();
    const stone = new MeshStandardMaterial();
    const bark = new MeshStandardMaterial();
    // Behind the player at the start: in no frame of the warm-up's view, but drawn once in it.
    const campfire = [new Mesh(box, stone), new Mesh(box, stone), new Mesh(box, bark)];
    const coloured = new BufferGeometry();
    coloured.setAttribute('position', new BufferAttribute(new Float32Array(9), 3));
    coloured.setAttribute('color', new BufferAttribute(new Float32Array(9), 3));
    const tinted = new Mesh(coloured, stone);
    const round = new Mesh(ball, stone); // box and sphere: both indexed, the same layout
    // A pool of blood drops before any fight: empty.
    const drops = new InstancedMesh(box, stone, 8);
    drops.count = 0;
    // The same, with a colour per instance: another vertex layout.
    const painted = new InstancedMesh(box, stone, 8);
    painted.setColorAt(0, new Color(1, 0, 0));
    const repainted = new InstancedMesh(box, stone, 8);
    repainted.setColorAt(0, new Color(0, 1, 0));
    const bone = new Bone();
    const body = new SkinnedMesh(box, stone);
    body.add(bone);
    body.bind(new Skeleton([bone]));
    const sparks = new Points(coloured, new PointsMaterial());
    // A lantern's flame, off by day.
    const flameLight = new MeshBasicMaterial();
    flameLight.visible = false;
    const flame = new Mesh(box, flameLight);
    // A cell of scatter out of reach, which culls itself: hidden, never frustum-culled.
    const cells = new Group();
    const cellLeaf = new MeshBasicMaterial();
    const cell = new Mesh(box, cellLeaf);
    cell.visible = false;
    cell.frustumCulled = false;
    const nearCell = new Mesh(box, new MeshBasicMaterial());
    cells.add(cell, nearCell);
    // A whole hidden group: shown with its one of a kind.
    const beams = new Group();
    beams.visible = false;
    const beam = new Mesh(box, new MeshBasicMaterial());
    beams.add(beam);
    const nowhere = new Mesh(box, new MeshBasicMaterial());
    nowhere.layers.disableAll();
    scene.add(...campfire, tinted, round, drops, painted, repainted, body, sparks, flame);
    scene.add(cells, beams, nowhere);

    const kinds = firstOfEach(scene);
    expect(kinds).toEqual([
      campfire[0],
      campfire[2],
      tinted,
      drops,
      painted,
      body,
      sparks,
      flame,
      cell,
      nearCell,
      beam,
    ]);

    let during: unknown = null;
    const all = [...kinds, round, repainted, nowhere];
    const state = () =>
      all.map((o) => [
        o.frustumCulled,
        o.visible,
        o.parent!.visible,
        (o as InstancedMesh).count ?? null,
        ((o as Mesh).material as MeshBasicMaterial).visible,
      ]);
    const before = state();
    await warmShaders(
      fakeRenderer(() => undefined),
      scene,
      new PerspectiveCamera(),
      {
        renderFrame: () => {
          during = {
            drawn: kinds.every(
              (o) => !o.frustumCulled && o.visible && o.parent!.visible && materialsOn(o),
            ),
            drops: drops.count,
            // Not one of a kind: as it was.
            others: [round.frustumCulled, repainted.frustumCulled, nowhere.visible],
          };
        },
      },
    );
    expect(during).toEqual({ drawn: true, drops: 1, others: [true, true, true] });
    expect(state()).toEqual(before);
    expect([cell.visible, beams.visible, flameLight.visible, drops.count]).toEqual([
      false,
      false,
      false,
      0,
    ]);
  });
});

const materialsOn = (o: Object3D) => ((o as Mesh).material as MeshBasicMaterial).visible;

describe('warmShaders texture uploads (#161)', () => {
  it('uploads each texture in its own step, between the compile and the frame', async () => {
    const scene = new Scene();
    const a = new DataTexture(new Uint8Array(4), 1, 1);
    const b = new DataTexture(new Uint8Array(4), 1, 1);
    const target = new WebGLRenderTarget(4, 4);
    const lit = new MeshStandardMaterial({ map: a, normalMap: b });
    const custom = new ShaderMaterial({
      uniforms: { tex: { value: a }, rt: { value: target.texture } },
    });
    scene.add(new Mesh(new BoxGeometry(), lit), new Mesh(new BoxGeometry(), [lit, custom]));
    expect(sceneTextures(scene)).toEqual([a, b]);

    const steps: string[] = [];
    const renderer = fakeRenderer((texture) =>
      steps.push(texture === a ? 'upload a' : texture === b ? 'upload b' : 'compile'),
    );
    const result = await warmShaders(renderer, scene, new PerspectiveCamera(), {
      renderFrame: () => steps.push('frame'),
      pause: async () => {
        steps.push('pause');
      },
    });
    expect(steps).toEqual(['compile', 'pause', 'upload a', 'pause', 'upload b', 'pause', 'frame']);
    expect(result.textures).toBe(2);
  });
});

describe('isSoftwareRenderer', () => {
  const withRenderer = (name: string, debugInfo = true) =>
    ({
      getContext: () => ({
        RENDERER: 0x1f01,
        getExtension: () => (debugInfo ? { UNMASKED_RENDERER_WEBGL: 0x9246 } : null),
        getParameter: (p: number) => (p === (debugInfo ? 0x9246 : 0x1f01) ? name : 'other'),
      }),
    }) as unknown as WebGLRenderer;

  it('recognises software rasterizers, so the warm-up is skipped there', () => {
    expect(
      isSoftwareRenderer(
        withRenderer('ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader)'),
      ),
    ).toBe(true);
    expect(isSoftwareRenderer(withRenderer('llvmpipe (LLVM 15.0.7, 256 bits)', false))).toBe(true);
  });

  it('keeps the warm-up on real GPUs', () => {
    expect(isSoftwareRenderer(withRenderer('ANGLE (Apple, ANGLE Metal Renderer: Apple M1)'))).toBe(
      false,
    );
    expect(isSoftwareRenderer(withRenderer('Intel(R) Iris(R) Xe Graphics', false))).toBe(false);
  });
});
