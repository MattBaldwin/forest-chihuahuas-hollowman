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

export interface ShaderWarmUpResult {
  /** Shader programs the renderer holds after the warm-up. */
  programs: number;
  /** How many the warm-up compiled. */
  compiled: number;
  /** Textures uploaded before the frame. */
  textures: number;
  ms: number;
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
 * browser stays busy long after. Light-count variants are the light budget's job: lights that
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
  try {
    await pause();
    for (const texture of textures) {
      renderer.initTexture(texture);
      await pause();
    }
    options.renderFrame?.();
  } finally {
    for (const o of extras) scene.remove(o);
  }
  const programs = programCount(renderer);
  return {
    programs,
    compiled: programs - before,
    textures: textures.length,
    ms: performance.now() - start,
  };
}

/** Shader programs the renderer currently holds. */
export function programCount(renderer: WebGLRenderer): number {
  return renderer.info.programs?.length ?? 0;
}
