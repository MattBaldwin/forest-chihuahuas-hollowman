import type { WebGLRenderer } from 'three';
import { readGlCaps } from '../gl-caps';
import { activeKillFlags, chosenFormats, type GlDebugFlags } from './gl-debug-flags';

/** Extensions that decide which render-target and texture formats work (#191). */
export const KEY_EXTENSIONS = [
  'EXT_color_buffer_float',
  'EXT_color_buffer_half_float',
  'OES_texture_float_linear',
  'EXT_float_blend',
  'EXT_texture_filter_anisotropic',
  'KHR_parallel_shader_compile',
  'WEBGL_debug_renderer_info',
] as const;

/** How often the overlay samples the canvas and redraws, in ms. */
const SAMPLE_MS = 500;
/** The canvas is sampled on a GRID × GRID lattice of single pixels. */
const GRID = 12;
/** Dispatch on the overlay element to ask for a capture of the next frame drawn to the canvas. */
export const CAPTURE_REQUEST = 'fch:gl-capture';
/** Dispatched back on the overlay element; `detail` is that frame as a PNG data URL. */
export const CAPTURE_RESULT = 'fch:gl-captured';

/** Mean of RGBA samples (0..255 each), and how many were near black. */
export function averagePixel(samples: Uint8Array): {
  r: number;
  g: number;
  b: number;
  luma: number;
  black: number;
} {
  const n = Math.floor(samples.length / 4);
  if (n === 0) return { r: 0, g: 0, b: 0, luma: 0, black: 1 };
  let r = 0;
  let g = 0;
  let b = 0;
  let dark = 0;
  for (let i = 0; i < n; i++) {
    const R = samples[i * 4]!;
    const G = samples[i * 4 + 1]!;
    const B = samples[i * 4 + 2]!;
    r += R;
    g += G;
    b += B;
    if (R + G + B <= 6) dark++;
  }
  r /= n;
  g /= n;
  b /= n;
  return { r, g, b, luma: 0.2126 * r + 0.7152 * g + 0.0722 * b, black: dark / n };
}

interface Counter {
  count: number;
  last: string;
}

/**
 * The `?debug=gl` overlay (#191). Shows the GPU and driver strings, the extensions that decide
 * the render formats, the preset and the formats the render paths chose, GL and shader error
 * counts, console warnings and errors, and the average colour of the canvas, so a screenshot
 * from a phone says what the frame is doing. Debug only: `main` mounts it only for `debug=gl`.
 */
export class GlDebugOverlay {
  private readonly el: HTMLDivElement;
  private readonly renderer: WebGLRenderer;
  private readonly flags: GlDebugFlags;
  private readonly level: () => string;
  private readonly glErrors: Counter = { count: 0, last: '' };
  private readonly shaderErrors: Counter = { count: 0, last: '' };
  private readonly warnings: Counter = { count: 0, last: '' };
  private readonly errors: Counter = { count: 0, last: '' };
  private readonly pixels = new Uint8Array(GRID * GRID * 4);
  private readonly one = new Uint8Array(4);
  private lastSample = -Infinity;
  private average = '—';
  private frames = 0;
  private captureNext = false;
  private readonly restore: (() => void)[] = [];

  constructor(
    parent: HTMLElement,
    renderer: WebGLRenderer,
    flags: GlDebugFlags,
    level: () => string,
  ) {
    this.renderer = renderer;
    this.flags = flags;
    this.level = level;
    this.el = parent.ownerDocument.createElement('div');
    this.el.setAttribute('data-testid', 'gl-debug-overlay');
    this.el.style.cssText =
      'position:fixed;left:8px;bottom:8px;z-index:1001;padding:6px 8px;font:11px/1.4 ui-monospace,Menlo,monospace;color:#e6f0dc;background:rgba(0,0,0,.78);border-radius:4px;pointer-events:none;white-space:pre-wrap;word-break:break-all;max-width:calc(100vw - 16px);max-height:60vh;overflow:hidden';
    parent.append(this.el);
    this.el.addEventListener(CAPTURE_REQUEST, () => (this.captureNext = true));
    this.hookShaderErrors();
    this.hookConsole();
    this.hookRender();
    this.draw();
  }

  /** Count failed shader links (three.js calls this instead of logging when it is set). */
  private hookShaderErrors(): void {
    const debug = this.renderer.debug;
    debug.checkShaderErrors = true;
    const previous = debug.onShaderError;
    debug.onShaderError = (gl, program, vs, fs) => {
      this.shaderErrors.count++;
      const log =
        gl.getProgramInfoLog(program) || gl.getShaderInfoLog(fs) || gl.getShaderInfoLog(vs) || '';
      this.shaderErrors.last = log.trim().slice(0, 160);
      console.error('[debug=gl] shader link failed', log);
      previous?.(gl, program, vs, fs);
    };
    this.restore.push(() => (debug.onShaderError = previous));
  }

  /** Count console warnings and errors (three.js reports format problems as warnings). */
  private hookConsole(): void {
    for (const [method, counter] of [
      ['warn', this.warnings],
      ['error', this.errors],
    ] as const) {
      const original = console[method];
      console[method] = (...args: unknown[]) => {
        counter.count++;
        counter.last = args
          .map((a) => String(a))
          .join(' ')
          .slice(0, 160);
        original.apply(console, args);
      };
      this.restore.push(() => (console[method] = original));
    }
  }

  /**
   * Sample after a draw to the canvas, in the same task: the drawing buffer is cleared once the
   * frame is shown, so a read in a later task would see nothing. A requested capture (#215) is
   * read the same way, so it is the frame the game drew, without `preserveDrawingBuffer` (a
   * screenshot of the page in headless WebKit can show a cleared buffer instead).
   */
  private hookRender(): void {
    const three = this.renderer;
    const render = three.render.bind(three);
    three.render = (scene, camera) => {
      render(scene, camera);
      if (three.getRenderTarget() !== null) return;
      this.frames++;
      if (this.captureNext) {
        this.captureNext = false;
        const png = three.domElement.toDataURL('image/png');
        this.el.dispatchEvent(new CustomEvent(CAPTURE_RESULT, { detail: png }));
      }
      const now = performance.now();
      if (now - this.lastSample < SAMPLE_MS) return;
      this.lastSample = now;
      this.sample();
      this.draw();
    };
    this.restore.push(() => {
      three.render = render;
    });
  }

  private sample(): void {
    const gl = this.renderer.getContext();
    const error = gl.getError();
    if (error !== gl.NO_ERROR) {
      this.glErrors.count++;
      this.glErrors.last = `0x${error.toString(16)}`;
    }
    const w = gl.drawingBufferWidth;
    const h = gl.drawingBufferHeight;
    for (let j = 0; j < GRID; j++) {
      for (let i = 0; i < GRID; i++) {
        const x = Math.floor(((i + 0.5) / GRID) * w);
        const y = Math.floor(((j + 0.5) / GRID) * h);
        gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, this.one);
        this.pixels.set(this.one, (j * GRID + i) * 4);
      }
    }
    const a = averagePixel(this.pixels);
    this.average =
      `rgb(${a.r.toFixed(1)}, ${a.g.toFixed(1)}, ${a.b.toFixed(1)})  luma ${a.luma.toFixed(1)}` +
      `  black ${(a.black * 100).toFixed(0)}%`;
  }

  private draw(): void {
    const three = this.renderer;
    const gl = three.getContext();
    const info = three.extensions.get('WEBGL_debug_renderer_info') as {
      UNMASKED_RENDERER_WEBGL: number;
      UNMASKED_VENDOR_WEBGL: number;
    } | null;
    const param = (p: number | undefined) => (p === undefined ? '?' : String(gl.getParameter(p)));
    const caps = readGlCaps(three);
    const highp = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT);
    const formats = [...chosenFormats].map(([k, v]) => `${k}=${v}`).join('  ');
    const exts = KEY_EXTENSIONS.map((e) => `${three.extensions.has(e) ? '+' : '-'}${e}`);
    const flags = activeKillFlags(this.flags);
    const c = (x: Counter) => (x.count ? `${x.count} (${x.last})` : '0');
    this.el.textContent = [
      `debug=gl  ${flags.length ? `kill: ${flags.join(',')}` : 'no kill flags'}`,
      `renderer: ${param(info?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER)}`,
      `vendor: ${param(info?.UNMASKED_VENDOR_WEBGL ?? gl.VENDOR)}  ${param(gl.VERSION)}`,
      `ext: ${exts.join(' ')}`,
      `maxSamples ${caps.maxSamples}  maxTex ${param(gl.MAX_TEXTURE_SIZE)}  frag highp ${highp?.precision ?? 0}`,
      `preset ${this.level()}  dpr ${devicePixelRatio}  canvas ${gl.drawingBufferWidth}×${gl.drawingBufferHeight}`,
      `formats: ${formats || '—'}`,
      `frames ${this.frames}  GL errors ${c(this.glErrors)}  shader errors ${c(this.shaderErrors)}`,
      `console warn ${c(this.warnings)}`,
      `console error ${c(this.errors)}`,
      `avg pixel ${this.average}`,
    ].join('\n');
  }

  dispose(): void {
    for (const undo of this.restore.splice(0)) undo();
    this.el.remove();
  }
}
