import {
  Bone,
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  Float32BufferAttribute,
  PointLight,
  DataTexture,
  Group,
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
  MeshDepthMaterial,
  PerspectiveCamera,
  Scene,
  type WebGLRenderer,
} from 'three';
import { describe, expect, it, vi } from 'vitest';
import {
  firstOfEach,
  isSoftwareRenderer,
  sceneTextures,
  warmOrder,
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
    scene.add(forest, empty, log);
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
          extraIn: extra.parent === scene,
        });
      },
    });

    expect(seen).toEqual([
      { forest: 1, empty: 1, culled: false },
      { forest: 20_000, culled: true, extraIn: true },
    ]); // no textures in this scene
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

describe('warmShaders and what is never drawn (#315)', () => {
  it('leaves out a mesh on no layer, keeps a hidden one, and puts every material back', async () => {
    const scene = new Scene();
    const texture = new DataTexture(new Uint8Array(4), 1, 1);
    const old = new MeshStandardMaterial({ map: texture });
    const shown = new MeshBasicMaterial();
    const never = new Mesh(new BoxGeometry(), old);
    never.layers.disableAll();
    const later = new Mesh(new BoxGeometry(), shown);
    later.visible = false;
    scene.add(never, later);
    const compiled: unknown[] = [];
    const run = (fail: boolean) =>
      warmShaders(
        fakeRenderer(() => {
          compiled.push(never.material, later.material);
          if (fail) throw new Error('context lost');
        }),
        scene,
        new PerspectiveCamera(),
      );
    expect((await run(false)).textures).toBe(0);
    expect(compiled).toEqual([[], shown]);
    expect(never.material).toBe(old);
    await expect(run(true)).rejects.toThrow('context lost');
    expect(never.material).toBe(old);
  });
});

describe('the kinds the warm-up frame leaves undrawn (#353)', () => {
  it('finds one object of each kind, whatever its state, and returns those the frame did not draw, in warm order', async () => {
    const scene = new Scene();
    const box = new BoxGeometry();
    const ball = new SphereGeometry();
    const stone = new MeshStandardMaterial();
    const bark = new MeshStandardMaterial();
    // Behind the player at the start: not in the warm-up's view.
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
    const cell = new Mesh(box, new MeshBasicMaterial());
    cell.visible = false;
    cell.frustumCulled = false;
    const nearCell = new Mesh(box, new MeshBasicMaterial());
    cells.add(cell, nearCell);
    // A whole hidden group.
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

    // The frame draws what is in view: here the stone campfire, the sparks and the near cell.
    const inView = [campfire[0]!, campfire[1]!, sparks, nearCell];
    const hooks = kinds.map((o) => o.onBeforeRender);
    const result = await warmShaders(
      fakeRenderer(() => undefined),
      scene,
      new PerspectiveCamera(),
      {
        renderFrame: () => {
          for (const o of inView)
            o.onBeforeRender(
              null as never,
              scene,
              null as never,
              o.geometry as never,
              null as never,
              null as never,
            );
        },
      },
    );
    // Drawable now first (a turn shows them), then empty pools, then hidden or switched off.
    expect(result.undrawn).toEqual([campfire[2], tinted, painted, body, drops, flame, cell, beam]);
    // Nothing left of the watching.
    expect(kinds.map((o) => o.onBeforeRender)).toEqual(hooks);
    expect(kinds.every((o) => !Object.prototype.hasOwnProperty.call(o, 'onBeforeRender'))).toBe(
      true,
    );
    expect(warmOrder([beam, drops, tinted])).toEqual([tinted, drops, beam]);
  });

  it('returns nothing undrawn without a frame', async () => {
    const scene = new Scene();
    scene.add(new Mesh(new BoxGeometry(), new MeshBasicMaterial()));
    const result = await warmShaders(
      fakeRenderer(() => undefined),
      scene,
      new PerspectiveCamera(),
    );
    expect(result.undrawn).toEqual([]);
  });
});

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

describe('warmShaders and shapes (#412)', () => {
  it('draws every mesh once, in steps, without an instance, and leaves all as it was', async () => {
    const scene = new Scene();
    const material = new MeshBasicMaterial();
    const big = () =>
      new BufferGeometry().setAttribute('position', new Float32BufferAttribute(180_000, 3));
    const shown = new Mesh(big(), material);
    const hidden = new InstancedMesh(big(), material, 5);
    hidden.count = 3;
    hidden.visible = false;
    const same = new Mesh(shown.geometry, material);
    const never = new Mesh(big(), material);
    never.layers.disableAll();
    const light = new PointLight();
    scene.add(shown, hidden, same, never, light);
    const camera = new PerspectiveCamera();
    const target = new WebGLRenderTarget(64, 32);
    const steps: unknown[] = [];
    const renderer = Object.assign(
      fakeRenderer(() => {}),
      {
        autoClear: true,
        shadowMap: { autoUpdate: true, needsUpdate: true },
        // Not drawn until it has been asked three times.
        getContext: () => ({
          TIMEOUT_EXPIRED: 1,
          fenceSync: () => (steps.push('fence'), {}),
          flush: () => {},
          clientWaitSync: () => (steps.push('waits'), steps.length < 7 ? 1 : 2),
          deleteSync: () => steps.push('drawn'),
        }),
        render: () =>
          steps.push({
            meshes: [shown, hidden, same, never].map(
              (m) => m.visible && !m.frustumCulled && m.layers.test(camera.layers),
            ),
            light: light.layers.test(camera.layers),
            none: hidden.count,
            pixel: target.viewport.toArray(),
            shadows: renderer.shadowMap.autoUpdate,
          }),
      },
    );
    const state = () => [
      [shown, hidden, same, never, light].map((o) => [o.visible, o.frustumCulled, o.layers.mask]),
      hidden.count,
      camera.layers.mask,
      target.viewport.toArray(),
      { ...renderer.shadowMap },
      renderer.autoClear,
    ];
    const before = state();
    const result = await warmShaders(renderer, scene, camera, {
      target,
      shapes: true,
      // After the shapes: it would send all it draws in one go. Then until the card has drawn it.
      renderFrame: () => steps.push('frame'),
    });
    const step = { light: true, pixel: [0, 0, 1, 1], shadows: false, none: 0 };
    expect(steps).toEqual([
      { ...step, meshes: [true, false, false, false], none: 3 },
      { ...step, meshes: [false, true, false, false] },
      'frame',
      ...['fence', 'waits', 'waits', 'waits', 'drawn'],
    ]);
    expect(state()).toEqual(before);
    expect(result.shapes).toBe(2 * 720_000 + 5 * 64);
    expect((await warmShaders(renderer, scene, camera, { target })).shapes).toBe(0);
  });

  it('draws one of each kind that throws a shadow, and empty lists, for its picture alone', async () => {
    const scene = new Scene();
    const [a, b] = [new MeshBasicMaterial(), new MeshBasicMaterial()];
    const box = new BoxGeometry();
    const caster = (material: MeshBasicMaterial) =>
      Object.assign(new Mesh(box, material), { castShadow: true });
    const [first, second, other] = [caster(a), caster(a), caster(b)];
    const flat = new Mesh(box, a);
    const empty = Object.assign(new InstancedMesh(box, a, 4), { castShadow: true, count: 0 });
    const full = Object.assign(new InstancedMesh(box, b, 4), { castShadow: true, count: 2 });
    const away = Object.assign(caster(a), { visible: false });
    empty.visible = full.visible = false;
    const all = [first, second, other, flat, empty, full, away];
    scene.add(...all);
    const state = () => all.map((o) => [o.visible, o.frustumCulled]);
    // What it has to say before its shadow is still said.
    const said = vi.fn();
    other.onBeforeShadow = said;
    const before = state();
    let during: unknown[] = [];
    let asked = 0;
    type Shadow = Parameters<Mesh['onBeforeShadow']>;
    await warmShaders(
      fakeRenderer(() => {}),
      scene,
      new PerspectiveCamera(),
      {
        renderFrame: () => {
          during = state();
          const depth = new MeshDepthMaterial();
          for (const o of [first, second, other])
            o.onBeforeShadow(...([0, 0, 0, 0, 0, depth, null] as unknown as Shadow));
          asked = depth.version;
        },
      },
    );
    expect(during).toEqual([
      [true, false],
      [true, true],
      [true, false],
      [true, true],
      [true, false],
      [false, true],
      [false, true],
    ]);
    // The shared depth material is asked for its program anew, once for each kind.
    expect(asked).toBe(2);
    expect(said).toHaveBeenCalledOnce();
    expect(other.onBeforeShadow).toBe(said);
    expect(Object.hasOwn(first, 'onBeforeShadow')).toBe(false);
    expect(state()).toEqual(before);
  });
});
