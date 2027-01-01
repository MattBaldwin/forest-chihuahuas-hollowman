/**
 * A creature that starts to run at someone screams (#492): the enemy's `sounds.rush`, from its own
 * mouth all the way, so it grows as it comes. The sim decides who screams and when
 * (`RUSH_STARTED`, `RUSH_HUSHED`); this plays it, no take twice running, each creature at a pitch
 * of its own, and breaks it off when the creature is staggered, goes down or is gone.
 */
import { EnemyType, type ContentRegistry, type EnemyDef, type SoundDef } from '@fch/content';
import type { EntityId, SimEvent } from '@fch/protocol';
import type { ClientGameState } from '../state/game-store';
import type { AudioEngine } from './engine';
import { dbToGain, occlusion, type Occlusion } from './mix';
import { pickVariation } from './variation';
import { buildChain, setParam, type Chain } from './voices';

/** How high its mouth is, metres. */
const MOUTH = 1.5;
/** At most this many at once, whatever is asked for. */
const VOICES = 3;
/** Each creature's own pitch: this far up or down at most, as a share. */
const OWN_PITCH = 0.06;
/** Broken off, it is silent within this long; an answer trails off over that long, seconds. */
const BREAKS_OFF = 0.06;
const TRAILS_OFF = 0.25;
/** A recording that comes later than this is not played any more: it would come out of a run. */
const TOO_LATE = 0.5;
/** What is left of the forest and the music in the hush before it. */
const HUSHED = 0.2;
/** Smoothing of where it is, and of how it sounds from there, seconds. */
const FOLLOWS = 0.05;

interface Voice {
  entityId: EntityId;
  def: SoundDef;
  at: { x: number; y: number; z: number };
  gain: number;
  /** It ends after this long (Infinity: with its recording). */
  seconds: number;
  since: number;
  rate: number;
  asset: string;
  chain: Chain | null;
  source: AudioBufferSourceNode | null;
  over: boolean;
}

/** -1 to 1, the same for the same creature every time. */
const own = (id: EntityId) => ((id * 0.618034) % 1) * 2 - 1;

export class RushScreams {
  private readonly rushes = new Map<string, { def: SoundDef; answer: EnemyDef['sounds'] }>();
  private readonly voices: Voice[] = [];
  private last = -1;
  private held = false;
  /** From where it is heard. */
  private readonly ear = { x: 0, y: 0, z: 0 };
  private readonly occ: Occlusion = { cutoff: 20000, gain: 1 };
  private readonly engine: AudioEngine;
  private readonly random: () => number;

  constructor(
    engine: AudioEngine,
    content: ContentRegistry,
    sound: (id: string) => SoundDef,
    random: () => number,
  ) {
    this.engine = engine;
    this.random = random;
    for (const enemy of content.all(EnemyType))
      if (enemy.sounds.rush)
        this.rushes.set(enemy.id, { def: sound(enemy.sounds.rush), answer: enemy.sounds });
  }

  /** Every recording it may need: they are to be here before the first rush. */
  get recordings(): string[] {
    const all = [...this.rushes.values()].flatMap((r) => r.def.variations.map((v) => v.asset));
    return [...new Set(all)];
  }

  /** How many scream now. */
  get sounding(): number {
    return this.voices.length;
  }

  hear(e: SimEvent, me: EntityId | null): void {
    if (e.type === 'RUSH_STARTED') this.start(e);
    else if (e.type === 'RUSH_HUSHED') {
      if (e.entityId === me) this.engine.hush(HUSHED, e.seconds);
    } else if (e.type === 'ENTITY_DEFEATED' || e.type === 'ENTITY_STAGGERED')
      for (const v of this.voices) if (v.entityId === e.entityId) this.breakOff(v);
  }

  private start(e: Extract<SimEvent, { type: 'RUSH_STARTED' }>): void {
    const rush = this.rushes.get(e.enemyId);
    if (!rush || this.voices.length >= VOICES) return;
    const { def, answer } = rush;
    this.last = pickVariation(def.variations, this.last, this.random);
    const take = def.variations[this.last]!;
    const { gainDb, seconds } = answer.rushAnswer;
    const voice: Voice = {
      entityId: e.entityId,
      def,
      at: { x: e.position.x, y: MOUTH, z: e.position.z },
      gain: dbToGain(def.gainDb + take.gainDb + (e.answer ? gainDb : 0)),
      seconds: e.answer ? seconds : Infinity,
      since: 0,
      rate:
        (def.rate ?? 1) *
        (1 + OWN_PITCH * own(e.entityId)) *
        (1 + (this.random() * 2 - 1) * def.pitchJitter),
      asset: take.asset,
      chain: null,
      source: null,
      over: false,
    };
    this.voices.push(voice);
    this.engine.acquire(take.asset).then(
      (buffer) => this.sing(voice, buffer),
      () => this.drop(voice),
    );
  }

  private sing(v: Voice, buffer: AudioBuffer): void {
    const ctx = this.engine.context;
    const bus = this.engine.bus(v.def.bus);
    const away = this.hearFrom(v);
    if (
      v.over ||
      !ctx ||
      !bus ||
      v.since > TOO_LATE ||
      away > (v.def.spatial?.maxDistance ?? Infinity)
    ) {
      this.engine.release(v.asset);
      this.drop(v);
      return;
    }
    const chain = buildChain(ctx, v.def, bus);
    v.chain = chain;
    chain.level.gain.value = v.gain * this.occ.gain;
    if (chain.filter) chain.filter.frequency.value = this.occ.cutoff;
    if (chain.panner) {
      chain.panner.positionX.value = v.at.x;
      chain.panner.positionY.value = v.at.y;
      chain.panner.positionZ.value = v.at.z;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = this.held ? 0 : v.rate;
    source.connect(chain.level);
    source.onended = () => {
      source.disconnect();
      chain.level.disconnect();
      chain.filter?.disconnect();
      chain.panner?.disconnect();
      this.engine.release(v.asset);
      this.drop(v);
    };
    source.start();
    v.source = source;
  }

  /** How the trees between muffle it (`occ`), and how far off it is. */
  private hearFrom({ at }: Voice): number {
    const away = Math.hypot(at.x - this.ear.x, at.y - this.ear.y, at.z - this.ear.z);
    occlusion(away, 0, this.occ);
    return away;
  }

  private drop(v: Voice): void {
    const i = this.voices.indexOf(v);
    if (i >= 0) this.voices.splice(i, 1);
  }

  /** Silent over `seconds`, and then gone. */
  private breakOff(v: Voice, seconds = BREAKS_OFF): void {
    if (v.over) return;
    v.over = true;
    const ctx = this.engine.context;
    if (!v.source || !v.chain || !ctx) return;
    const now = ctx.currentTime;
    const gain = v.chain.level.gain;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    gain.linearRampToValueAtTime(0, now + seconds);
    v.source.stop(now + seconds);
  }

  /** Per frame: each where its creature is now, heard from (`lx`, `ly`, `lz`). */
  update(dt: number, state: ClientGameState, lx: number, ly: number, lz: number): void {
    this.ear.x = lx;
    this.ear.y = ly;
    this.ear.z = lz;
    if (this.voices.length === 0 && !this.held) return;
    const ctx = this.engine.context;
    if (!ctx) return;
    const now = ctx.currentTime;
    // (The game paused, they hold their breath with it.)
    if (this.held !== state.paused) {
      this.held = state.paused;
      for (const v of this.voices)
        v.source?.playbackRate.setValueAtTime(this.held ? 0 : v.rate, now);
    }
    if (this.held) return;
    for (let i = this.voices.length - 1; i >= 0; i--) {
      const v = this.voices[i]!;
      v.since += dt;
      if (v.over) continue;
      const entity = state.entities[v.entityId];
      if (!entity) {
        this.breakOff(v);
        continue;
      }
      if (entity.transform) {
        v.at.x = entity.transform.x;
        v.at.y = entity.transform.y + MOUTH;
        v.at.z = entity.transform.z;
      }
      if (!v.chain) continue;
      if (v.since >= v.seconds - TRAILS_OFF) {
        this.breakOff(v, TRAILS_OFF);
        continue;
      }
      this.hearFrom(v);
      const { level, filter, panner } = v.chain;
      setParam(level.gain, v.gain * this.occ.gain, now, FOLLOWS);
      if (filter) setParam(filter.frequency, this.occ.cutoff, now, FOLLOWS);
      if (panner) {
        setParam(panner.positionX, v.at.x, now, FOLLOWS);
        setParam(panner.positionY, v.at.y, now, FOLLOWS);
        setParam(panner.positionZ, v.at.z, now, FOLLOWS);
      }
    }
  }

  dispose(): void {
    for (const v of [...this.voices]) this.breakOff(v, 0);
  }
}
