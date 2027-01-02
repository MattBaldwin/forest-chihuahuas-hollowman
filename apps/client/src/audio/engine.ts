/**
 * The Web Audio engine (#75): one AudioContext, a mixer of buses (master → music, sfx,
 * ambience, vocal, ui) driven by the volume settings, the listener, and decoded recordings
 * loaded on demand from the audio asset bundle. Recordings are reference-counted: a decoded
 * 30 s stereo loop is ~11 MB of PCM, so a phone must not keep every one it ever played.
 */
import { AUDIO_BUSES, type AudioBus } from '@fch/content';
import { faderGain, volumeStore, type VolumeChannel, type Volumes } from './audio-settings';

/** Seconds a fader change takes to settle (no zipper noise). */
const FADER_SMOOTHING = 0.05;
/** A buffer nobody holds is kept this long, in case it is wanted again at once. */
const RELEASE_GRACE_MS = 15_000;

/** Music and ambience give way to what matters for a moment (#487). */
const GIVES_WAY: readonly AudioBus[] = ['MUSIC', 'AMBIENCE'];

/** How soon a hush has fallen, and how soon after it all is back, seconds. */
const HUSHES = 0.12;
const COMES_BACK = 0.27;

/**
 * The mix as it is up to `KNEE`, rounded off above it towards `CEILING` (#487): several blows in one
 * picture never clip. The curve covers ±`SPAN`; a shaper reads it between -1 and 1.
 */
const KNEE = 0.8;
const CEILING = 0.95;
const SPAN = 8;

/**
 * Web Audio throws at a number that is not finite, and what throws in a frame ends it: the picture went
 * black (#310). Such a sound is left out.
 */
export const finite = (a: number, b: number, c = 0): boolean =>
  Number.isFinite(a) && Number.isFinite(b) && Number.isFinite(c);

export function guardCurve(points = 8193): Float32Array<ArrayBuffer> {
  return Float32Array.from({ length: points }, (_, i) => {
    const x = ((i / (points - 1)) * 2 - 1) * SPAN;
    const over = Math.abs(x) - KNEE;
    if (over <= 0) return x;
    return Math.sign(x) * (KNEE + (CEILING - KNEE) * Math.tanh(over / (CEILING - KNEE)));
  });
}

export interface AudioEngineOptions {
  /** URL of an asset ref (`ambience/autumn-night`, `...aac`), or null if it is unknown. */
  resolveUrl(ref: string): string | null;
  /** Creates the context; the default is the browser's. */
  createContext?: () => AudioContext;
  /** Whether Ogg Opus decodes here; the default asks the browser. */
  oggOpus?: boolean;
  fetchBytes?: (url: string) => Promise<ArrayBuffer>;
}

interface BufferSlot {
  promise: Promise<AudioBuffer>;
  /** Loaded and decoded. */
  ready: boolean;
  /** How long it is, once it is here. */
  seconds?: number;
  refs: number;
  timer: ReturnType<typeof setTimeout> | null;
}

/** Whether this browser plays Ogg Opus (iOS Safari before 18.4 does not: it gets AAC). */
export function canPlayOggOpus(): boolean {
  try {
    if (typeof document === 'undefined') return false;
    return document.createElement('audio').canPlayType('audio/ogg; codecs="opus"') !== '';
  } catch {
    return false;
  }
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private readonly busNodes = new Map<VolumeChannel, GainNode>();
  private way: GainNode | null = null;
  private readonly buffers = new Map<string, BufferSlot>();
  private readonly options: AudioEngineOptions;
  private oggOpus: boolean;
  private unsubscribe: (() => void) | null = null;

  constructor(options: AudioEngineOptions) {
    this.options = options;
    this.oggOpus = options.oggOpus ?? canPlayOggOpus();
  }

  /** The context, or null until the first user gesture created it (see `unlock.ts`). */
  get context(): AudioContext | null {
    return this.ctx;
  }

  /** True once the context runs (unlocked, and not suspended by the OS). */
  get running(): boolean {
    return this.ctx?.state === 'running';
  }

  /** Create the context and mixer if they don't exist yet. Call from a user gesture. */
  ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx;
    try {
      this.ctx = this.options.createContext
        ? this.options.createContext()
        : new AudioContext({ latencyHint: 'interactive' });
    } catch {
      return null;
    }
    const ctx = this.ctx;
    const master = ctx.createGain();
    const into = ctx.createGain();
    into.gain.value = 1 / SPAN;
    const guard = ctx.createWaveShaper();
    guard.curve = guardCurve();
    master.connect(into);
    into.connect(guard);
    guard.connect(ctx.destination);
    this.way = ctx.createGain();
    this.way.connect(master);
    this.busNodes.set('MASTER', master);
    for (const bus of AUDIO_BUSES) {
      const node = ctx.createGain();
      node.connect(GIVES_WAY.includes(bus) ? this.way : master);
      this.busNodes.set(bus, node);
    }
    this.applyVolumes(volumeStore.getState(), true);
    this.unsubscribe = volumeStore.subscribe((v) => this.applyVolumes(v, false));
    return ctx;
  }

  /** Music and ambience go down to `to` of their level at once, and come back over `seconds`. */
  duck(to: number, seconds: number): void {
    const gain = this.way?.gain;
    if (!gain || !this.ctx || !finite(to, seconds)) return;
    const now = this.ctx.currentTime;
    const from = Math.min(gain.value, to);
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(from, now);
    gain.linearRampToValueAtTime(1, now + seconds);
  }

  /** Music and ambience fall to `to` of their level and stay there, back again after `seconds` (#492). */
  hush(to: number, seconds: number): void {
    const gain = this.way?.gain;
    if (!gain || !this.ctx || !finite(to, seconds)) return;
    const now = this.ctx.currentTime;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    gain.linearRampToValueAtTime(to, now + Math.min(HUSHES, seconds / 2));
    gain.setValueAtTime(to, now + seconds);
    gain.linearRampToValueAtTime(1, now + seconds + COMES_BACK);
  }

  /** The node a sound on `bus` connects to (null before the context exists). */
  bus(bus: AudioBus): GainNode | null {
    return this.busNodes.get(bus) ?? null;
  }

  /** The gain a bus's fader gives right now (master included), for tests and debugging. */
  busGain(channel: VolumeChannel): number {
    return this.busNodes.get(channel)?.gain.value ?? 0;
  }

  private applyVolumes(v: Volumes, snap: boolean): void {
    const ctx = this.ctx;
    if (!ctx) return;
    for (const [channel, node] of this.busNodes) {
      const g = faderGain(v[channel]);
      if (snap) node.gain.value = g;
      else node.gain.setTargetAtTime(g, ctx.currentTime, FADER_SMOOTHING);
    }
  }

  /**
   * Place the listener (the camera): position, forward and up. Allocation-free; called every
   * frame.
   */
  setListener(
    px: number,
    py: number,
    pz: number,
    fx: number,
    fy: number,
    fz: number,
    ux: number,
    uy: number,
    uz: number,
  ): void {
    const l = this.ctx?.listener;
    if (!l || !finite(px, py, pz) || !finite(fx, fy, fz) || !finite(ux, uy, uz)) return;
    if (l.positionX) {
      l.positionX.value = px;
      l.positionY.value = py;
      l.positionZ.value = pz;
      l.forwardX.value = fx;
      l.forwardY.value = fy;
      l.forwardZ.value = fz;
      l.upX.value = ux;
      l.upY.value = uy;
      l.upZ.value = uz;
    } else {
      // Older WebKit has only the deprecated setters.
      l.setPosition(px, py, pz);
      l.setOrientation(fx, fy, fz, ux, uy, uz);
    }
  }

  /** The decoded recording for an asset ref; take a reference, and `release` it when done. */
  acquire(ref: string): Promise<AudioBuffer> {
    const slot = this.buffers.get(ref);
    if (slot) {
      slot.refs++;
      if (slot.timer) {
        clearTimeout(slot.timer);
        slot.timer = null;
      }
      return slot.promise;
    }
    const fresh: BufferSlot = { refs: 1, timer: null, ready: false, promise: this.load(ref) };
    fresh.promise.then(
      (buffer) => {
        fresh.ready = true;
        fresh.seconds = buffer.duration;
      },
      () => this.buffers.delete(ref),
    );
    this.buffers.set(ref, fresh);
    return fresh.promise;
  }

  /** How long a recording is, if it is here (s). */
  seconds(ref: string): number | null {
    return this.buffers.get(ref)?.seconds ?? null;
  }

  /** Whether a recording would sound at once. */
  ready(ref: string): boolean {
    return this.buffers.get(ref)?.ready === true;
  }

  release(ref: string): void {
    const slot = this.buffers.get(ref);
    if (!slot || --slot.refs > 0) return;
    slot.timer = setTimeout(() => {
      if (slot.refs <= 0) this.buffers.delete(ref);
    }, RELEASE_GRACE_MS);
  }

  /** Decoded recordings held right now (tests, debugging). */
  get bufferCount(): number {
    return this.buffers.size;
  }

  private async load(ref: string): Promise<AudioBuffer> {
    const ctx = this.ctx;
    if (!ctx) throw new Error('No audio context yet');
    const order = this.oggOpus ? [ref, `${ref}.aac`] : [`${ref}.aac`, ref];
    let lastError: unknown = new Error(`No audio file for "${ref}"`);
    for (const candidate of order) {
      const url = this.options.resolveUrl(candidate);
      if (!url) continue;
      try {
        const bytes = await (this.options.fetchBytes ?? fetchBytes)(url);
        const buffer = await ctx.decodeAudioData(bytes);
        return buffer;
      } catch (error) {
        lastError = error;
        // Ogg Opus that claimed support but will not decode (some WebKit builds): AAC from now on.
        if (candidate === ref && this.oggOpus) this.oggOpus = false;
      }
    }
    throw lastError;
  }

  dispose(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
    for (const slot of this.buffers.values()) if (slot.timer) clearTimeout(slot.timer);
    this.buffers.clear();
    void this.ctx?.close().catch(() => {});
    this.ctx = null;
    this.way = null;
    this.busNodes.clear();
  }
}

async function fetchBytes(url: string): Promise<ArrayBuffer> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.arrayBuffer();
}
