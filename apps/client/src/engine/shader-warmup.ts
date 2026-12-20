import type {
  Camera,
  InstancedMesh,
  Object3D,
  Scene,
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
 * Then one frame is drawn the way the game draws it, culled, which compiles what `compileAsync`
 * does not: the shadow depth variants (one per kind of caster: plain, instanced, skinned) and
 * the post-processing passes. It is not drawn unculled: on a software renderer (SwiftShader in
 * CI) a frame of the whole forest queues pipeline builds for every object and pass, and the
 * browser stays busy long after. Light-count variants are the light budget's job: lights that
 * switch on and off (flashlights) keep a fixed pool, so the light setup the warm-up sees is the
 * one every later frame uses.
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
  const before = programCount(renderer);
  const extras = options.extras ?? [];
  for (const o of extras) scene.add(o);
  const unculled: Object3D[] = [];
  const instanced: { mesh: InstancedMesh; count: number }[] = [];
  scene.traverse((o) => {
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
  }
  try {
    options.renderFrame?.();
  } finally {
    for (const o of extras) scene.remove(o);
  }
  const programs = programCount(renderer);
  return { programs, compiled: programs - before, ms: performance.now() - start };
}

/** Shader programs the renderer currently holds. */
export function programCount(renderer: WebGLRenderer): number {
  return renderer.info.programs?.length ?? 0;
}
