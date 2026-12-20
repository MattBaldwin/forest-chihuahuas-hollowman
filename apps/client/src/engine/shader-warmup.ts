import type { Camera, InstancedMesh, Object3D, Scene, WebGLRenderer } from 'three';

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
 * lets drivers with `KHR_parallel_shader_compile` compile off the main thread. Then one frame is
 * drawn with frustum culling off, which compiles what `compileAsync` does not: shadow depth
 * variants for every caster and the post-processing passes. Light-count variants are the light
 * budget's job: lights that switch on and off (flashlights) keep a fixed pool, so the light setup
 * the warm-up sees is the one every later frame uses.
 *
 * A program does not depend on how many instances are drawn, so during the warm-up every instanced
 * mesh draws at most one instance (empty layers draw one too, so their shadow variants compile).
 * Without this the warm-up frame would draw the whole forest unculled, which on a software
 * renderer takes long enough to trip the browser's GPU watchdog.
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
    await renderer.compileAsync(scene, camera);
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
