/**
 * Playing sounds (#75). A `LoopVoice` is one looping sound whose level the mixer steers every
 * frame (an ambience bed, a music stem, footsteps on a player); it starts its source only when
 * it becomes audible and stops it after a while silent. `playOneShot` fires a sound once and
 * cleans up after it. Positional sounds go through an HRTF `PannerNode` and a low-pass filter
 * (the occlusion approximation).
 *
 * Graph: source → level gain → [low-pass → HRTF panner] → bus.
 */
import type { SoundDef } from '@fch/content';
import { dbToGain } from './mix';
import { type AudioEngine, finite } from './engine';
import { pickVariation } from './variation';

/** Below this, a voice counts as silent. */
const SILENT = 0.0005;
/** Seconds a voice stays silent before its source is stopped and its recording released. */
const STOP_AFTER_SILENT = 8;
/** Smoothing time constant for level changes, seconds. */
const LEVEL_SMOOTHING = 0.12;
/** Smoothing for positions (entity positions arrive at the 20 Hz tick). */
const POSITION_SMOOTHING = 0.06;

/** Configure a panner for a sound's falloff: HRTF, inverse distance (physical). */
export function configurePanner(
  panner: PannerNode,
  spatial: NonNullable<SoundDef['spatial']>,
): void {
  panner.panningModel = 'HRTF';
  panner.distanceModel = 'inverse';
  panner.refDistance = spatial.refDistance;
  panner.maxDistance = spatial.maxDistance;
  panner.rolloffFactor = spatial.rolloff;
}

export function setParam(param: AudioParam, value: number, now: number, smoothing: number): void {
  if (!Number.isFinite(value) || Math.abs(param.value - value) < 1e-4) return;
  param.setTargetAtTime(value, now, smoothing);
}

export interface Chain {
  level: GainNode;
  filter: BiquadFilterNode | null;
  panner: PannerNode | null;
}

export function buildChain(ctx: BaseAudioContext, def: SoundDef, out: AudioNode): Chain {
  const level = ctx.createGain();
  level.gain.value = 0;
  if (!def.spatial) {
    level.connect(out);
    return { level, filter: null, panner: null };
  }
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 20000;
  filter.Q.value = 0.5;
  const panner = ctx.createPanner();
  configurePanner(panner, def.spatial);
  level.connect(filter);
  filter.connect(panner);
  panner.connect(out);
  return { level, filter, panner };
}

/** A looping sound steered by the mixer. */
export class LoopVoice {
  /** The level the mixer wants, linear (before the sound's own gain). */
  target = 0;
  private chain: Chain | null = null;
  private source: AudioBufferSourceNode | null = null;
  private asset: string | null = null;
  private loading = false;
  private silentFor = 0;
  private variation = -1;
  private readonly baseGain: number;
  private occlusionGain = 1;
  private cutoff = 20000;
  private x = 0;
  private y = 0;
  private z = 0;
  private placed = false;
  private disposed = false;
  private readonly engine: AudioEngine;
  readonly def: SoundDef;
  private readonly rate: number;
  private readonly randomStart: boolean;
  private readonly random: () => number;

  constructor(
    engine: AudioEngine,
    def: SoundDef,
    rate = 1,
    /** Start at a random point of the loop (beds and footsteps), or at its top (music). */
    randomStart = true,
    random: () => number = Math.random,
  ) {
    this.engine = engine;
    this.def = def;
    this.rate = rate * (def.rate ?? 1);
    this.randomStart = randomStart;
    this.random = random;
    this.baseGain = dbToGain(def.gainDb);
  }

  get playing(): boolean {
    return this.source !== null;
  }

  /** (Nowhere is no place to go: it stays where it was.) */
  setPosition(x: number, y: number, z: number): void {
    if (!finite(x, y, z)) return;
    this.x = x;
    this.y = y;
    this.z = z;
  }

  setOcclusion(cutoff: number, gain: number): void {
    this.cutoff = cutoff;
    this.occlusionGain = gain;
  }

  /** Per frame: start, steer or stop. Allocates only when a source starts or stops. */
  update(dt: number): void {
    if (this.disposed) return;
    const ctx = this.engine.context;
    if (!ctx || ctx.state !== 'running') return;
    const audible = this.target > SILENT;
    this.silentFor = audible ? 0 : this.silentFor + dt;
    if (audible && !this.source && !this.loading) this.start(ctx);
    if (!audible && this.source && this.silentFor > STOP_AFTER_SILENT) this.stop();
    const chain = this.chain;
    if (!chain || !this.source) return;
    const now = ctx.currentTime;
    const variationGain = this.variationGain();
    setParam(
      chain.level.gain,
      this.target * this.baseGain * variationGain * this.occlusionGain,
      now,
      LEVEL_SMOOTHING,
    );
    if (chain.filter) setParam(chain.filter.frequency, this.cutoff, now, LEVEL_SMOOTHING);
    const p = chain.panner;
    if (p) {
      if (!this.placed) {
        p.positionX.value = this.x;
        p.positionY.value = this.y;
        p.positionZ.value = this.z;
        this.placed = true;
      } else {
        setParam(p.positionX, this.x, now, POSITION_SMOOTHING);
        setParam(p.positionY, this.y, now, POSITION_SMOOTHING);
        setParam(p.positionZ, this.z, now, POSITION_SMOOTHING);
      }
    }
  }

  private variationGain(): number {
    const v = this.def.variations[this.variation];
    return v ? dbToGain(v.gainDb) : 1;
  }

  private start(ctx: AudioContext): void {
    const bus = this.engine.bus(this.def.bus);
    if (!bus) return;
    this.variation = pickVariation(this.def.variations, this.variation, this.random);
    const asset = this.def.variations[this.variation]!.asset;
    this.loading = true;
    this.engine.acquire(asset).then(
      (buffer) => {
        this.loading = false;
        if (this.disposed || this.target <= SILENT) {
          this.engine.release(asset);
          return;
        }
        this.chain ??= buildChain(ctx, this.def, bus);
        const source = ctx.createBufferSource();
        source.buffer = buffer;
        source.loop = true;
        const loopEnd = Math.min(this.def.loopSeconds ?? buffer.duration, buffer.duration);
        source.loopStart = 0;
        source.loopEnd = loopEnd;
        source.playbackRate.value = this.rate;
        source.connect(this.chain.level);
        source.start(0, this.randomStart ? this.random() * loopEnd : 0);
        this.source = source;
        this.asset = asset;
        this.placed = false;
      },
      () => {
        // Missing or undecodable: stay silent, and don't retry every frame.
        this.loading = false;
        this.disposed = true;
      },
    );
  }

  private stop(): void {
    const source = this.source;
    if (!source) return;
    try {
      source.stop();
    } catch {
      // Already stopped.
    }
    source.disconnect();
    this.source = null;
    if (this.chain) this.chain.level.gain.value = 0;
    if (this.asset) this.engine.release(this.asset);
    this.asset = null;
  }

  dispose(): void {
    this.stop();
    if (this.chain) {
      this.chain.level.disconnect();
      this.chain.filter?.disconnect();
      this.chain.panner?.disconnect();
    }
    this.chain = null;
    this.disposed = true;
  }
}

/** Remembers the last variation played per sound, so a pool never repeats back to back. */
const lastPlayed = new WeakMap<SoundDef, number>();

export interface OneShotOptions {
  /** World position for a positional sound. */
  x?: number;
  y?: number;
  z?: number;
  /** Linear gain on top of the sound's own. */
  gain?: number;
  /** Low-pass cutoff and gain from occlusion. */
  cutoff?: number;
  random?: () => number;
}

/** Play a sound once. Resolves when it has started (or failed to). */
export async function playOneShot(
  engine: AudioEngine,
  def: SoundDef,
  options: OneShotOptions = {},
): Promise<void> {
  const ctx = engine.context;
  const bus = engine.bus(def.bus);
  if (!ctx || !bus || ctx.state !== 'running') return;
  const { x = 0, y = 0, z = 0, gain = 1, cutoff } = options;
  if (!finite(x, y, z) || !finite(gain, cutoff ?? 0)) return;
  const random = options.random ?? Math.random;
  const index = pickVariation(def.variations, lastPlayed.get(def) ?? -1, random);
  lastPlayed.set(def, index);
  const variation = def.variations[index]!;
  let buffer: AudioBuffer;
  try {
    buffer = await engine.acquire(variation.asset);
  } catch {
    return;
  }
  const chain = buildChain(ctx, def, bus);
  const jitterDb = def.gainJitterDb > 0 ? (random() * 2 - 1) * def.gainJitterDb : 0;
  chain.level.gain.value = gain * dbToGain(def.gainDb + variation.gainDb + jitterDb);
  if (chain.filter && cutoff !== undefined) chain.filter.frequency.value = cutoff;
  if (chain.panner) {
    chain.panner.positionX.value = x;
    chain.panner.positionY.value = y;
    chain.panner.positionZ.value = z;
  }
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = (def.rate ?? 1) * (1 + (random() * 2 - 1) * def.pitchJitter);
  source.connect(chain.level);
  source.onended = () => {
    source.disconnect();
    chain.level.disconnect();
    chain.filter?.disconnect();
    chain.panner?.disconnect();
    engine.release(variation.asset);
  };
  source.start();
}
