import type {
  Camera,
  InstancedMesh,
  Material,
  Mesh,
  Object3D,
  Scene,
  Texture,
  WebGLRenderer,
  WebGLRenderTarget,
} from 'three';

export interface ShaderWarmUpOptions {
  /**
   * Objects that are not in the scene yet but whose materials can appear later (for example a
   * character of each body frame, for players who join afterwards). They are added for the
   * warm-up and removed again; their programs stay cached.
   */
  extras?: readonly Object3D[];
  /**
   * Draw one frame the way the game does (shadow maps, the scene and every post pass). Programs
   * that `compileAsync` does not create (shadow depth variants, post-processing passes) are
   * compiled by this frame instead of the first one the player sees.
   */
  renderFrame?: () => void;
  /**
   * The render target the scene is drawn into during play (the post stack's input). A program's
   * variant depends on its target (a linear target, not the sRGB canvas), so `compileAsync`
   * runs with it bound; without it, every material would compile again on first sight.
   */
  target?: WebGLRenderTarget | null;
  /**
   * Lets the browser run between the warm-up's steps (#161): after the compile, after each
   * texture upload, before the frame. Without it the steps run back to back.
   */
  pause?: () => Promise<void>;
  /**
   * Also send every mesh's shape to the graphics card (#412), a megabyte or so a step, and before
   * `renderFrame`: otherwise each goes up in the middle of play, when it first comes into view.
   */
  shapes?: boolean;
}

/** What one step of `shapes` sends at most, unless a single mesh is larger (bytes). */
const STEP_BYTES = 1_000_000;
/** The layer they are drawn on by themselves: nothing in the game uses it. */
const SHAPES_LAYER = 31;

function bytesOf(mesh: Mesh, seen: Set<object>): number {
  const { geometry } = mesh;
  const { instanceMatrix, instanceColor } = mesh as Partial<InstancedMesh>;
  const parts = [...Object.values(geometry.attributes), geometry.index];
  let sum = 0;
  for (const a of [...parts, instanceMatrix, instanceColor]) {
    const array = (a as { array?: ArrayLike<number> & { byteLength: number } } | null)?.array;
    if (!array || seen.has(array)) continue;
    seen.add(array);
    sum += array.byteLength;
  }
  return sum;
}

/**
 * Draws every mesh once into a single pixel, instanced ones with no instance at all: three sends a
 * mesh's shape when it is first drawn, and only then. The lights come along, so the programs are
 * the ones already compiled. Shadow maps are left alone. Resolves to the bytes that were sent.
 */
async function sendShapes(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: Camera,
  target: WebGLRenderTarget | null,
  pause: () => Promise<void>,
): Promise<number> {
  const seen = new Set<object>();
  const steps: Mesh[][] = [];
  let [all, step] = [0, Infinity];
  const list = (o: Object3D): void => {
    const mesh = o as Mesh;
    const skinned = (o as { isSkinnedMesh?: true }).isSkinnedMesh;
    const bytes = mesh.isMesh && o.layers.mask !== 0 && !skinned ? bytesOf(mesh, seen) : 0;
    if (bytes) {
      if (step + bytes > STEP_BYTES) {
        steps.push([]);
        step = 0;
      }
      steps.at(-1)!.push(mesh);
      step += bytes;
      all += bytes;
    }
    // A hidden mesh counts too: that is how an empty list waits for its first plant.
    if (o.visible) o.children.forEach(list);
  };
  list(scene);
  for (const meshes of steps) {
    const lights: Object3D[] = [];
    scene.traverse((o) => void ((o as { isLight?: true }).isLight && lights.push(o)));
    const undo = [...meshes, ...lights].map((o) => {
      const { visible, frustumCulled } = o;
      const { mask } = o.layers;
      const instanced = (o as InstancedMesh).isInstancedMesh ? (o as InstancedMesh) : null;
      const count = instanced?.count;
      if (!(o as { isLight?: true }).isLight) {
        o.visible = true;
        o.frustumCulled = false;
        if (instanced) instanced.count = 0;
      }
      o.layers.enable(SHAPES_LAYER);
      return () => {
        o.visible = visible;
        o.frustumCulled = frustumCulled;
        o.layers.mask = mask;
        if (instanced) instanced.count = count!;
      };
    });
    const { mask } = camera.layers;
    const { shadowMap, autoClear } = renderer;
    const { autoUpdate, needsUpdate } = shadowMap;
    const { background } = scene;
    const previous = renderer.getRenderTarget();
    try {
      camera.layers.set(SHAPES_LAYER);
      shadowMap.autoUpdate = shadowMap.needsUpdate = false;
      scene.background = null;
      renderer.autoClear = false;
      target?.viewport.set(0, 0, 1, 1);
      renderer.setRenderTarget(target);
      renderer.render(scene, camera);
    } finally {
      target?.viewport.set(0, 0, target.width, target.height);
      renderer.setRenderTarget(previous);
      renderer.autoClear = autoClear;
      scene.background = background;
      Object.assign(shadowMap, { autoUpdate, needsUpdate });
      camera.layers.mask = mask;
      for (const f of undo) f();
    }
    await pause();
  }
  return all;
}

/**
 * Every texture the scene's materials use (maps, normal maps, uniforms), excluding render-target
 * textures, which have nothing to upload.
 */
export function sceneTextures(scene: Object3D): Texture[] {
  const textures = new Set<Texture>();
  const materials = new Set<Material>();
  const add = (value: unknown) => {
    const t = value as Texture | null;
    if (t && t.isTexture && !(t as { isRenderTargetTexture?: boolean }).isRenderTargetTexture) {
      textures.add(t);
    }
  };
  scene.traverse((o) => {
    const material = (o as Mesh).material as Material | Material[] | undefined;
    if (!material) return;
    for (const m of Array.isArray(material) ? material : [material]) materials.add(m);
  });
  for (const m of materials) {
    for (const value of Object.values(m)) add(value);
    const uniforms = (m as { uniforms?: Record<string, { value: unknown }> }).uniforms;
    if (uniforms) for (const u of Object.values(uniforms)) add(u?.value);
  }
  return [...textures];
}

/**
 * True when WebGL runs on a software rasterizer (SwiftShader, llvmpipe), as in headless CI or on
 * a machine whose GPU the browser blocklists. There the warm-up is skipped: compiling every
 * program up front takes seconds per program set and delays play, while the compile stalls it
 * would hide are lost among frames that are slow anyway.
 */
export function isSoftwareRenderer(renderer: WebGLRenderer): boolean {
  const gl = renderer.getContext();
  const info = gl.getExtension('WEBGL_debug_renderer_info');
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
  return /swiftshader|llvmpipe|softpipe|software/i.test(name);
}

/** The longest the warm-up waits for the graphics card to draw its picture (ms). */
const DRAWN_MS = 10_000;
/** How often it asks (ms): about once a picture. */
const POLL_MS = 16;

export interface ShaderWarmUpResult {
  /** Shader programs the renderer holds after the warm-up. */
  programs: number;
  /** How many the warm-up compiled. */
  compiled: number;
  /** Textures uploaded before the frame. */
  textures: number;
  /** Bytes of the shapes sent before it (`shapes`). */
  shapes: number;
  ms: number;
  /**
   * One object of each kind the frame did not draw (out of view, hidden, empty, switched off), in
   * the order to warm them after the loading screen (`warmOrder`): empty without a frame.
   */
  undrawn: Object3D[];
}

/**
 * Compile every shader program the game scene can need before the player sees it, so no frame
 * stalls on a compile later (WebGL compiles a program the first time a material/light/object
 * combination is drawn, which costs tens of milliseconds on the main thread).
 *
 * `compileAsync` covers every material in the scene graph, visible or not, including instanced
 * layers that are empty until the camera moves (far trees, impostor cards, ground cover), and
 * lets drivers with `KHR_parallel_shader_compile` compile off the main thread. Frustum culling is
 * off and every instanced mesh holds at most one instance while it runs (a program does not
 * depend on the instance count; empty layers hold one so they are included).
 *
 * Next, every texture the scene uses is uploaded with `initTexture`, one per step with a pause
 * between them (#161): an upload with its mipmaps can take tens of milliseconds, and done all at
 * once inside the first frame they made one long main-thread task.
 *
 * Then one frame is drawn the way the game draws it, culled, which compiles what `compileAsync`
 * does not: the shadow depth variants (one per kind of caster: plain, instanced, skinned) and
 * the post-processing passes. It is not drawn unculled: on a software renderer (SwiftShader in
 * CI) a frame of the whole forest queues pipeline builds for every object and pass, and the
 * browser stays busy long after. A program compiled and never drawn still has its pipeline
 * built at its first draw (Metal builds one per program, target and vertex layout, #353), so the
 * kinds (`firstOfEach`) the frame does not draw (the campfire behind the player, the lantern
 * flames by day, the first blood) are returned as `undrawn`, for `PipelineWarmQueue` to draw one
 * a frame once the game is on screen, instead of making the opening longer. Light-count variants are the light budget's job: lights that
 * switch on and off (flashlights) keep a fixed pool, so the light setup the warm-up sees is the
 * one every later frame uses.
 *
 * A mesh on no layer can never be drawn, so its materials are left out (their textures too).
 *
 * Run it behind the loading screen, after the scene is built and its lights are in place.
 */
export async function warmShaders(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: Camera,
  options: ShaderWarmUpOptions = {},
): Promise<ShaderWarmUpResult> {
  const start = performance.now();
  const pause = options.pause ?? (() => Promise.resolve());
  const before = programCount(renderer);
  const extras = options.extras ?? [];
  for (const o of extras) scene.add(o);
  const unculled: Object3D[] = [];
  const instanced: { mesh: InstancedMesh; count: number }[] = [];
  const undrawn: { mesh: Mesh; material: Material | Material[] }[] = [];
  scene.traverse((o) => {
    if (o.layers.mask === 0 && (o as Mesh).isMesh) {
      const mesh = o as Mesh;
      undrawn.push({ mesh, material: mesh.material });
      mesh.material = [];
    }
    if (o.frustumCulled) {
      o.frustumCulled = false;
      unculled.push(o);
    }
    const mesh = o as InstancedMesh;
    if (mesh.isInstancedMesh && mesh.instanceMatrix.count > 0) {
      instanced.push({ mesh, count: mesh.count });
      mesh.count = 1;
    }
  });
  const textures = sceneTextures(scene);
  let shapes = 0;
  try {
    const previous = renderer.getRenderTarget();
    if (options.target !== undefined) renderer.setRenderTarget(options.target);
    try {
      await renderer.compileAsync(scene, camera);
    } finally {
      renderer.setRenderTarget(previous);
    }
  } finally {
    for (const o of unculled) o.frustumCulled = true;
    for (const { mesh, count } of instanced) mesh.count = count;
    for (const { mesh, material } of undrawn) mesh.material = material;
  }
  const seen = new Set<Object3D>();
  let leftOut: Object3D[] = [];
  try {
    await pause();
    for (const texture of textures) {
      renderer.initTexture(texture);
      await pause();
    }
    // Before the frame: that would send all it draws in one go, tens of megabytes of plants.
    if (options.shapes)
      shapes = await sendShapes(renderer, scene, camera, options.target ?? null, pause);
    // Which kinds the frame draws: the others are left to `PipelineWarmQueue` (#353).
    const kinds = firstOfEach(scene);
    const stopWatching = watchDrawn(kinds, seen);
    const undo = showCasters(scene);
    try {
      options.renderFrame?.();
    } finally {
      undo();
      stopWatching();
    }
    if (options.renderFrame)
      leftOut = warmOrder(kinds.filter((o) => !seen.has(o) && !extras.includes(o)));
    // Handed over is not drawn yet, and the first picture of play would have to wait for it (#412).
    if (options.shapes) await drawn(renderer, pause);
  } finally {
    for (const o of extras) scene.remove(o);
  }
  const programs = programCount(renderer);
  return {
    programs,
    compiled: programs - before,
    textures: textures.length,
    shapes,
    ms: performance.now() - start,
    undrawn: leftOut,
  };
}

/**
 * One drawable of each kind the scene holds: a kind is what a draw's pipeline depends on beyond
 * the target, which the frame shares, so the same material(s) on the same vertex layout (an
 * instanced mesh's instance colour included), drawn the same way (plain, instanced, skinned, as
 * points or lines). Whatever its state now: hidden (a cell of scatter out of reach), empty (a pool
 * of blood drops before any fight) or with its material switched off (lantern flames by day), it
 * will be drawn in play. Only what is on no layer is left out: it can never be drawn.
 */
export function firstOfEach(scene: Object3D): Object3D[] {
  const kinds = new Map<string, Object3D>();
  scene.traverse((o) => {
    const drawn = o as Mesh;
    if (o.layers.mask === 0 || !drawn.geometry) return;
    const materials = materialsOf(o);
    if (materials.length === 0) return;
    const geometry = drawn.geometry;
    const layout = Object.entries(geometry.attributes)
      .map(([name, a]) => {
        const array = (a as { array?: { constructor: { name: string } } }).array;
        return `${name}:${a.itemSize}:${array?.constructor.name ?? ''}:${a.normalized ? 'n' : ''}`;
      })
      .sort()
      .join(',');
    const morphs = Object.keys(geometry.morphAttributes).sort().join(',');
    const flags = o as {
      isInstancedMesh?: boolean;
      isSkinnedMesh?: boolean;
      isBatchedMesh?: boolean;
      instanceColor?: unknown;
    };
    const key = [
      o.type,
      materials.map((m) => m.id).join('+'),
      layout,
      geometry.index ? geometry.index.array.constructor.name : 'none',
      morphs,
      // An instance colour is an attribute of the mesh, not of its geometry.
      flags.isInstancedMesh ? (flags.instanceColor ? 'ic' : 'i') : '',
      flags.isSkinnedMesh ? 's' : '',
      flags.isBatchedMesh ? 'b' : '',
    ].join('|');
    if (!kinds.has(key)) kinds.set(key, o);
  });
  return [...kinds.values()];
}

/**
 * Makes each of `kinds` drawn in the next frame wherever it is: not culled, shown (with the
 * groups it is in), one instance at least, its material on. Returns what puts it all back.
 */
export function showOnce(root: Object3D, kinds: readonly Object3D[]): () => void {
  const undo: (() => void)[] = [];
  const set = <T extends object, K extends keyof T>(o: T, key: K, value: T[K]) => {
    const was = o[key];
    if (was === value) return;
    o[key] = value;
    undo.push(() => {
      o[key] = was;
    });
  };
  for (const o of kinds) {
    set(o, 'frustumCulled', false);
    for (let x: Object3D | null = o; x && x !== root.parent; x = x.parent) set(x, 'visible', true);
    const mesh = o as InstancedMesh;
    if (mesh.isInstancedMesh && mesh.count === 0 && mesh.instanceMatrix.count > 0) {
      set(mesh, 'count', 1);
    }
    for (const m of materialsOf(o)) set(m, 'visible', true);
  }
  return () => {
    for (const u of undo.reverse()) u();
  };
}

/**
 * The order to warm `kinds` in (#353): what a turn on the spot can show first (drawable now, out
 * of view), then empty pools (the combat effects before a fight), then what is hidden or switched
 * off (lantern flames by day, scatter cells out of reach). Stable within each.
 */
export function warmOrder(kinds: readonly Object3D[]): Object3D[] {
  const rank = (o: Object3D) => {
    for (let x: Object3D | null = o; x; x = x.parent) if (!x.visible) return 2;
    if (materialsOf(o).some((m) => !m.visible)) return 2;
    const mesh = o as InstancedMesh;
    return mesh.isInstancedMesh && mesh.count === 0 ? 1 : 0;
  };
  return kinds
    .map((o, i) => ({ o, i, r: rank(o) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.o);
}

/** Notes in `drawn` each of `kinds` the renderer draws, until the returned call puts them back. */
function watchDrawn(kinds: readonly Object3D[], drawn: Set<Object3D>): () => void {
  const own = kinds.map((o) => Object.prototype.hasOwnProperty.call(o, 'onBeforeRender'));
  const was = kinds.map((o) => o.onBeforeRender);
  kinds.forEach((o, i) => {
    const before = was[i]!;
    o.onBeforeRender = function (...args) {
      drawn.add(o);
      before.apply(this, args);
    };
  });
  return () =>
    kinds.forEach((o, i) => {
      if (own[i]) o.onBeforeRender = was[i]!;
      else delete (o as { onBeforeRender?: unknown }).onBeforeRender;
    });
}

function materialsOf(o: Object3D): Material[] {
  const material = (o as Mesh).material as Material | Material[] | undefined;
  if (!material) return [];
  return Array.isArray(material) ? material : [material];
}

/**
 * `compileAsync` knows nothing of shadows: the programs that draw them link when something is first
 * drawn into a shadow map. So for the warm-up's picture one of each kind of thing that throws a
 * shadow is in every light's view, wherever it stands, and lists without an instance are shown:
 * they draw nothing, but their program links. Returns what puts all of it back (#412).
 */
function showCasters(scene: Scene): () => void {
  const undo: (() => void)[] = [];
  const kinds = new Set<string>();
  const look = (o: Object3D): void => {
    const mesh = o as Mesh;
    const list = (o as InstancedMesh).isInstancedMesh ? (o as InstancedMesh) : null;
    const throws = mesh.isMesh && o.castShadow && o.layers.mask !== 0;
    if (throws && list && !list.visible && !list.count) {
      list.visible = true;
      undo.push(() => void (list.visible = false));
    }
    if (!o.visible) return;
    if (throws) {
      const kind = [
        ...[mesh.material].flat().map((m) => m.uuid),
        mesh.customDepthMaterial?.uuid,
        !!list,
        !!list?.instanceColor,
        o.type,
        ...Object.keys(mesh.geometry.attributes).sort(),
        ...Object.keys(mesh.geometry.morphAttributes),
      ].join();
      if (!kinds.has(kind)) {
        kinds.add(kind);
        const { frustumCulled, onBeforeShadow: before } = o;
        const own = Object.hasOwn(o, 'onBeforeShadow');
        o.frustumCulled = false;
        o.onBeforeShadow = (...all) => {
          // All plain casters share one material, and three.js does not look whether the next has
          // a texture or not: it draws with the last one's program, until in play the order is
          // another one. Asked anew, it links each its own.
          all[5].needsUpdate = true;
          before.apply(o, all);
        };
        undo.push(() => {
          o.frustumCulled = frustumCulled;
          if (own) o.onBeforeShadow = before;
          else delete (o as Partial<Object3D>).onBeforeShadow;
        });
      }
    }
    o.children.forEach(look);
  };
  look(scene);
  return () => undo.forEach((f) => f());
}

/** Waits until the graphics card has done all it was given, or `DRAWN_MS` at most. */
async function drawn(renderer: WebGLRenderer, pause: () => Promise<void>): Promise<void> {
  const gl = renderer.getContext() as WebGL2RenderingContext;
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!fence) return;
  gl.flush();
  const until = performance.now() + DRAWN_MS;
  // A lost context fails the wait, which ends it too.
  while (gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED && performance.now() < until) {
    // Asked again without a rest, it would keep the loading screen's own timers from running.
    await new Promise((resolve) => setTimeout(resolve, POLL_MS));
    await pause();
  }
  gl.deleteSync(fence);
}

/** Shader programs the renderer currently holds. */
export function programCount(renderer: WebGLRenderer): number {
  return renderer.info.programs?.length ?? 0;
}
