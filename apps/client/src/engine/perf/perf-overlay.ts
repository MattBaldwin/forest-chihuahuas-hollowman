import { FpsCounter, STATS_TOGGLE_KEY } from '../stats';
import { FRAME_BUDGETS, GLOBAL_BUDGETS, budgetState, fpsState, type BudgetState } from './budgets';
import type { Picture } from '../renderer';
import type { FrameSample, PerfMonitor } from './perf-monitor';
import type { QualityLevel } from '../quality';

/**
 * The bottom counter's box, CSS px: its lift above the safe area (the iPhone's home bar) and its
 * height. Lower than a bottom-edge marker's clear space reaches (`BOTTOM_EDGE_CLEAR`), so markers
 * keep their bottom edge with the counter on (#393 review).
 */
export const COUNTER_LIFT = 1;
export const COUNTER_HEIGHT = 14;
/**
 * The bottom counter's stacking order: over the game, under the markers' layer (z-index 5). A
 * bottom-edge marker's arrow reaches lower than its clear space, into the counter's box, and the
 * arrow is the part that says which way (#393 review): it is drawn over the counter, not under.
 */
export const COUNTER_Z = 4;

const COLORS: Record<BudgetState, string> = { ok: '#9fd39a', warn: '#ffd27a', over: '#ff7b6b' };
const MB = 1024 * 1024;

/** Smooths noisy per-frame times for display (exponential moving average). */
class Smoothed {
  private v: number | null = null;
  private readonly k: number;
  constructor(k = 0.1) {
    this.k = k;
  }
  push(x: number): number {
    this.v = this.v === null ? x : this.v + (x - this.v) * this.k;
    return this.v;
  }
}

function fmtCount(n: number): string {
  if (n >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (n >= 1e4) return `${Math.round(n / 1e3)}k`;
  return String(Math.round(n));
}

/** Text in a state's colour, as HTML (numbers only, so nothing to escape). */
function coloured(text: string, state: BudgetState): string {
  return `<span style="color:${COLORS[state]}">${text}</span>`;
}

/** One value coloured against its budget, as HTML (numbers only, so nothing to escape). */
function judged(text: string, value: number, budget: number): string {
  return `<span style="color:${COLORS[budgetState(value, budget)]}">${text}</span>`;
}

/**
 * Lines of the overlay for one frame sample (pure, unit tested). Times are smoothed by the
 * caller; counters are exact.
 */
export function overlayLines(
  s: FrameSample,
  level: QualityLevel,
  smooth: { fps: number; frameMs: number; cpu: FrameSample['cpu']; gpuMs: number | null },
  label = '',
  picture?: Picture,
): string[] {
  const b = FRAME_BUDGETS[level];
  const cpu = smooth.cpu;
  const mem = s.gpuMemory;
  const lines = [
    `${judged(`${smooth.fps.toFixed(0)} fps · ${smooth.frameMs.toFixed(1)} ms`, smooth.frameMs, b.frameMs)} <span style="opacity:.6">/ ${b.frameMs.toFixed(1)}</span>`,
    `CPU ${judged(`sim ${cpu.sim.toFixed(2)}`, cpu.sim, b.cpu.sim)} · ${judged(`scene ${cpu.scene.toFixed(2)}`, cpu.scene, b.cpu.scene)} · ${judged(`render ${cpu.render.toFixed(2)}`, cpu.render, b.cpu.render)} · ${judged(`ui ${cpu.ui.toFixed(2)}`, cpu.ui, b.cpu.ui)}`,
    `GPU ${smooth.gpuMs === null ? 'n/a' : judged(`${smooth.gpuMs.toFixed(2)} ms`, smooth.gpuMs, b.frameMs)}`,
    `${judged(`${s.drawCalls} draws`, s.drawCalls, b.drawCalls)} / ${b.drawCalls} · ${judged(`${fmtCount(s.triangles)} tris`, s.triangles, b.triangles)} / ${fmtCount(b.triangles)}`,
    `${judged(`${s.programs} programs`, s.programs, b.programs)} / ${b.programs} · ${judged(`${s.shadowLights} shadow lights`, s.shadowLights, b.shadowLights + (b.localFlashlightShadow ? 1 : 0) + 0.5)}`,
    `${s.textures} textures · ${s.geometries} geometries · ${
      mem
        ? `${judged(`${(mem.totalBytes / MB).toFixed(0)} MB`, mem.totalBytes, b.textureBytes)} / ${b.textureBytes / MB} MB GPU`
        : 'GPU mem: open with ?stats=1'
    }`,
    `heap ${s.heapBytes === null ? 'n/a' : `${(s.heapBytes / MB).toFixed(0)} MB`} · net ↓ ${judged(
      `${(s.net.downBytesPerSecond / 1024).toFixed(1)}`,
      s.net.downBytesPerSecond,
      GLOBAL_BUDGETS.networkDownBytesPerSecond,
    )} ↑ ${judged(
      `${(s.net.upBytesPerSecond / 1024).toFixed(1)}`,
      s.net.upBytesPerSecond,
      GLOBAL_BUDGETS.networkUpBytesPerSecond,
    )} KB/s`,
  ];
  if (s.simTick) {
    const t = s.simTick;
    const top = [...t.systems]
      .sort((a, c) => c.mean - a.mean)
      .slice(0, 3)
      .map((x) => `${x.name} ${x.mean.toFixed(2)}`)
      .join(' · ');
    lines.push(
      `tick ${judged(`${t.mean.toFixed(2)} ms`, t.mean, GLOBAL_BUDGETS.serverTickMs)} p95 ${t.p95.toFixed(2)} · ${top}`,
    );
  }
  if (picture)
    lines.push(
      `picture ${picture.width}×${picture.height} · scale ${picture.scale.toFixed(2)} · ${(picture.screen * 100).toFixed(0)}% of the screen's pixels`,
      `edges ${picture.formats} (most ×${picture.mostSamples || '?'})`,
    );
  lines.push(`<span style="opacity:.6">${level}${label ? ` · ${label}` : ''}</span>`);
  return lines;
}

/**
 * The F3 / `?stats=1` overlay (#156): frame time split by part, GPU time, whole-frame counters,
 * GPU memory, heap, network and the sim's tick, each coloured against the active preset's
 * budget (green within, amber above 85%, red over). The DOM is refreshed four times a second.
 */
export class PerfOverlay {
  private readonly el: HTMLDivElement;
  private readonly fps = new FpsCounter();
  private readonly frameMs = new Smoothed();
  private readonly cpu = {
    sim: new Smoothed(),
    scene: new Smoothed(),
    render: new Smoothed(),
    ui: new Smoothed(),
    total: new Smoothed(),
  };
  private readonly gpu = new Smoothed();
  private visible = false;
  /** On a touch screen it starts as one short line, clear of the game's own controls (#315). */
  private small: boolean;
  private sinceDraw = 0;

  private readonly monitor: PerfMonitor;

  constructor(
    parent: HTMLElement,
    monitor: PerfMonitor,
    visible = false,
    small?: boolean,
    /** Playable build 1 (#393): the one line sits at the bottom centre, clear of the vitals. */
    bottom = false,
  ) {
    this.monitor = monitor;
    this.el = parent.ownerDocument.createElement('div');
    this.el.setAttribute('data-testid', 'stats-overlay');
    this.el.style.cssText =
      'position:fixed;top:8px;left:8px;z-index:1000;padding:4px 8px;font:12px/1.45 ui-monospace,monospace;color:#cfe3c4;background:rgba(0,0,0,.66);border-radius:4px;pointer-events:auto;touch-action:manipulation;user-select:none;-webkit-user-select:none;white-space:pre;max-width:calc(100vw - 16px);overflow:hidden';
    this.small =
      small ?? parent.ownerDocument.defaultView?.matchMedia?.('(pointer: coarse)').matches ?? false;
    if (bottom) {
      Object.assign(this.el.style, {
        top: 'auto',
        left: '50%',
        bottom: `calc(env(safe-area-inset-bottom, 0px) + ${COUNTER_LIFT}px)`,
        transform: 'translateX(-50%)',
        boxSizing: 'border-box',
        height: `${COUNTER_HEIGHT}px`,
        padding: '0 6px',
        font: `11px/${COUNTER_HEIGHT}px ui-monospace,monospace`,
        background: 'rgba(0,0,0,.45)',
        zIndex: String(COUNTER_Z),
      });
      // Markers on the bottom edge keep clear of it while it shows (#393 review: it hid the
      // arrow of a bottom-edge marker), as they do of the HUD's cards. It is low and short
      // enough (`COUNTER_LIFT`, `COUNTER_HEIGHT`) that it never takes their place: a preview
      // aid, it must not change where the game's markers go (#393 review, (b)).
      this.el.dataset.keepClear = '';
    }
    this.el.addEventListener('pointerdown', this.onTap);
    parent.append(this.el);
    this.toggle(visible);
    parent.ownerDocument.addEventListener('keydown', this.onKey);
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (e.code === STATS_TOGGLE_KEY) {
      e.preventDefault();
      this.toggle();
    }
  };

  /** A tap opens or closes the full readout, and never reaches the game behind it. */
  private readonly onTap = (e: Event): void => {
    e.stopPropagation();
    this.small = !this.small;
    this.sinceDraw = Infinity;
  };

  toggle(force?: boolean): void {
    this.visible = force ?? !this.visible;
    this.el.style.display = this.visible ? 'block' : 'none';
    // The monitor measures only while someone is looking (or the benchmark runs).
    this.monitor.setActive('overlay', this.visible);
  }

  get isVisible(): boolean {
    return this.visible;
  }

  /** Feed the last frame's sample (every frame while visible, so the smoothing stays current). */
  update(
    sample: FrameSample | null,
    level: QualityLevel,
    label = '',
    picture?: () => Picture,
  ): void {
    if (!sample || !this.visible) return;
    const fps = this.fps.frame(sample.frameMs / 1000);
    const smooth = {
      fps,
      frameMs: this.frameMs.push(sample.frameMs),
      cpu: {
        sim: this.cpu.sim.push(sample.cpu.sim),
        scene: this.cpu.scene.push(sample.cpu.scene),
        render: this.cpu.render.push(sample.cpu.render),
        ui: this.cpu.ui.push(sample.cpu.ui),
        total: this.cpu.total.push(sample.cpu.total),
      },
      gpuMs: sample.gpuMs === null ? null : this.gpu.push(sample.gpuMs),
    };
    this.sinceDraw += sample.frameMs;
    if (this.sinceDraw < 250) return;
    this.sinceDraw = 0;
    const drawn = picture?.();
    const share = drawn ? ` · scale ${drawn.scale.toFixed(2)}` : '';
    this.el.innerHTML = this.small
      ? `${coloured(`${fps.toFixed(0)} fps`, fpsState(fps, FRAME_BUDGETS[level].frameMs))} ${level}${share}`
      : overlayLines(sample, level, smooth, label, drawn).join('\n');
  }

  dispose(): void {
    this.el.ownerDocument.removeEventListener('keydown', this.onKey);
    this.el.remove();
    this.monitor.setActive('overlay', false);
  }
}
