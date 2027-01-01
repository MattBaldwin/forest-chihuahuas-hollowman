/**
 * The game's audio bridge (#75): reads what the client already knows (the camera, the phase,
 * the zone ring under the listener, entities and public sim events) and steers the engine's
 * voices. It decides nothing about the game. Per frame it only sets numbers on preallocated
 * voices: nothing is allocated unless a sound starts or stops.
 */
import {
  BLOW_STRENGTHS,
  MusicCueType,
  SoundEmitterType,
  SoundscapeType,
  CombatFeedbackType,
  SoundType,
  type ContentRegistry,
  type MusicCueDef,
  type MusicState,
  type SoundDef,
  type SoundEmitterDef,
  type ZoneDef,
} from '@fch/content';
import {
  PHASES,
  TICK_SECONDS,
  type EntityId,
  type EntityState,
  type SimEvent,
} from '@fch/protocol';
import type { Camera } from 'three';
import type { StoreApi } from 'zustand/vanilla';
import { enemyIdOf, enemyStoreVersion } from '../state/enemy-store';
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
import { isLocalCombat, MusicDirector, musicStateFor } from './music';
import { type CuePlayer, setCuePlayer } from './cues';
import { RushScreams } from './rush-screams';
import { LoopVoice, playOneShot } from './voices';

/** A wild chihuahua's bark and growl (#64), and how high its mouth is, metres. */
const CHIHUAHUA_BARK = 'sound.chihuahua-bark';
const CHIHUAHUA_GROWL = 'sound.chihuahua-growl';
const CHIHUAHUA_MOUTH_HEIGHT = 0.25;
/** A thief got something from the camp (#50): unpanned, for everyone. */
const THEFT_STAB = 'sound.theft-stab';
/** The local player's flashlight starts to falter, and dies (#380): only its holder hears. */
const FLASHLIGHT_CUES: Partial<Record<string, string>> = {
  LOW: 'sound.flashlight-low',
  EMPTY: 'sound.flashlight-dies',
};

export interface GameAudioOptions {
  engine: AudioEngine;
  content: ContentRegistry;
  zones: readonly ZoneDef[];
  /** The camera the listener follows (null: leave the listener where it is). */
  camera: () => Camera | null;
  store: StoreApi<ClientGameState>;
  /** Radius of the camp fire's light, metres. */
  fireRadius: number;
  random?: () => number;
  /** Whether the game is on the screen: what can wait for that is loaded after it (#487). */
  shown?: () => boolean;
}

/** So many recordings of blows load at once: the world's own files go first. */
const LOADS_AT_ONCE = 4;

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
  /** This frame: whether it may sound, and its distance from the listener (m). */
  active: boolean;
  distance: number;
  /** Where it was last, and for how long yet it counts as on the move (s). */
  x: number;
  z: number;
  moving: number;
}

/** It goes at least this fast to be on the move, m/s... */
const ON_THE_MOVE = 0.25;
/** ...and still is this long after, seconds: the store moves it only once a tick. */
const MOVED_LATELY = 0.3;

/** What the bridge is doing, for tests and the e2e checks. */
export interface GameAudioDebug {
  running: boolean;
  music: MusicState | null;
  zoneWeights: number[];
  phaseWeights: number[];
  beds: Record<string, number>;
  entityVoices: number;
  oneShots: number;
}

const EPS = 1e-4;

/**
 * Whether `ev` is among the `maxVoices` nearest sounding voices of its emitter (#49: a pack of
 * Rattlers is as many loops as the emitter allows, the nearest ones). Ties go to the earlier.
 */
function withinVoices(voices: readonly EntityVoice[], index: number): boolean {
  const ev = voices[index]!;
  const max = ev.emitter.maxVoices;
  if (max === undefined) return true;
  let nearer = 0;
  for (let i = 0; i < voices.length; i++) {
    const o = voices[i]!;
    if (i === index || o.emitter !== ev.emitter || !o.active) continue;
    if (o.distance < ev.distance || (o.distance === ev.distance && i < index)) nearer++;
  }
  return nearer < max;
}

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
  /** The enemy store's version at the last entity sync (#49: which enemy each is). */
  private enemiesSeen = -1;
  private readonly entityVoices: EntityVoice[] = [];
  private readonly sounds: Map<string, SoundDef>;

  /** Sounds of `playCue` still to be loaded. */
  private readonly cueSounds: string[];
  /**
   * Recordings of the blows still to be loaded: not before the game is on the screen, so that
   * nobody waits for them. Until they are here, `standIn` sounds for a blow.
   */
  private readonly later: string[] = [];
  private loads = 0;
  private readonly standIn: string | undefined;
  private readonly shown: () => boolean;
  /** The sounds of blows, which the music and the forest give way to (#487). */
  private readonly blows: ReadonlySet<string>;
  private readonly screams: RushScreams;
  private readonly duck: { to: number; seconds: number } | undefined;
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
    this.random = options.random ?? Math.random;
    const content = options.content;
    this.sounds = new Map(content.all(SoundType).map((s) => [s.id as string, s]));
    const fight = content.all(CombatFeedbackType)[0]?.sounds;
    this.blows = new Set(fight?.blows.flatMap((b) => BLOW_STRENGTHS.map((s) => b[s] as string)));
    this.duck = fight?.duck;
    this.cueSounds = fight ? [fight.swing, fight.blow] : [];
    this.standIn = fight?.blow;
    this.shown = options.shown ?? (() => true);
    this.screams = new RushScreams(this.engine, content, (id) => this.sound(id), this.random);
    // (A rush can come before the last of the blows has: the screams are few and small.)
    this.later.push(...this.screams.recordings);
    for (const id of [...this.blows, ...(fight?.fall ? [fight.fall] : [])])
      this.later.push(...this.sound(id).variations.map((v) => v.asset));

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

    this.unsubscribe = this.store.subscribe((s, prev) => {
      if (s.entities !== prev.entities) this.syncEntities(s);
      if (s.recentEvents !== prev.recentEvents) this.readEvents(s);
    });
    setCuePlayer(this.cue);
    this.syncEntities(this.store.getState());
    this.lastEvent = this.store.getState().recentEvents.at(-1) ?? null;
  }

  /** Cues must sound on the frame they are asked for: loaded once, and kept. */
  private readonly cue: CuePlayer = (id, x, y, z, gain) => {
    try {
      this.playHere(id, x, y, z, gain);
    } catch (error) {
      // The scene asks in the middle of its frame: no sound may end that (#310). Told of once.
      if (!this.cueFailed) console.warn('A sound could not be played', id, error);
      this.cueFailed = true;
    }
  };
  private cueFailed = false;

  private playHere(id: string, x: number, y: number, z: number, gain: number): void {
    const wanted = this.sounds.get(id);
    if (!wanted || !this.engine.running) return;
    const early = this.blows.has(id) && !wanted.variations.every((v) => this.engine.ready(v.asset));
    const def = early && this.standIn ? this.sound(this.standIn) : wanted;
    this.oneShots++;
    void playOneShot(this.engine, def, { x, y, z, gain, random: this.random });
    if (this.duck && this.blows.has(id)) this.giveWay(this.duck, x, y, z, def);
  }

  /** The further off a blow is, the less everything else gives way to it. */
  private giveWay(
    { to, seconds }: { to: number; seconds: number },
    x: number,
    y: number,
    z: number,
    def: SoundDef,
  ): void {
    const m = this.camera()?.matrixWorld.elements;
    const away = m ? Math.hypot(x - m[12]!, y - m[13]!, z - m[14]!) : 0;
    const near = def.spatial?.refDistance ?? Infinity;
    this.engine.duck(1 - (1 - to) * Math.min(1, near / Math.max(away, 1e-3)), seconds);
  }

  private warmCues(): void {
    for (const id of this.cueSounds)
      for (const v of this.sound(id).variations) void this.engine.acquire(v.asset).catch(() => {});
    this.cueSounds.length = 0;
  }

  private loadLater(): void {
    while (this.loads < LOADS_AT_ONCE && this.later.length > 0) {
      this.loads++;
      // (The next follows at once, not on the next frame: a slow device would wait the longest.)
      const done = () => {
        this.loads--;
        this.loadLater();
      };
      this.engine.acquire(this.later.shift()!).then(done, done);
    }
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
    this.enemiesSeen = enemyStoreVersion();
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
    let nearest = Infinity;
    for (const key in entities) {
      const entity = entities[key as unknown as EntityId]!;
      const id = Number(key);
      if (entity.kind === 'ENEMY' && lt && entity.transform) {
        const d = Math.hypot(entity.transform.x - lt.x, entity.transform.z - lt.z);
        if (d < nearest) nearest = d;
      }
      for (const emitter of this.entityEmitters) {
        if (emitter.anchor.type !== 'ENTITY' || emitter.anchor.kind !== entity.kind) continue;
        // One enemy type's own sound (#49) waits until the authority says which enemy this is.
        if (emitter.anchor.enemy !== undefined && emitter.anchor.enemy !== enemyIdOf(id)) continue;
        if (this.entityVoices.some((v) => v.entityId === id && v.emitter === emitter)) continue;
        this.entityVoices.push({
          entityId: id,
          emitter,
          layers: emitter.layers.map((l) => this.layerVoice(l)),
          active: false,
          distance: Infinity,
          x: entity.transform?.x ?? 0,
          z: entity.transform?.z ?? 0,
          moving: 0,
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
      const e = events[i]!;
      if (isLocalCombat(e, state.localEntityId)) this.lastCombatAt = this.clock;
      this.voiceOf(e, state);
      if (this.engine.running) this.screams.hear(e, state.localEntityId);
    }
    this.lastEvent = events.at(-1) ?? null;
  }

  /**
   * A wild chihuahua's voice (#64), from where it is: its bark (heard from up to its event's
   * radius, so players can find it) and the growl that warns before it bites. And the stab of a
   * theft from camp (#50), unpanned.
   */
  private voiceOf(e: SimEvent, state: ClientGameState): void {
    if (e.type === 'ENEMY_STOLE') {
      if (!this.engine.running) return;
      this.oneShots++;
      void playOneShot(this.engine, this.sound(THEFT_STAB), { random: this.random });
      return;
    }
    // Private (`audience`): the authority sends each client only its own player's light.
    if (e.type === 'LIGHT_CHANGED') {
      const cue = e.audience !== undefined ? FLASHLIGHT_CUES[e.reason] : undefined;
      if (!cue || !this.engine.running) return;
      this.oneShots++;
      void playOneShot(this.engine, this.sound(cue), { random: this.random });
      return;
    }
    let at: { x: number; y: number; z: number } | undefined;
    let sound: string | undefined;
    if (e.type === 'CHIHUAHUA_BARKED') {
      at = e;
      sound = CHIHUAHUA_BARK;
    } else if (e.type === 'CREW_GROWLED') {
      // One of our own crew warns of a threat we cannot see (#465): its growl, from where it stands.
      at = state.entities[e.entityId]?.transform;
      sound = CHIHUAHUA_GROWL;
    } else if (e.type === 'CREATURE_WARNED') {
      const entity = state.entities[e.entityId];
      if (entity?.kind === 'CHIHUAHUA' && entity.transform) {
        at = entity.transform;
        sound = CHIHUAHUA_GROWL;
      }
    }
    if (!at || !sound || !this.engine.running) return;
    const me = state.localEntityId === null ? undefined : state.entities[state.localEntityId];
    const t = me?.transform;
    const away = t ? Math.hypot(at.x - t.x, at.z - t.z) : 0;
    occlusion(away, 0, this.occ);
    this.oneShots++;
    void playOneShot(this.engine, this.sound(sound), {
      x: at.x,
      y: at.y + CHIHUAHUA_MOUTH_HEIGHT,
      z: at.z,
      gain: this.occ.gain,
      cutoff: this.occ.cutoff,
      random: this.random,
    });
  }

  /** Per frame. */
  update(dt: number): void {
    this.clock += dt;
    if (!this.engine.running) return;
    if (this.cueSounds.length > 0) this.warmCues();
    if (this.later.length > 0 && this.shown()) this.loadLater();
    const state = this.store.getState();
    // Learnt which enemy some are since (#49): give them their own sounds.
    if (this.enemiesSeen !== enemyStoreVersion()) this.syncEntities(state);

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
    this.screams.update(dt, state, lx, ly, lz);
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

    // Entity emitters (footsteps on moving players, a Rattler's rattle, ...). First where each
    // is; then each sounds unless it is past its emitter's `maxVoices` nearest (#49).
    const voices = this.entityVoices;
    for (let i = 0; i < voices.length; i++) {
      const ev = voices[i]!;
      const entity: EntityState | undefined = state.entities[ev.entityId];
      const t = entity?.transform;
      const anchor = ev.emitter.anchor;
      ev.moving = Math.max(0, ev.moving - dt);
      if (t && (t.x !== ev.x || t.z !== ev.z)) {
        // A step of the store is a tick, however many frames are drawn in it.
        if (Math.hypot(t.x - ev.x, t.z - ev.z) > ON_THE_MOVE * TICK_SECONDS)
          ev.moving = MOVED_LATELY;
        ev.x = t.x;
        ev.z = t.z;
      }
      ev.active =
        !!t &&
        anchor.type === 'ENTITY' &&
        (!anchor.onTheMove || ev.moving > 0) &&
        (!anchor.movement || (!!entity.player && anchor.movement.includes(entity.player.movement)));
      ev.distance = t ? Math.hypot(t.x - lx, t.y + ev.emitter.height - ly, t.z - lz) : Infinity;
    }
    for (let i = 0; i < voices.length; i++) {
      const ev = voices[i]!;
      const t = state.entities[ev.entityId]?.transform;
      if (!t || !ev.active || !withinVoices(voices, i)) {
        for (let j = 0; j < ev.layers.length; j++) {
          ev.layers[j]!.voice.target = 0;
          ev.layers[j]!.voice.update(dt);
        }
        continue;
      }
      this.steer(ev.layers, ev.distance, t.x, t.y + ev.emitter.height, t.z, lx, lz, dt);
    }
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
  ): void {
    occlusion(d, clearingCrossing(lx, lz, x, z, this.fireRadius * 1.5), this.occ);
    for (let i = 0; i < layers.length; i++) {
      const l = layers[i]!;
      const max = l.voice.def.spatial?.maxDistance ?? Infinity;
      l.voice.target = d > max ? 0 : l.gain * distanceFade(d, l.range, l.width);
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
    };
  }

  dispose(): void {
    setCuePlayer(null);
    this.screams.dispose();
    this.unsubscribe();
    for (const v of this.bedVoices) v.dispose();
    for (const t of this.music) for (const s of t.stems) s.voice.dispose();
    for (const l of this.fireLayers) l.voice.dispose();
    for (const ev of this.entityVoices) for (const l of ev.layers) l.voice.dispose();
    this.entityVoices.length = 0;
  }
}
