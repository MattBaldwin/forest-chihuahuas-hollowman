/**
 * A creature that starts to run at someone screams (#492): the enemy's `sounds.rush`, from its own
 * mouth all the way, so it grows as it comes. The sim decides who screams and when
 * (`RUSH_STARTED`, `RUSH_HUSHED`); this plays it, no take twice running, each creature at a pitch
 * of its own, and breaks it off when the creature is staggered, goes down or is gone.
 *
 * It rises until it is cut off, and that cut belongs to the blow (the owner's choice): a take is at
 * least as long as the run ahead, a short run comes into it later, and on the way it keeps pace with
 * what is left of the run.
 */
import { EnemyType, type ContentRegistry, type EnemyDef, type SoundDef } from '@fch/content';
import type { EntityId, SimEvent } from '@fch/protocol';
import type { ClientGameState } from '../state/game-store';
import type { AudioEngine } from './engine';
import { dbToGain, occlusion, type Occlusion } from './mix';
import { buildChain, setParam, type Chain } from './voices';

/** How high its mouth is, metres. */
const MOUTH = 1.5;
/** At most this many at once, whatever is asked for. */
const VOICES = 3;
/** Each creature's own pitch: this far up or down at most, as a share. */
const OWN_PITCH = 0.06;
/** Broken off, it is silent within this long, seconds. */
const BREAKS_OFF = 0.06;
/** A recording that comes later than this is not played any more: it would come out of a run. */
const TOO_LATE = 0.5;
/** What is left of a recording after the cut: its echo (s, as in `tools/audio-library`). */
export const ECHO = 0.35;
/** It strikes from this near (m), and the cut comes this long after it has come so near (s). */
const STRIKES_FROM = 1.3;
const THEN_CUT = 0.45;
/** Once the blow is under way the cut comes this long before it lands, s. */
const BEFORE_IT_LANDS = 0.12;
/** To keep pace with the run it goes this much slower or faster at most. */
const SLOWEST = 0.85;
const FASTEST = 1.15;
/** One that begins in the middle of its recording comes in over this long, s. */
const COMES_IN = 0.012;
/** What is left of the forest and the music in the hush before it. */
const HUSHED = 0.2;
/** Smoothing of where it is, and of how it sounds from there, seconds. */
const FOLLOWS = 0.05;

interface Voice {
  entityId: EntityId;
  def: SoundDef;
  at: { x: number; y: number; z: number };
  gain: number;
  /** Who it runs at; and the cut comes in this long, as far as one can tell (s). */
  targetId: EntityId | null;
  due: number;
  /** An answer, or a blow under way: `due` only runs down. */
  fixed: boolean;
  speed: number;
  since: number;
  /** How far into its recording it is, s. */
  sung: number;
  rate: number;
  pace: number;
  asset: string;
  chain: Chain | null;
  source: AudioBufferSourceNode | null;
  over: boolean;
}

/** -1 to 1, the same for the same creature every time. */
const own = (id: EntityId) => ((id * 0.618034) % 1) * 2 - 1;

/** How long until the cut of one that runs from `at` at `targetId`, s (`unknown`: they are not seen). */
function ahead(
  at: { x: number; z: number },
  targetId: EntityId | null,
  entities: ClientGameState['entities'],
  speed: number,
  unknown = 2,
): number {
  const target = targetId === null ? undefined : entities[targetId]?.transform;
  if (!target) return unknown;
  const away = Math.hypot(target.x - at.x, target.z - at.z) - STRIKES_FROM;
  return Math.max(0, away) / speed + THEN_CUT;
}

export class RushScreams {
  private readonly rushes = new Map<string, { def: SoundDef; enemy: EnemyDef }>();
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
      if (enemy.sounds.rush) this.rushes.set(enemy.id, { def: sound(enemy.sounds.rush), enemy });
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

  hear(e: SimEvent, { localEntityId: me, entities }: ClientGameState): void {
    if (e.type === 'RUSH_STARTED') this.start(e, entities);
    else if (e.type === 'RUSH_HUSHED') {
      if (e.entityId === me) this.engine.hush(HUSHED, e.seconds);
    } else if (e.type === 'ENTITY_DEFEATED' || e.type === 'ENTITY_STAGGERED') {
      for (const v of this.voices) if (v.entityId === e.entityId) this.breakOff(v);
    } else if (e.type === 'ENTITY_DAMAGED') {
      // (Its blow has landed: nothing of it is left then.)
      for (const v of this.voices) if (v.entityId === e.sourceId) this.breakOff(v);
    } else if (e.type === 'ATTACK_STARTED')
      for (const v of this.voices)
        if (v.entityId === e.entityId && !v.fixed) {
          v.due = Math.max(0.05, e.windupMs / 1000 - BEFORE_IT_LANDS);
          v.fixed = true;
        }
  }

  private start(
    e: Extract<SimEvent, { type: 'RUSH_STARTED' }>,
    entities: ClientGameState['entities'],
  ): void {
    const rush = this.rushes.get(e.enemyId);
    if (!rush) return;
    const sounding = this.voices.filter((v) => !v.over);
    if (sounding.length >= VOICES) {
      if (e.answer) return;
      // One that leads is always heard: the oldest makes room for it.
      this.breakOff(sounding[0]!);
    }
    const { def, enemy } = rush;
    const { gainDb, seconds } = enemy.sounds.rushAnswer;
    const at = { x: e.position.x, y: MOUTH, z: e.position.z };
    const speed = Math.max(1, enemy.runSpeed);
    const run = ahead(at, e.targetId, entities, speed) + enemy.runUpMs / 2000;
    const due = e.answer ? Math.min(run, seconds) : run;
    this.last = this.take(def, due);
    const take = def.variations[this.last]!;
    const voice: Voice = {
      entityId: e.entityId,
      def,
      at,
      gain: dbToGain(def.gainDb + take.gainDb + (e.answer ? gainDb : 0)),
      targetId: e.targetId,
      due,
      fixed: e.answer,
      speed,
      since: 0,
      sung: 0,
      rate:
        (def.rate ?? 1) *
        (1 + OWN_PITCH * own(e.entityId)) *
        (1 + (this.random() * 2 - 1) * def.pitchJitter),
      pace: 1,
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

  /** A take that lasts as long as the run ahead, or the two longest; never the last one again. */
  private take(def: SoundDef, due: number): number {
    const all = def.variations.map((v, i) => ({
      i,
      // (Not here yet: it is as good as any. A moment too short is no matter.)
      short: Math.max(
        0,
        due * SLOWEST - ((this.engine.seconds(v.asset) ?? Infinity) - ECHO) - 0.15,
      ),
    }));
    all.sort((a, b) => a.short - b.short);
    const long = all.filter((t, n) => n < 2 || t.short === 0).filter((t) => t.i !== this.last);
    const fit = long.length ? long : all;
    return fit[Math.min(fit.length - 1, Math.floor(this.random() * fit.length))]!.i;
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
    // (A short run comes into it later: what counts is how it ends.)
    const sings = buffer.duration - ECHO;
    v.sung = Math.max(0, sings - v.due * v.rate) || 0;
    if (v.sung > 0) {
      const { gain } = chain.level;
      gain.setValueAtTime(0, ctx.currentTime);
      gain.linearRampToValueAtTime(v.gain * this.occ.gain, ctx.currentTime + COMES_IN);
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
    source.start(0, v.sung);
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
        v.source?.playbackRate.setValueAtTime(this.held ? 0 : v.rate * v.pace, now);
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
      v.due = v.fixed ? v.due - dt : ahead(v.at, v.targetId, state.entities, v.speed, v.due - dt);
      if (!v.chain || !v.source?.buffer) continue;
      this.keepPace(v, v.source, dt, now);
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

  /** What is left of it is to last as long as what is left of the run. */
  private keepPace(v: Voice, source: AudioBufferSourceNode, dt: number, now: number): void {
    v.sung += dt * v.rate * v.pace;
    const left = source.buffer!.duration - ECHO - v.sung;
    if (left <= 0) return;
    const pace = left / v.rate / Math.max(0.05, v.due);
    v.pace = Math.min(FASTEST, Math.max(SLOWEST, pace));
    setParam(source.playbackRate, v.rate * v.pace, now, FOLLOWS);
  }

  dispose(): void {
    for (const v of [...this.voices]) this.breakOff(v, 0);
  }
}
