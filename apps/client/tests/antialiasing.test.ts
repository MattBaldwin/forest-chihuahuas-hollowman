import { PerspectiveCamera, Scene, type WebGLRenderer } from 'three';
import { describe, expect, it, vi } from 'vitest';

/**
 * #157 / visual quality bar: the canvas has no MSAA on any preset, so every scene must be
 * anti-aliased by its render path. `postprocessing` is replaced by stubs that record what each
 * path builds (jsdom has no WebGL).
 */
vi.mock('postprocessing', () => {
  class Stub {
    blendMode = { opacity: { value: 0 } };
    luminanceMaterial = { threshold: 0 };
    offset = { set() {} };
    lut = { dispose() {} };
    dispose() {}
  }
  const effect = (kind: string) =>
    class extends Stub {
      readonly kind = kind;
    };
  class EffectPass {
    readonly effects: { kind?: string }[];
    constructor(_camera: unknown, ...effects: { kind?: string }[]) {
      this.effects = effects;
    }
    dispose() {}
  }
  class EffectComposer {
    readonly passes: unknown[] = [];
    readonly options: { multisampling?: number };
    readonly inputBuffer = {};
    readonly outputBuffer = {};
    static last: EffectComposer | null = null;
    constructor(_renderer: unknown, options: { multisampling?: number }) {
      this.options = options;
      EffectComposer.last = this;
    }
    addPass(pass: unknown) {
      this.passes.push(pass);
    }
    setSize() {}
    renders = 0;
    render() {
      this.renders++;
    }
    dispose() {}
  }
  return {
    EffectComposer,
    EffectPass,
    RenderPass: class {
      mainCamera: unknown;
      dispose() {}
    },
    CopyPass: class {
      readonly copy = true;
      dispose() {}
    },
    SMAAEffect: class extends effect('SMAA') {
      setAttributes() {}
    },
    EffectAttribute: { CONVOLUTION: 2 },
    SMAAPreset: { HIGH: 2 },
    BloomEffect: effect('Bloom'),
    ChromaticAberrationEffect: effect('Aberration'),
    ToneMappingEffect: effect('ToneMapping'),
    ToneMappingMode: { AGX: 0 },
    LUT3DEffect: effect('LUT'),
    LookupTexture: class extends Stub {
      static createNeutral() {
        return { dispose() {} };
      }
    },
    NoiseEffect: effect('Noise'),
    VignetteEffect: effect('Vignette'),
    BlendFunction: { OVERLAY: 0 },
  };
});

const { AntialiasedPath, isAntialiased, sceneRenderPath } =
  await import('../src/engine/antialiased-path');
const { PostPipeline } = await import('../src/engine/look/post-pipeline');
const { QUALITY_LEVELS, QUALITY_PRESETS } = await import('../src/engine/quality');

interface RecordedComposer {
  options: { multisampling?: number };
  passes: { effects?: { kind?: string }[] }[];
}

/** How a composer anti-aliases: MSAA samples on its scene target, and whether SMAA runs. */
function antialiasing(composer: unknown): { msaa: number; smaa: boolean } {
  const c = composer as RecordedComposer;
  return {
    msaa: c.options.multisampling ?? 0,
    smaa: c.passes.some((p) => p.effects?.some((e) => e.kind === 'SMAA') ?? false),
  };
}

// The paths keep the context's attributes readable through a context loss (#177).
const gl = { getContextAttributes: () => ({ alpha: false }) };
const renderer = {
  toneMapping: 0,
  toneMappingExposure: 1,
  getContext: () => gl,
} as unknown as WebGLRenderer;

describe('every scene is anti-aliased on every preset (#157)', () => {
  it.each(QUALITY_LEVELS)('%s: no canvas MSAA, and both render paths anti-alias', (level) => {
    const preset = QUALITY_PRESETS[level];
    expect(preset.antialias).toBe(false);
    expect(isAntialiased(preset)).toBe(true);

    // Menu, lobby, builder and placeholder scenes.
    const simple = new AntialiasedPath(renderer, new Scene(), new PerspectiveCamera(), preset);
    const a = antialiasing(simple.composer);
    expect(a).toEqual({ msaa: preset.msaaSamples, smaa: preset.smaa });
    expect(a.msaa > 0 || a.smaa).toBe(true);

    // The game (through Atmosphere, which hands it the whole preset).
    const post = new PostPipeline(renderer, new Scene(), new PerspectiveCamera(), preset);
    const g = antialiasing(post.composer);
    expect(g).toEqual({ msaa: preset.msaaSamples, smaa: preset.smaa });
  });

  it('copies to the canvas when the preset has no SMAA, so MSAA resolves on screen', () => {
    const path = new AntialiasedPath(renderer, new Scene(), new PerspectiveCamera(), {
      msaaSamples: 4,
      smaa: false,
    });
    expect((path.finalPass as unknown as { copy?: boolean }).copy).toBe(true);
  });
});

describe('still scenes (renderIfChanged)', () => {
  it('redraw on the first frame, after a resize and after the WebGL context is restored', async () => {
    const canvas = new EventTarget();
    let resize: (w: number, h: number) => void = () => {};
    const three = { domElement: canvas, getContext: () => gl } as unknown as WebGLRenderer;
    const path = sceneRenderPath(
      {
        three,
        onResize: (listener) => {
          resize = listener;
          return () => {};
        },
      },
      QUALITY_PRESETS.MEDIUM,
      new Scene(),
      new PerspectiveCamera(),
    );
    // The composer the path built (the stub records its renders).
    const { EffectComposer } = (await import('postprocessing')) as unknown as {
      EffectComposer: { last: { renders: number } };
    };
    const composer = EffectComposer.last;
    const renders = () => composer.renders;
    path.renderIfChanged();
    const frames = (n: number) => {
      for (let i = 0; i < n; i++) path.renderIfChanged();
    };
    frames(5);
    const afterStill = renders();
    resize(640, 360);
    frames(3);
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    frames(3);
    path.dispose();
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    frames(0);
    expect({ afterStill, total: renders() }).toEqual({ afterStill: 1, total: 3 });
  });
});
