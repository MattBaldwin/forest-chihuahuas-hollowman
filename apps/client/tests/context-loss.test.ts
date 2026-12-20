import { PerspectiveCamera, Scene, type Vector2, type WebGLRenderer } from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AntialiasedPath } from '../src/engine/antialiased-path';
import {
  CONTEXT_RESTORE_TIMEOUT_MS,
  contextGuard,
  GraphicsContextLostError,
  keepContextAttributes,
} from '../src/engine/context-loss';
import { PostPipeline } from '../src/engine/look/post-pipeline';

/**
 * #177: a WebGL context lost while the game scene loads. jsdom has no WebGL, so the renderer is a
 * stand-in whose context behaves like a real one: `getContextAttributes()` returns null while it
 * is lost. The post stacks are the real `postprocessing` ones.
 */
function fakeRenderer() {
  let lost = false;
  const canvas = new EventTarget();
  const gl = {
    isContextLost: () => lost,
    getContextAttributes: (): WebGLContextAttributes | null =>
      lost ? null : { alpha: false, depth: true, stencil: false, antialias: false },
    getExtension: () => null,
    getParameter: () => null,
  };
  const renderer = {
    domElement: canvas,
    autoClear: true,
    toneMapping: 0,
    toneMappingExposure: 1,
    outputColorSpace: 'srgb',
    capabilities: { maxSamples: 4, isWebGL2: true },
    getContext: () => gl,
    getSize: (v: Vector2) => v.set(640, 360),
    getDrawingBufferSize: (v: Vector2) => v.set(640, 360),
    getPixelRatio: () => 1,
  };
  return {
    renderer: renderer as unknown as WebGLRenderer,
    gl,
    canvas,
    lose() {
      lost = true;
      canvas.dispatchEvent(new Event('webglcontextlost'));
    },
    restore() {
      lost = false;
      canvas.dispatchEvent(new Event('webglcontextrestored'));
    },
    loseSilently() {
      lost = true; // `isContextLost()` turns true before the event arrives
    },
  };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('post stacks built while the WebGL context is lost (#177)', () => {
  it('a bare EffectComposer fails on a lost context: the bug this guards against', async () => {
    const { EffectComposer } = await import('postprocessing');
    const ctx = fakeRenderer();
    ctx.loseSilently();
    expect(() => new EffectComposer(ctx.renderer)).toThrow(/alpha/);
  });

  it('the game PostPipeline builds on a context that was live and is now lost', () => {
    const ctx = fakeRenderer();
    keepContextAttributes(ctx.renderer); // the Renderer does this when it creates the context
    ctx.lose();
    const post = new PostPipeline(ctx.renderer, new Scene(), new PerspectiveCamera());
    expect(post.composer.passes.length).toBeGreaterThan(1);
    expect(ctx.gl.getContextAttributes()?.alpha).toBe(false);
    post.dispose();
  });

  it('the PostPipeline builds on a context first seen already lost', () => {
    const ctx = fakeRenderer();
    ctx.lose();
    const post = new PostPipeline(ctx.renderer, new Scene(), new PerspectiveCamera(), {
      smaa: true,
    });
    expect(post.composer.passes.length).toBeGreaterThan(2);
    post.dispose();
  });

  it('the scenes outside the game build their anti-aliased path while the context is lost', () => {
    const ctx = fakeRenderer();
    ctx.lose();
    const path = new AntialiasedPath(ctx.renderer, new Scene(), new PerspectiveCamera(), {
      msaaSamples: 0,
      smaa: true,
    });
    expect(path.composer.passes).toHaveLength(2);
    path.dispose();
  });

  it('keeps the live answer once the context is back', () => {
    const ctx = fakeRenderer();
    keepContextAttributes(ctx.renderer);
    keepContextAttributes(ctx.renderer); // a second call does not wrap twice
    ctx.lose();
    expect(ctx.gl.getContextAttributes()).toMatchObject({ alpha: false, depth: true });
    ctx.restore();
    expect(ctx.gl.getContextAttributes()).toMatchObject({ alpha: false, stencil: false });
  });
});

describe('contextGuard', () => {
  const guardFor = (ctx: ReturnType<typeof fakeRenderer>, doc?: Document) =>
    contextGuard(
      { canvas: ctx.canvas, isLost: () => ctx.gl.isContextLost() },
      { timeoutMs: 1000, doc },
    );

  it('lets the load through at once while the context is live', async () => {
    const ctx = fakeRenderer();
    const guard = guardFor(ctx);
    await expect(guard.live()).resolves.toBeUndefined();
    guard.dispose();
  });

  it('holds the load while the context is lost, and releases it on restore', async () => {
    vi.useFakeTimers();
    const ctx = fakeRenderer();
    const guard = guardFor(ctx);
    ctx.loseSilently();
    let through = false;
    const waiting = guard.live().then(() => (through = true));
    await vi.advanceTimersByTimeAsync(900);
    expect(through).toBe(false);
    ctx.restore();
    await waiting;
    expect(through).toBe(true);
    // The clock stopped with the restore: no failure later.
    await vi.advanceTimersByTimeAsync(5000);
    expect(guard.failed).toBe(false);
    guard.dispose();
  });

  it('fails the load with the player-facing error when the context does not come back', async () => {
    vi.useFakeTimers();
    const ctx = fakeRenderer();
    const guard = guardFor(ctx);
    ctx.lose();
    const waiting = guard.live();
    const outcome = expect(waiting).rejects.toBeInstanceOf(GraphicsContextLostError);
    await vi.advanceTimersByTimeAsync(1000);
    await outcome;
    expect(guard.failed).toBe(true);
    // Later steps fail at once instead of waiting again.
    await expect(guard.live()).rejects.toBeInstanceOf(GraphicsContextLostError);
    guard.dispose();
  });

  it('ends work that would wait forever on a lost context (the shader warm-up)', async () => {
    vi.useFakeTimers();
    const ctx = fakeRenderer();
    const guard = guardFor(ctx);
    const never = new Promise<number>(() => {});
    const raced = guard.race(never);
    const outcome = expect(raced).rejects.toBeInstanceOf(GraphicsContextLostError);
    ctx.lose();
    await vi.advanceTimersByTimeAsync(1000);
    await outcome;
    await expect(guard.race(Promise.resolve(1))).rejects.toBeInstanceOf(GraphicsContextLostError);
    guard.dispose();
  });

  it('passes work through when the context stays live', async () => {
    const guard = guardFor(fakeRenderer());
    await expect(guard.race(Promise.resolve(7))).resolves.toBe(7);
    guard.dispose();
  });

  it('only counts the time while the page is visible', async () => {
    vi.useFakeTimers();
    let hidden = true;
    const doc = new EventTarget() as unknown as Document;
    Object.defineProperty(doc, 'hidden', { get: () => hidden });
    const ctx = fakeRenderer();
    const guard = guardFor(ctx, doc);
    ctx.lose();
    const waiting = guard.live();
    waiting.catch(() => undefined);
    await vi.advanceTimersByTimeAsync(10_000); // the phone is in a pocket
    expect(guard.failed).toBe(false);
    hidden = false;
    doc.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(999);
    expect(guard.failed).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(guard.failed).toBe(true);
    await expect(waiting).rejects.toBeInstanceOf(GraphicsContextLostError);
    guard.dispose();
  });

  it('waits a generous time by default', () => {
    expect(CONTEXT_RESTORE_TIMEOUT_MS).toBeGreaterThanOrEqual(10_000);
  });
});

describe('far-tree billboards after a context restore (#177)', () => {
  it('bakes every billboard again into a fresh texture and frees the lost one', async () => {
    const { GroundCoverType, TreeSpeciesType } = await import('@fch/content');
    const { gameContent } = await import('../src/content');
    const { worldForSeed } = await import('../src/world');
    const { createVegetationView } = await import('../src/scenes/flora/vegetation-view');
    // Records the bakes: each one is a render into a target.
    const renders: unknown[] = [];
    let target: unknown = null;
    const renderer = {
      capabilities: { getMaxAnisotropy: () => 4 },
      getRenderTarget: () => target,
      setRenderTarget: (t: unknown) => (target = t),
      getClearColor: (c: unknown) => c,
      getClearAlpha: () => 1,
      setClearColor: () => {},
      clear: () => {},
      render: () => renders.push(target),
    } as unknown as WebGLRenderer;
    const world = worldForSeed('client-terrain');
    const content = gameContent();
    const view = createVegetationView({
      trees: world.trees,
      cover: world.cover,
      species: content.all(TreeSpeciesType),
      groundCover: content.all(GroundCoverType),
      drawDistance: 120,
      renderer,
    });
    const species = new Set(world.trees.species).size;
    const before = [...view.impostorTextures];
    expect(before).toHaveLength(species);
    expect(renders).toHaveLength(species);
    const disposed = before.map((t) => {
      const spy = vi.fn();
      t.addEventListener('dispose', spy);
      return spy;
    });

    view.rebakeImpostors();

    expect(renders).toHaveLength(species * 2);
    const after = view.impostorTextures;
    expect(after).toHaveLength(species);
    after.forEach((t, k) => {
      expect(t).not.toBe(before[k]);
      expect(disposed[k]).toHaveBeenCalledTimes(1);
    });
    expect(target).toBeNull(); // the renderer is left drawing where it was
    view.dispose();
  });
});
