/**
 * The game's audio bridge (#75): reads what the client already knows (the camera, the phase,
 * the zone ring under the listener, entities and public sim events) and steers the engine's
 * voices. It decides nothing about the game. Per frame it only sets numbers on preallocated
 * voices: nothing is allocated unless a sound starts or stops.
 */
import {
  MusicCueType,
  SoundEmitterType,
  SoundscapeType,
  SoundType,
  type ContentRegistry,
  type MusicCueDef,
  type MusicState,
  type SoundDef,
  type SoundEmitterDef,
  type ZoneDef,
} from '@fch/content';
import { PHASES, type EntityId, type EntityState, type SimEvent } from '@fch/protocol';
import type { TerrainQueries } from '@fch/worldgen';
import type { Camera } from 'three';
import type { StoreApi } from 'zustand/vanilla';
import type { ClientGameState } from '../state/game-store';
import type { AudioEngine } from './engine';
import {
  clearingCrossing,
  dbToGain,
  distanceFade,
  occlusion,
  stepPhaseWeights,
  zoneWeights,
  type Occlusion,
} from './mix';
import { FEET_IN_WATER_DEPTH } from '../water/active-terrain';
import { StretchSlots } from '../water/stretch-slots';
import {
  nearestOnStretch,
  nearestStretches,
  waterStretches,
  type StretchPoint,
  type WaterStretch,
} from '../water/water-stretches';
import { isLocalCombat, MusicDirector, musicStateFor } from './music';
import { LoopVoice, playOneShot } from './voices';

export interface GameAudioOptions {
  engine: AudioEngine;
  content: ContentRegistry;
  zones: readonly ZoneDef[];
  /** The camera the listener follows (null: leave the listener where it is). */
  camera: () => Camera | null;
  store: StoreApi<ClientGameState>;
  /** Radius of the camp fire's light, metres. */
  fireRadius: number;
  /**
   * The terrain being shown (#242): where the water is, for water emitters and for footsteps
   * that change in water. Null (or omitted): no water sounds, every entity on dry ground.
   */
  terrain?: () => TerrainQueries | null;
  random?: () => number;
}

interface BedTerm {
  voice: number;
  gain: number;
}

interface ScatterSlot {
  sound: SoundDef;
  zone: number;
  phases: Float64Array;
  every: readonly [number, number];
  distance: readonly [number, number];
  gain: number;
  timer: number;
}

interface MusicStem {
  voice: LoopVoice;
  gain: number;
}

interface MusicTrack {
  cue: MusicCueDef;
  stems: MusicStem[];
  level: number;
}

interface EmitterLayerVoice {
  voice: LoopVoice;
  gain: number;
  range: readonly [number, number] | undefined;
  width: number;
}

interface EntityVoice {
  entityId: EntityId;
  emitter: SoundEmitterDef;
  layers: EmitterLayerVoice[];
}

/** A water emitter (#242): voices on the nearest stretches of the world's water. */
interface WaterEmitter {
  emitter: SoundEmitterDef;
  /** Per slot, the emitter's layers. */
  voices: EmitterLayerVoice[][];
  slots: StretchSlots;
  deepGain: number;
  stretchLength: number;
  /** Beyond this the emitter is silent (metres). */
  reach: number;
  stretches: WaterStretch[];
  nearest: Int32Array;
  nearestD2: Float64Array;
  /** Seconds until the nearest set is looked up again. */
  timer: number;
}

/** How often water emitters look for the nearest stretches (seconds). */
const WATER_LOOKUP_SECONDS = 0.25;

/** What the bridge is doing, for tests and the e2e checks. */
export interface GameAudioDebug {
  running: boolean;
  music: MusicState | null;
  zoneWeights: number[];
  phaseWeights: number[];
  beds: Record<string, number>;
  entityVoices: number;
  oneShots: number;
  /** Water voices sounding now (#242), and the nearest one's distance (metres, or null). */
  waterVoices: number;
  nearestWater: number | null;
  /** Entities whose feet are in water (#242). */
  wading: number[];
}

const EPS = 1e-4;

export class GameAudio {
  private readonly engine: AudioEngine;
  private readonly store: StoreApi<ClientGameState>;
  private readonly camera: () => Camera | null;
  private readonly random: () => number;
  private readonly fireRadius: number;

  /** Rings ordered from the camp out, and their soundscape beds per phase. */
  private readonly rings: ZoneDef[];
  private readonly zoneW: Float64Array;
  private readonly phaseW = new Float64Array(PHASES.length);
  private phaseSnapped = false;
  private readonly bedVoices: LoopVoice[] = [];
  private readonly bedIds: string[] = [];
  /** `bedTerms[zone * 4 + phase]`. */
  private readonly bedTerms: BedTerm[][] = [];
  private readonly bedTargets: Float64Array;
  private readonly scatter: ScatterSlot[] = [];

  private readonly music: MusicTrack[] = [];
  private readonly director: MusicDirector;

  private readonly fireLayers: EmitterLayerVoice[] = [];
  private readonly fireHeight: number;
  private readonly entityEmitters: SoundEmitterDef[];
  private readonly entityVoices: EntityVoice[] = [];
  private readonly waterEmitters: WaterEmitter[] = [];
  private readonly terrain: () => TerrainQueries | null;
  private waterWorld: TerrainQueries | null = null;
  /** Entities whose feet are in water, refreshed at the tick rate. */
  private readonly wet = new Set<EntityId>();
  /** Entity kinds some emitter cares about wet feet for (only those are looked up). */
  private readonly surfaceKinds = new Set<string>();
  private nearestWater = Infinity;
  private readonly waterPoint: StretchPoint = { x: 0, y: 0, z: 0, d2: 0 };
  private readonly sounds: Map<string, SoundDef>;

  private clock = 0;
  private lastCombatAt = -Infinity;
  private nearestEnemy = Infinity;
  private lastEvent: SimEvent | null = null;
  private oneShots = 0;
  private readonly occ: Occlusion = { cutoff: 20000, gain: 1 };
  private readonly unsubscribe: () => void;

  constructor(options: GameAudioOptions) {
    this.engine = options.engine;
    this.store = options.store;
    this.camera = options.camera;
    this.fireRadius = options.fireRadius;
    this.terrain = options.terrain ?? (() => null);
    this.random = options.random ?? Math.random;
    const content = options.content;
    this.sounds = new Map(content.all(SoundType).map((s) => [s.id as string, s]));

    // Ambience: one voice per bed sound, shared by every ring that uses it, so a bed common to
    // neighbouring rings carries straight across the boundary.
    this.rings = [...options.zones].sort((a, b) => a.ring - b.ring);
    this.zoneW = new Float64Array(this.rings.length);
    const scapes = content.all(SoundscapeType);
    const bedVoice = (id: string): number => {
      let i = this.bedIds.indexOf(id);
      if (i === -1) {
        i = this.bedIds.length;
        this.bedIds.push(id);
        this.bedVoices.push(new LoopVoice(this.engine, this.sound(id), 1, true, this.random));
      }
      return i;
    };
    this.rings.forEach((zone, z) => {
      const scape = scapes.find((s) => s.zone === zone.id);
      PHASES.forEach((phase, p) => {
        this.bedTerms[z * PHASES.length + p] = (scape?.phases[phase] ?? []).map((l) => ({
          voice: bedVoice(l.sound),
          gain: dbToGain(l.gainDb),
        }));
      });
      for (const s of scape?.scatter ?? []) {
        const phases = new Float64Array(PHASES.length);
        for (const ph of s.phases) phases[PHASES.indexOf(ph)] = 1;
        this.scatter.push({
          sound: this.sound(s.sound),
          zone: z,
          phases,
          every: s.everySeconds,
          distance: s.distance,
          gain: dbToGain(s.gainDb),
          timer: this.between(s.everySeconds),
        });
      }
    });
    this.bedTargets = new Float64Array(this.bedVoices.length);

    // Music: every cue's stems, faded by the director's state.
    for (const cue of content.all(MusicCueType)) {
      this.music.push({
        cue,
        level: 0,
        stems: cue.layers.map((l) => ({
          voice: new LoopVoice(this.engine, this.sound(l.sound), 1, false, this.random),
          gain: dbToGain(l.gainDb),
        })),
      });
    }
    this.director = new MusicDirector(
      (state) => this.music.find((m) => m.cue.state === state)?.cue.holdSeconds ?? 0,
    );

    // Emitters: the camp fire now; entity emitters as entities appear.
    const emitters = content.all(SoundEmitterType);
    const fire = emitters.find((e) => e.anchor.type === 'CAMP_FIRE');
    this.fireHeight = fire?.height ?? 0;
    for (const layer of fire?.layers ?? []) this.fireLayers.push(this.layerVoice(layer));
    this.entityEmitters = emitters.filter((e) => e.anchor.type === 'ENTITY');
    for (const e of this.entityEmitters)
      if (e.anchor.type === 'ENTITY' && e.anchor.surface) this.surfaceKinds.add(e.anchor.kind);
    for (const emitter of emitters) {
      const anchor = emitter.anchor;
      if (anchor.type !== 'WATER') continue;
      const slots = new StretchSlots(anchor.maxVoices);
      const voices = Array.from({ length: anchor.maxVoices }, () =>
        emitter.layers.map((l) => this.layerVoice(l)),
      );
      const reach = Math.max(
        ...emitter.layers.map((l) => {
          const fade = l.fadeDistance ? l.fadeDistance[1] + l.fadeWidth : Infinity;
          return Math.min(fade, this.sound(l.sound).spatial?.maxDistance ?? Infinity);
        }),
      );
      this.waterEmitters.push({
        emitter,
        voices,
        slots,
        deepGain: dbToGain(anchor.deepGainDb),
        stretchLength: anchor.stretchLength,
        reach: Number.isFinite(reach) ? reach : 60,
        stretches: [],
        nearest: new Int32Array(anchor.maxVoices),
        nearestD2: new Float64Array(anchor.maxVoices),
        timer: 0,
      });
    }

    this.unsubscribe = this.store.subscribe((s, prev) => {
      if (s.entities !== prev.entities) this.syncEntities(s);
      if (s.recentEvents !== prev.recentEvents) this.readEvents(s);
    });
    this.syncEntities(this.store.getState());
    this.lastEvent = this.store.getState().recentEvents.at(-1) ?? null;
  }

  private sound(id: string): SoundDef {
    const s = this.sounds.get(id);
    if (!s) throw new Error(`Unknown sound ${id}`);
    return s;
  }

  private between([lo, hi]: readonly [number, number]): number {
    return lo + (hi - lo) * this.random();
  }

  private layerVoice(layer: SoundEmitterDef['layers'][number]): EmitterLayerVoice {
    return {
      voice: new LoopVoice(this.engine, this.sound(layer.sound), layer.rate, true, this.random),
      gain: dbToGain(layer.gainDb),
      range: layer.fadeDistance,
      width: layer.fadeWidth,
    };
  }

  /** At the tick rate (store changes): attach and detach entity emitters, find enemies. */
  private syncEntities(state: ClientGameState): void {
    const entities = state.entities;
    // Drop voices whose entity is gone.
    for (let i = this.entityVoices.length - 1; i >= 0; i--) {
      const ev = this.entityVoices[i]!;
      if (!entities[ev.entityId]) {
        for (const l of ev.layers) l.voice.dispose();
        this.entityVoices.splice(i, 1);
      }
    }
    const local = state.localEntityId === null ? undefined : entities[state.localEntityId];
    const lt = local?.transform;
    const terrain = this.terrain();
    let nearest = Infinity;
    this.wet.clear();
    for (const key in entities) {
      const entity = entities[key as unknown as EntityId]!;
      const id = Number(key);
      const at = entity.transform;
      if (
        terrain &&
        at &&
        this.surfaceKinds.has(entity.kind) &&
        terrain.waterDepthAt(at.x, at.z) > FEET_IN_WATER_DEPTH
      )
        this.wet.add(id);
      if (entity.kind === 'ENEMY' && lt && entity.transform) {
        const d = Math.hypot(entity.transform.x - lt.x, entity.transform.z - lt.z);
        if (d < nearest) nearest = d;
      }
      for (const emitter of this.entityEmitters) {
        if (emitter.anchor.type !== 'ENTITY' || emitter.anchor.kind !== entity.kind) continue;
        if (this.entityVoices.some((v) => v.entityId === id && v.emitter === emitter)) continue;
        this.entityVoices.push({
          entityId: id,
          emitter,
          layers: emitter.layers.map((l) => this.layerVoice(l)),
        });
      }
    }
    this.nearestEnemy = nearest;
  }

  /** New public events since last time: note when the local player last fought. */
  private readEvents(state: ClientGameState): void {
    const events = state.recentEvents;
    let start = 0;
    if (this.lastEvent) {
      const i = events.lastIndexOf(this.lastEvent);
      start = i === -1 ? 0 : i + 1;
    }
    for (let i = start; i < events.length; i++) {
      if (isLocalCombat(events[i]!, state.localEntityId)) this.lastCombatAt = this.clock;
    }
    this.lastEvent = events.at(-1) ?? null;
  }

  /** Per frame. */
  update(dt: number): void {
    this.clock += dt;
    if (!this.engine.running) return;
    const state = this.store.getState();

    // The listener: the camera's position and orientation (from its world matrix).
    const camera = this.camera();
    let lx = 0;
    let ly = 0;
    let lz = 0;
    if (camera) {
      const m = camera.matrixWorld.elements;
      lx = m[12]!;
      ly = m[13]!;
      lz = m[14]!;
      this.engine.setListener(lx, ly, lz, -m[8]!, -m[9]!, -m[10]!, m[4]!, m[5]!, m[6]!);
    }
    const local = state.localEntityId === null ? undefined : state.entities[state.localEntityId];
    const lt = local?.transform;
    const groundY = lt ? lt.y : ly - 2;

    // Ambience beds: ring × phase weights.
    zoneWeights(Math.hypot(lx, lz), this.rings, this.zoneW);
    stepPhaseWeights(this.phaseW, state.phase, dt, !this.phaseSnapped);
    this.phaseSnapped = true;
    this.bedTargets.fill(0);
    const nPhases = PHASES.length;
    for (let z = 0; z < this.rings.length; z++) {
      const wz = this.zoneW[z]!;
      if (wz < EPS) continue;
      for (let p = 0; p < nPhases; p++) {
        const w = wz * this.phaseW[p]!;
        if (w < EPS) continue;
        const terms = this.bedTerms[z * nPhases + p]!;
        for (let t = 0; t < terms.length; t++) {
          const term = terms[t]!;
          this.bedTargets[term.voice] = this.bedTargets[term.voice]! + term.gain * w;
        }
      }
    }
    for (let i = 0; i < this.bedVoices.length; i++) {
      const v = this.bedVoices[i]!;
      v.target = this.bedTargets[i]!;
      v.update(dt);
    }

    // Scattered distant calls, placed round the listener.
    for (let i = 0; i < this.scatter.length; i++) {
      const s = this.scatter[i]!;
      s.timer -= dt;
      if (s.timer > 0) continue;
      s.timer = this.between(s.every);
      let inPhase = 0;
      for (let p = 0; p < nPhases; p++) inPhase += s.phases[p]! * this.phaseW[p]!;
      const wz = this.zoneW[s.zone]!;
      if (inPhase < 0.5 || this.random() >= wz) continue;
      const angle = this.random() * Math.PI * 2;
      const dist = this.between(s.distance);
      const x = lx + Math.cos(angle) * dist;
      const z = lz + Math.sin(angle) * dist;
      occlusion(dist, 0, this.occ);
      this.oneShots++;
      void playOneShot(this.engine, s.sound, {
        x,
        y: groundY + 1 + this.random() * 6,
        z,
        gain: s.gain * this.occ.gain,
        cutoff: this.occ.cutoff,
        random: this.random,
      });
    }

    // Music.
    const fx = lt ? lt.x : lx;
    const fz = lt ? lt.z : lz;
    const wanted = musicStateFor({
      phase: state.phase,
      inFireLight: Math.hypot(fx, fz) < this.fireRadius,
      nearestEnemy: this.nearestEnemy,
      sinceCombat: this.clock - this.lastCombatAt,
    });
    const playing = this.director.update(wanted, dt);
    for (let i = 0; i < this.music.length; i++) {
      const track = this.music[i]!;
      const on = track.cue.state === playing;
      const seconds = on ? track.cue.fadeInSeconds : track.cue.fadeOutSeconds;
      const step = seconds > 0 ? dt / seconds : 1;
      track.level = on ? Math.min(1, track.level + step) : Math.max(0, track.level - step);
      for (let j = 0; j < track.stems.length; j++) {
        const stem = track.stems[j]!;
        stem.voice.target = track.level * stem.gain;
        stem.voice.update(dt);
      }
    }

    // The camp fire, at the camp's centre.
    const fireY = groundY + this.fireHeight;
    const fireDist = Math.hypot(lx, ly - fireY, lz);
    this.steer(this.fireLayers, fireDist, 0, fireY, 0, lx, lz, dt);

    // Entity emitters (footsteps on moving players, ...).
    for (let i = 0; i < this.entityVoices.length; i++) {
      const ev = this.entityVoices[i]!;
      const entity: EntityState | undefined = state.entities[ev.entityId];
      const t = entity?.transform;
      const anchor = ev.emitter.anchor;
      const active =
        !!t &&
        anchor.type === 'ENTITY' &&
        (!anchor.movement ||
          (!!entity.player && anchor.movement.includes(entity.player.movement))) &&
        (!anchor.surface || (anchor.surface === 'WATER') === this.wet.has(ev.entityId));
      if (!t || !active) {
        for (let j = 0; j < ev.layers.length; j++) {
          ev.layers[j]!.voice.target = 0;
          ev.layers[j]!.voice.update(dt);
        }
        continue;
      }
      const y = t.y + ev.emitter.height;
      const d = Math.hypot(t.x - lx, y - ly, t.z - lz);
      this.steer(ev.layers, d, t.x, y, t.z, lx, lz, dt);
    }

    this.updateWater(lx, ly, lz, dt);
  }

  /**
   * Water emitters (#242): the nearest stretches of water, each voice at the point of its stretch
   * nearest the listener, so the sound follows you along the bank and fades out away from it.
   */
  private updateWater(lx: number, ly: number, lz: number, dt: number): void {
    if (this.waterEmitters.length === 0) return;
    const terrain = this.terrain();
    if (terrain !== this.waterWorld) {
      this.waterWorld = terrain;
      for (const w of this.waterEmitters) {
        const anchor = w.emitter.anchor;
        w.stretches =
          terrain && anchor.type === 'WATER'
            ? waterStretches(terrain.world, anchor.features, w.stretchLength)
            : [];
        w.timer = 0;
      }
    }
    let nearestWater = Infinity;
    for (let e = 0; e < this.waterEmitters.length; e++) {
      const w = this.waterEmitters[e]!;
      w.timer -= dt;
      if (w.timer <= 0) {
        w.timer = WATER_LOOKUP_SECONDS;
        const n = nearestStretches(
          w.stretches,
          lx,
          lz,
          w.reach,
          w.slots.size,
          w.nearest,
          w.nearestD2,
        );
        w.slots.want(w.nearest, n);
      }
      w.slots.step(dt);
      for (let i = 0; i < w.slots.size; i++) {
        const layers = w.voices[i]!;
        const s = w.slots.stretch[i]!;
        const stretch = s === -1 ? undefined : w.stretches[s];
        if (!stretch) {
          for (let j = 0; j < layers.length; j++) {
            layers[j]!.voice.target = 0;
            layers[j]!.voice.update(dt);
          }
          continue;
        }
        const p = nearestOnStretch(stretch, lx, lz, this.waterPoint);
        const y = p.y + w.emitter.height;
        const d = Math.hypot(Math.sqrt(p.d2), y - ly);
        if (d < nearestWater) nearestWater = d;
        const scale = w.slots.level[i]! * (stretch.deep ? w.deepGain : 1);
        this.steer(layers, d, p.x, y, p.z, lx, lz, dt, scale);
      }
    }
    this.nearestWater = nearestWater;
  }

  /** Steer an emitter's layers at a position `d` metres from the listener. */
  private steer(
    layers: readonly EmitterLayerVoice[],
    d: number,
    x: number,
    y: number,
    z: number,
    lx: number,
    lz: number,
    dt: number,
    scale = 1,
  ): void {
    occlusion(d, clearingCrossing(lx, lz, x, z, this.fireRadius * 1.5), this.occ);
    for (let i = 0; i < layers.length; i++) {
      const l = layers[i]!;
      const max = l.voice.def.spatial?.maxDistance ?? Infinity;
      l.voice.target = d > max ? 0 : scale * l.gain * distanceFade(d, l.range, l.width);
      l.voice.setPosition(x, y, z);
      l.voice.setOcclusion(this.occ.cutoff, this.occ.gain);
      l.voice.update(dt);
    }
  }

  debug(): GameAudioDebug {
    const beds: Record<string, number> = {};
    this.bedIds.forEach((id, i) => {
      if (this.bedTargets[i]! > EPS) beds[id] = Number(this.bedTargets[i]!.toFixed(3));
    });
    return {
      running: this.engine.running,
      music: this.director.state,
      zoneWeights: [...this.zoneW],
      phaseWeights: [...this.phaseW],
      beds,
      entityVoices: this.entityVoices.length,
      oneShots: this.oneShots,
      waterVoices: this.waterEmitters.reduce((n, w) => n + w.slots.active, 0),
      nearestWater: Number.isFinite(this.nearestWater)
        ? Number(this.nearestWater.toFixed(2))
        : null,
      wading: [...this.wet],
    };
  }

  dispose(): void {
    this.unsubscribe();
    for (const v of this.bedVoices) v.dispose();
    for (const t of this.music) for (const s of t.stems) s.voice.dispose();
    for (const l of this.fireLayers) l.voice.dispose();
    for (const ev of this.entityVoices) for (const l of ev.layers) l.voice.dispose();
    this.entityVoices.length = 0;
    for (const w of this.waterEmitters)
      for (const v of w.voices) for (const l of v) l.voice.dispose();
    this.waterEmitters.length = 0;
  }
}
