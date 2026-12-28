import { DepthTexture, PerspectiveCamera, WebGLRenderTarget } from 'three';
import type { Camera, Light, LightShadow, Object3D, Scene, WebGLRenderer } from 'three';

/** Lights with or without a shadow. */
type AnyLight = Light & { shadow?: LightShadow };
import { showOnce } from './shader-warmup';

/**
 * The kinds the warm-up frame did not draw, drawn one a frame once the game is up (#353).
 *
 * A shader program compiled and never drawn still has its pipeline built at its first draw (Metal
 * builds one per program, target format and vertex layout), so the campfire behind the player, the
 * first blood or the lantern flames at dusk would each stall a frame mid-play. Drawing them behind
 * the loading screen made the opening longer; here each is drawn in its own frame, while the
 * loading screen melts and in the first moments after, into a 1×1 target of the scene target's
 * formats (the same pipeline, never shown).
 *
 * A kind is drawn by rendering the scene with a camera that sees only `PROBE_LAYER`, which the
 * kind and every light are put on for that frame: the same lights make the same program; the
 * lights' shadow cameras see that layer only, so the shadow pass draws the kind alone. Its state
 * is changed for that frame only (`showOnce`: shown, not culled, one instance, its material on),
 * and so is the renderer's (target, viewport, shadow updates, its counts), and all is put back.
 *
 * Pacing: one kind a frame; a frame after one over `SLOW_FRAME_MS` is skipped, but never more than
 * `MAX_SKIPPED` in a row, so a slow phone still gets through. Once done, the target and the
 * camera are freed.
 */
export const PROBE_LAYER = 31;
export const SLOW_FRAME_MS = 100;
export const MAX_SKIPPED = 3;

export class PipelineWarmQueue {
  private readonly renderer: WebGLRenderer;
  private readonly scene: Scene;
  private readonly camera: Camera;
  private readonly kinds: readonly Object3D[];
  private target: WebGLRenderTarget | null;
  private probe: Camera | null;
  private readonly lights: AnyLight[] = [];
  private next = 0;
  private skipped = 0;
  /** Kinds drawn, frames skipped: for the record. */
  readonly done = { drawn: 0, skipped: 0, frames: 0 };

  constructor(
    renderer: WebGLRenderer,
    scene: Scene,
    camera: Camera,
    sceneTarget: WebGLRenderTarget,
    kinds: readonly Object3D[],
  ) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.kinds = kinds;
    this.target = probeTarget(sceneTarget);
    // Copied from the game's camera each draw: the same projection, a layer of its own.
    this.probe = camera instanceof PerspectiveCamera ? new PerspectiveCamera() : camera.clone();
    scene.traverse((o) => {
      if ((o as Light).isLight) this.lights.push(o as AnyLight);
    });
  }

  get finished(): boolean {
    return this.next >= this.kinds.length;
  }

  /**
   * One frame, after the game's own drawing: `lastFrameMs` is how long the last frame took.
   * True once every kind is drawn (and everything is freed).
   */
  frame(lastFrameMs: number): boolean {
    if (this.finished) return this.free();
    this.done.frames++;
    if (lastFrameMs > SLOW_FRAME_MS && this.skipped < MAX_SKIPPED) {
      this.skipped++;
      this.done.skipped++;
      return false;
    }
    this.skipped = 0;
    // A kind taken out of the scene since (a cell streamed out): nothing to draw.
    let kind: Object3D | undefined;
    while (!this.finished && !kind) {
      const o = this.kinds[this.next++]!;
      if (inScene(o, this.scene)) kind = o;
    }
    if (kind) this.draw(kind);
    return this.finished ? this.free() : false;
  }

  /** Frees the target and the camera now (the game leaving early, or done). */
  dispose(): void {
    this.next = this.kinds.length;
    this.free();
  }

  private draw(kind: Object3D): void {
    const { renderer, scene } = this;
    const probe = this.probe!;
    const putBack = showOnce(scene, [kind]);
    const kindLayers = kind.layers.mask;
    const lightLayers = this.lights.map((l) => l.layers.mask);
    const shadowLayers = this.lights.map((l) => l.shadow?.camera.layers.mask ?? 0);
    const previous = renderer.getRenderTarget();
    const face = renderer.getActiveCubeFace();
    const level = renderer.getActiveMipmapLevel();
    const shadows = renderer.shadowMap;
    const { autoUpdate, needsUpdate } = shadows;
    const info = renderer.info;
    const counts = { ...info.render };
    const autoReset = info.autoReset;
    try {
      kind.layers.enable(PROBE_LAYER);
      for (const l of this.lights) {
        l.layers.enable(PROBE_LAYER);
        l.shadow?.camera.layers.set(PROBE_LAYER);
      }
      probe.copy(this.camera, false);
      probe.layers.set(PROBE_LAYER);
      // The shadow pass draws the kind too (its depth program is a pipeline of its own), into the
      // shadow maps the game's next frame redraws anyway; when the game is holding its shadow maps
      // (a still frame), they are left as they are.
      shadows.needsUpdate = false;
      info.autoReset = false;
      renderer.setRenderTarget(this.target);
      renderer.render(scene, probe);
      this.done.drawn++;
    } finally {
      // Puts back the target's viewport too (the canvas's own is never touched).
      renderer.setRenderTarget(previous, face, level);
      shadows.autoUpdate = autoUpdate;
      shadows.needsUpdate = needsUpdate;
      info.autoReset = autoReset;
      Object.assign(info.render, counts);
      this.lights.forEach((l, i) => {
        l.layers.mask = lightLayers[i]!;
        if (l.shadow) l.shadow.camera.layers.mask = shadowLayers[i]!;
      });
      kind.layers.mask = kindLayers;
      putBack();
    }
  }

  private free(): true {
    this.target?.depthTexture?.dispose();
    this.target?.dispose();
    this.target = null;
    this.probe = null;
    this.lights.length = 0;
    return true;
  }
}

/**
 * A 1×1 target in the scene target's formats (each colour attachment's, the depth texture's),
 * with its samples: what a pipeline is built for. Its own textures, so freeing it frees nothing
 * of the scene's.
 */
export function probeTarget(source: WebGLRenderTarget): WebGLRenderTarget {
  const t = source.texture;
  const target = new WebGLRenderTarget(1, 1, {
    count: source.textures.length,
    type: t.type,
    internalFormat: t.internalFormat,
    depthBuffer: source.depthBuffer,
    stencilBuffer: source.stencilBuffer,
    samples: source.samples,
    generateMipmaps: false,
  });
  source.textures.forEach((s, i) => {
    const mine = target.textures[i]!;
    mine.type = s.type;
    mine.format = s.format;
    mine.internalFormat = s.internalFormat;
  });
  const depth = source.depthTexture;
  if (depth) {
    target.depthTexture = new DepthTexture(1, 1, depth.type);
    target.depthTexture.format = depth.format;
  }
  return target;
}

/**
 * Whether to run the queue: `?warmqueue=off` turns it off, to compare a phone's first seconds with
 * and without it (test 5's card).
 */
export function warmQueueWanted(search: string): boolean {
  return new URLSearchParams(search).get('warmqueue') !== 'off';
}

function inScene(o: Object3D, scene: Scene): boolean {
  for (let x: Object3D | null = o; x; x = x.parent) if (x === scene) return true;
  return false;
}
