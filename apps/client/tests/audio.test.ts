import { receiveEnemyEvents, resetEnemyState } from '../src/state/enemy-store';
import { MusicCueType, SoundType, type SoundDef } from '@fch/content';
import type { EntityState, SimEvent } from '@fch/protocol';
import type { ClientGameState } from '../src/state/game-store';
import { PerspectiveCamera, Vector3 } from 'three';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore, type StoreApi } from 'zustand/vanilla';
import { gameContent } from '../src/content';
import {
  DEFAULT_VOLUMES,
  faderGain,
  parseVolumes,
  setVolume,
  volumeStore,
} from '../src/audio/audio-settings';
import { AudioEngine, guardCurve } from '../src/audio/engine';
import { GameAudio } from '../src/audio/game-audio';
import {
  clearingCrossing,
  distanceFade,
  occlusion,
  OCCLUSION_MIN_CUTOFF,
  PHASE_CROSSFADE_SECONDS,
  stepPhaseWeights,
  zoneWeights,
} from '../src/audio/mix';
import {
  COMBAT_LINGER_SECONDS,
  isLocalCombat,
  MusicDirector,
  musicStateFor,
} from '../src/audio/music';
import { installAudioUnlock, UNLOCK_EVENTS } from '../src/audio/unlock';
import { ECHO } from '../src/audio/rush-screams';
import { playCue } from '../src/audio/cues';
import { pickVariation } from '../src/audio/variation';
import { LoopVoice, playOneShot } from '../src/audio/voices';
import { INITIAL_GAME_STATE } from '../src/state/game-store';
import { zones } from '../src/world';
import type { FakeFilter, FakeGain, FakePanner, FakeSource } from './fixtures/fake-audio';
import { FakeAudioContext, FakeNode, FakeParam, fetchUrlBytes, flush } from './fixtures/fake-audio';

/** A seeded stand-in for Math.random (mulberry32). */
function seeded(seed = 1): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function engineWith(ctx: FakeAudioContext, oggOpus = true): AudioEngine {
  const engine = new AudioEngine({
    resolveUrl: (ref) => `/assets/audio/${ref}`,
    createContext: () => ctx as unknown as AudioContext,
    oggOpus,
    fetchBytes: fetchUrlBytes,
  });
  engine.ensureContext();
  return engine;
}

const sound = (id: string): SoundDef => {
  const s = gameContent()
    .all(SoundType)
    .find((d) => d.id === id);
  if (!s) throw new Error(id);
  return s;
};

describe('volume settings (#75)', () => {
  afterEach(() => volumeStore.setState({ ...DEFAULT_VOLUMES }));

  it('parses saved volumes, clamping and ignoring junk', () => {
    expect(parseVolumes(null)).toEqual(DEFAULT_VOLUMES);
    expect(parseVolumes('nope')).toEqual(DEFAULT_VOLUMES);
    const v = parseVolumes(JSON.stringify({ MUSIC: 0.2, SFX: 3, UI: 'loud', MASTER: -1 }));
    expect(v).toEqual({ ...DEFAULT_VOLUMES, MUSIC: 0.2, SFX: 1, MASTER: 0 });
  });

  it('drives the bus gains, squared like an audio fader', () => {
    const ctx = new FakeAudioContext();
    const engine = engineWith(ctx);
    expect(engine.busGain('MUSIC')).toBeCloseTo(faderGain(DEFAULT_VOLUMES.MUSIC));
    setVolume('MUSIC', 0.5);
    expect(engine.busGain('MUSIC')).toBeCloseTo(0.25);
    setVolume('MASTER', 0);
    expect(engine.busGain('MASTER')).toBe(0);
    // Every bus feeds master, which feeds the speakers.
    const next = (n: unknown) => (n as FakeNode).connections[0] as FakeGain;
    const master = next(engine.bus('SFX'));
    // (Through the guard against clipping, #487: down into its curve's range, and the curve.)
    expect(next(next(next(master)))).toBe(ctx.destination);
    for (const bus of ['VOCAL', 'UI'] as const) expect(next(engine.bus(bus))).toBe(master);
    // Music and ambience through what gives way to a blow.
    expect(next(engine.bus('MUSIC'))).toBe(next(engine.bus('AMBIENCE')));
    expect(next(next(engine.bus('MUSIC')))).toBe(master);
  });

  it('leaves the mix as it is up to 0.8, and never lets it past full scale (#487)', () => {
    const curve = guardCurve();
    const span = 8;
    const out = (x: number) => curve[Math.round(((x / span + 1) / 2) * (curve.length - 1))]!;
    for (const x of [-0.75, -0.25, 0, 0.5, 0.75]) expect(out(x)).toBeCloseTo(x, 3);
    for (let i = 1; i < curve.length; i++) expect(curve[i]!).toBeGreaterThanOrEqual(curve[i - 1]!);
    // Three of the hardest blows in one picture, at full volume.
    expect(out(3 * 0.85 * 10 ** (7 / 20))).toBeLessThan(1);
  });

  it('music and ambience give way to a blow at once, and are back in less than half a second (#487)', () => {
    const ctx = new FakeAudioContext();
    const engine = engineWith(ctx);
    const way = (engine.bus('MUSIC') as unknown as FakeGain).connections[0] as FakeGain;
    engine.duck(0.5, 0.45);
    expect(way.gain.value).toBe(0.5);
    expect(way.gain.ramp).toEqual([1, 0.45]);
    // A softer one meanwhile does not bring them back.
    engine.duck(0.9, 0.45);
    expect(way.gain.value).toBe(0.5);
  });
});

describe('a sound from nowhere (#310)', () => {
  const bad = [Number.NaN, Infinity, -Infinity];
  it.each(bad)('a mix of %d leaves it as it was', (to) => {
    const ctx = new FakeAudioContext();
    const engine = engineWith(ctx);
    const way = (engine.bus('MUSIC') as unknown as FakeGain).connections[0] as FakeGain;
    engine.duck(to, 0.45);
    engine.duck(0.5, to);
    engine.hush(to, 1);
    engine.hush(0.5, to);
    expect(way.gain.value).toBe(1);
    expect(way.gain.ramp).toBeNull();
  });
  it.each(bad)('the listener does not go to %d', (x) => {
    const ctx = new FakeAudioContext();
    const engine = engineWith(ctx);
    engine.setListener(1, 2, 3, 0, 0, -1, 0, 1, 0);
    for (let i = 0; i < 9; i++) {
      const at = [7, 7, 7, 0, 0, -1, 0, 1, 0];
      at[i] = x;
      engine.setListener(...(at as Parameters<typeof engine.setListener>));
    }
    expect(ctx.listener.positionX.value).toBe(1);
  });
  it('one-shots and loops leave it out', async () => {
    const ctx = new FakeAudioContext();
    ctx.setState('running');
    const engine = engineWith(ctx);
    const def = gameContent()
      .all(SoundType)
      .find((s) => s.spatial)!;
    for (const x of bad)
      for (const at of [{ x }, { y: x }, { z: x }, { gain: x }, { cutoff: x }])
        await playOneShot(engine, def, at);
    expect(ctx.sources).toHaveLength(0);
    const loop = new LoopVoice(engine, def);
    loop.target = 1;
    loop.setPosition(1, 2, 3);
    loop.update(0.1);
    await flush();
    for (const x of bad) {
      loop.setPosition(x, 0, 0);
      loop.setOcclusion(x, 1);
      loop.target = x === -Infinity ? 1 : x;
      loop.update(0.1);
    }
    expect(loop.playing).toBe(true);
  });
});

describe('audio unlock on the first gesture (iOS Safari rules, #75)', () => {
  class Target {
    listeners = new Map<string, Set<() => void>>();
    addEventListener(type: string, l: () => void) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type)!.add(l);
    }
    removeEventListener(type: string, l: () => void) {
      this.listeners.get(type)?.delete(l);
    }
    fire(type: string) {
      for (const l of [...(this.listeners.get(type) ?? [])]) l();
    }
    count() {
      return [...this.listeners.values()].reduce((n, s) => n + s.size, 0);
    }
  }

  it('creates the context inside the gesture, plays a silent sample and resumes', async () => {
    const target = new Target();
    const ctx = new FakeAudioContext();
    let created = 0;
    const nav = { audioSession: { type: 'auto' } };
    const unlock = installAudioUnlock(
      target,
      () => {
        created++;
        return ctx as never;
      },
      null,
      nav,
    );
    expect(created).toBe(0);
    // touchstart is not a user activation on iOS: not listened to.
    expect(UNLOCK_EVENTS).not.toContain('touchstart' as never);
    target.fire('touchend');
    await unlock.unlocked;
    expect(created).toBe(1);
    expect(ctx.state).toBe('running');
    expect(ctx.sources[0]?.started).toEqual([0, 0]);
    expect(nav.audioSession.type).toBe('playback');
    // Done: the gesture listeners are gone.
    expect(target.count()).toBe(0);
  });

  it('re-arms when iOS interrupts the context, and recovers on the next tap', async () => {
    const target = new Target();
    const ctx = new FakeAudioContext();
    const unlock = installAudioUnlock(target, () => ctx as never, null, null);
    target.fire('click');
    await unlock.unlocked;
    ctx.allowResume = false;
    ctx.setState('interrupted');
    expect(target.count()).toBeGreaterThan(0);
    ctx.allowResume = true;
    target.fire('pointerup');
    await flush();
    expect(ctx.state).toBe('running');
    expect(target.count()).toBe(0);
    unlock.dispose();
  });

  it('keeps trying on later gestures while resume is refused', async () => {
    const target = new Target();
    const ctx = new FakeAudioContext();
    ctx.allowResume = false;
    installAudioUnlock(target, () => ctx as never, null, null);
    target.fire('keydown');
    await flush();
    expect(ctx.state).toBe('suspended');
    expect(target.count()).toBeGreaterThan(0);
    ctx.allowResume = true;
    target.fire('touchend');
    await flush();
    expect(ctx.state).toBe('running');
  });
});

describe('engine (#75)', () => {
  it('loads Ogg Opus where it plays, else the AAC twin, and falls back when Opus will not decode', async () => {
    const ctx = new FakeAudioContext();
    ctx.setState('running');
    const aac = engineWith(ctx, false);
    await aac.acquire('music/calm-cello');
    expect(ctx.decoded).toEqual(['/assets/audio/music/calm-cello.aac']);

    const ctx2 = new FakeAudioContext();
    ctx2.failDecode = (b) => !new TextDecoder().decode(b).endsWith('.aac');
    const ogg = engineWith(ctx2, true);
    await ogg.acquire('music/calm-cello');
    expect(ctx2.decoded).toEqual(['/assets/audio/music/calm-cello.aac']);
    // It learned: the next sound goes straight to AAC.
    await ogg.acquire('music/combat-pulse');
    expect(ctx2.decoded.at(-1)).toBe('/assets/audio/music/combat-pulse.aac');
  });

  it('shares one decoded recording between users and releases it after the last', async () => {
    const ctx = new FakeAudioContext();
    const engine = engineWith(ctx);
    await Promise.all([engine.acquire('foley/x'), engine.acquire('foley/x')]);
    expect(ctx.decoded).toHaveLength(1);
    engine.release('foley/x');
    engine.release('foley/x');
    expect(engine.bufferCount).toBe(1); // within the grace period
  });

  it('places the listener', () => {
    const ctx = new FakeAudioContext();
    const engine = engineWith(ctx);
    engine.setListener(1, 2, 3, 0, 0, -1, 0, 1, 0);
    expect([
      ctx.listener.positionX.value,
      ctx.listener.positionY.value,
      ctx.listener.positionZ.value,
    ]).toEqual([1, 2, 3]);
  });
});

describe('mixing math (#75)', () => {
  const rings = zones()
    .slice()
    .sort((a, b) => a.ring - b.ring);
  const w = new Float64Array(rings.length);

  it('hears one ring inside it and crossfades across a boundary', () => {
    zoneWeights(100, rings, w);
    expect([...w]).toEqual([1, 0, 0, 0, 0]);
    const edge = rings[0]!.outerRadius;
    zoneWeights(edge, rings, w);
    expect(w[0]).toBeCloseTo(0.5);
    expect(w[1]).toBeCloseTo(0.5);
    for (let r = 0; r < 1300; r += 7) {
      zoneWeights(r, rings, w);
      expect(w.reduce((a, b) => a + b, 0)).toBeCloseTo(1);
    }
    zoneWeights(5000, rings, w);
    expect(w[rings.length - 1]).toBe(1);
  });

  it('crossfades phases over time, always summing to 1', () => {
    const p = new Float64Array(4);
    stepPhaseWeights(p, 'DAY', 0, true);
    expect([...p]).toEqual([1, 0, 0, 0]);
    stepPhaseWeights(p, 'DUSK', PHASE_CROSSFADE_SECONDS / 2);
    expect(p[0]).toBeCloseTo(0.5);
    expect(p[1]).toBeCloseTo(0.5);
    stepPhaseWeights(p, 'DUSK', PHASE_CROSSFADE_SECONDS);
    expect([...p]).toEqual([0, 1, 0, 0]);
  });

  it('muffles far sounds through the trees, not across the clearing', () => {
    const o = { cutoff: 0, gain: 0 };
    occlusion(3, 0, o);
    expect(o).toEqual({ cutoff: 20000, gain: 1 });
    occlusion(200, 0, o);
    expect(o.cutoff).toBeCloseTo(OCCLUSION_MIN_CUTOFF);
    expect(o.gain).toBeLessThan(0.6);
    const through = occlusion(40, 0, { cutoff: 0, gain: 0 }).cutoff;
    const open = occlusion(40, 40, { cutoff: 0, gain: 0 }).cutoff;
    expect(open).toBeGreaterThan(through);
    // A line across the clearing: its open part.
    expect(clearingCrossing(-20, 0, 20, 0, 10)).toBeCloseTo(20);
    expect(clearingCrossing(-20, 15, 20, 15, 10)).toBe(0);
  });

  it('fades emitter layers by distance', () => {
    expect(distanceFade(5, [0, 16], 8)).toBe(1);
    expect(distanceFade(24, [0, 16], 8)).toBe(0);
    expect(distanceFade(20, [0, 16], 8)).toBeCloseTo(0.5);
    expect(distanceFade(4, [12, 200], 8)).toBe(0);
    expect(distanceFade(999, undefined, 4)).toBe(1);
  });

  it('never repeats a variation back to back, and honours weights', () => {
    const pool = [{ weight: 2 }, { weight: 1 }, { weight: 1 }];
    const random = seeded(7);
    let last = -1;
    const counts = [0, 0, 0];
    for (let i = 0; i < 4000; i++) {
      const next = pickVariation(pool, last, random);
      expect(next).not.toBe(last);
      counts[next]!++;
      last = next;
    }
    expect(counts[0]).toBeGreaterThan(counts[1]!);
    expect(pickVariation([{ weight: 1 }], 0, random)).toBe(0);
  });
});

describe('music states (#75)', () => {
  const base = {
    phase: 'DAY' as const,
    inFireLight: false,
    nearestEnemy: Infinity,
    sinceCombat: Infinity,
  };
  it('chooses calm, tension, combat and safe-at-fire from game state', () => {
    expect(musicStateFor(base)).toBe('CALM');
    expect(musicStateFor({ ...base, phase: 'NIGHT' })).toBe('TENSION');
    expect(musicStateFor({ ...base, phase: 'NIGHT', inFireLight: true })).toBe('SAFE_AT_FIRE');
    expect(musicStateFor({ ...base, nearestEnemy: 10 })).toBe('TENSION');
    expect(musicStateFor({ ...base, phase: 'NIGHT', inFireLight: true, nearestEnemy: 10 })).toBe(
      'TENSION',
    );
    expect(musicStateFor({ ...base, phase: 'NIGHT', inFireLight: true, sinceCombat: 1 })).toBe(
      'COMBAT',
    );
    expect(musicStateFor({ ...base, sinceCombat: COMBAT_LINGER_SECONDS + 1 })).toBe('CALM');
  });

  it('holds a state before changing, except into combat', () => {
    const d = new MusicDirector((s) => (s === 'TENSION' ? 8 : 0));
    expect(d.update('TENSION', 0)).toBe('TENSION');
    expect(d.update('CALM', 3)).toBe('TENSION');
    expect(d.update('CALM', 6)).toBe('CALM');
    d.update('TENSION', 0);
    expect(d.update('COMBAT', 0.1)).toBe('COMBAT');
  });

  it('counts only fights the local player is in', () => {
    const hit = { type: 'ENTITY_DAMAGED', tick: 1, entityId: 5, sourceId: 9, amount: 3 } as const;
    expect(isLocalCombat(hit, 5)).toBe(true);
    expect(isLocalCombat(hit, 9)).toBe(true);
    expect(isLocalCombat(hit, 2)).toBe(false);
    expect(isLocalCombat({ type: 'DODGE_STARTED', tick: 1, entityId: 5 }, 5)).toBe(false);
  });
});

describe('voices (#75)', () => {
  it('pans positional sounds with HRTF, muffles them, and stops when silent', async () => {
    const ctx = new FakeAudioContext();
    ctx.setState('running');
    const engine = engineWith(ctx);
    const voice = new LoopVoice(engine, sound('sound.campfire-near'), 1, true, seeded());
    voice.target = 1;
    voice.setPosition(4, 1, -2);
    voice.setOcclusion(1200, 0.8);
    voice.update(0.016);
    await flush();
    voice.update(0.016);
    const src = ctx.playing()[0]!;
    expect(src.loop).toBe(true);
    expect(src.loopEnd).toBe(30); // the designed length, not the padded file
    const level = src.connections[0] as FakeGain;
    const filter = level.connections[0] as FakeFilter;
    const panner = filter.connections[0] as FakePanner;
    expect(panner.panningModel).toBe('HRTF');
    expect(panner.refDistance).toBe(3);
    expect([panner.positionX.value, panner.positionY.value, panner.positionZ.value]).toEqual([
      4, 1, -2,
    ]);
    expect(filter.frequency.value).toBe(1200);
    expect(level.gain.value).toBeCloseTo(0.8);
    voice.target = 0;
    for (let i = 0; i < 600; i++) voice.update(1 / 60);
    expect(ctx.playing()).toHaveLength(0);
    expect(src.stopped).toBe(true);
  });

  it('plays one-shots from the pool and cleans up after them', async () => {
    const ctx = new FakeAudioContext();
    ctx.setState('running');
    const engine = engineWith(ctx);
    const stinger = sound('sound.stinger');
    await playOneShot(engine, stinger, { random: seeded(3) });
    await playOneShot(engine, stinger, { random: seeded(3) });
    expect(ctx.decoded).toHaveLength(2);
    expect(new Set(ctx.decoded).size).toBe(2); // never the same one twice running
    for (const s of ctx.sources) s.end();
    expect(ctx.sources.every((s) => s.connections.length === 0)).toBe(true);
  });

  it('plays a one-shot at its content rate, jittered around it (#380)', async () => {
    const ctx = new FakeAudioContext();
    ctx.setState('running');
    const engine = engineWith(ctx);
    const low = sound('sound.flashlight-low');
    expect(low.rate).toBeLessThan(1);
    await playOneShot(engine, low, { random: seeded(5) });
    const rate = ctx.sources.at(-1)!.playbackRate.value;
    expect(rate).toBeGreaterThanOrEqual(low.rate! * (1 - low.pitchJitter));
    expect(rate).toBeLessThanOrEqual(low.rate! * (1 + low.pitchJitter));
  });

  it('plays each take of a blow a little higher or lower, louder or softer, never twice running (#487)', async () => {
    const ctx = new FakeAudioContext();
    ctx.setState('running');
    const engine = engineWith(ctx);
    const blow = sound('sound.blow-stick-body-light');
    const random = seeded(9);
    const gains: number[] = [];
    for (let i = 0; i < 40; i++) {
      await playOneShot(engine, blow, { random });
      const source = ctx.sources.at(-1)!;
      expect(source.playbackRate.value).toBeGreaterThanOrEqual(0.97);
      expect(source.playbackRate.value).toBeLessThanOrEqual(1.03);
      gains.push(20 * Math.log10((source.connections[0] as FakeGain).gain.value) - blow.gainDb);
    }
    for (const db of gains) expect(Math.abs(db)).toBeLessThanOrEqual(1);
    expect(Math.max(...gains) - Math.min(...gains)).toBeGreaterThan(1);
    const takes = ctx.sources.map((s) => s.buffer);
    for (let i = 1; i < takes.length; i++) expect(takes[i]).not.toBe(takes[i - 1]);
    expect(new Set(takes).size).toBe(4);
  });
});

describe('game audio bridge (#75)', () => {
  let ctx: FakeAudioContext;
  let engine: AudioEngine;
  let store: StoreApi<ClientGameState>;
  let camera: PerspectiveCamera;
  let audio: GameAudio;

  const at = (x: number, z: number) => {
    camera.position.set(x, 2, z);
    camera.lookAt(new Vector3(x, 2, z - 1));
    camera.updateMatrixWorld(true);
  };
  const run = async (seconds: number, step = 1 / 30) => {
    for (let t = 0; t < seconds; t += step) audio.update(step);
    await flush();
    audio.update(step);
  };

  let shown = true;
  beforeEach(() => {
    shown = true;
    ctx = new FakeAudioContext();
    // (The screams as long as they are in `tools/audio-library`.)
    const takes = { a: 2.13, b: 2.75, c: 3.25, d: 3.75, e: 4.35, f: 4.55 } as Record<
      string,
      number
    >;
    ctx.lasts = (url) => takes[/rush-scream-(\w)/.exec(url)?.[1] ?? ''] ?? 30.02;
    ctx.setState('running');
    engine = engineWith(ctx);
    store = createStore<ClientGameState>()(() => ({
      ...INITIAL_GAME_STATE,
      localEntityId: 1,
      phase: 'DAY',
      entities: {
        1: {
          kind: 'PLAYER',
          transform: { x: 0, y: 0, z: 3, yaw: 0 },
          player: {
            playerId: 'a',
            displayName: 'A',
            pitch: 0,
            grounded: true,
            movement: 'IDLE',
            connected: true,
            appearance: {} as never,
          },
        },
      },
    }));
    camera = new PerspectiveCamera();
    at(0, 6);
    audio = new GameAudio({
      engine,
      content: gameContent(),
      zones: zones(),
      camera: () => camera,
      store,
      fireRadius: 9,
      random: seeded(11),
      shown: () => shown,
    });
  });

  it('has every sound of a fight at hand, and the forest gives way to a blow (#487)', async () => {
    // Not before the game is on the screen: nobody waits for them. A blow sounds like one meanwhile.
    shown = false;
    await run(0.5);
    const blows = () => ctx.decoded.filter((u) => /-(light|chain|heavy|kill)-/.test(u));
    expect(blows()).toEqual([]);
    playCue('sound.blow-stick-body-light', 4000, 2, 0);
    await flush();
    expect(ctx.sources.at(-1)!.buffer).toMatchObject({ url: expect.stringContaining('blow-body') });
    shown = true;
    audio.update(1 / 30);
    await flush();
    for (let i = 0; i < 40; i++) await flush();
    for (const strength of ['light', 'chain', 'heavy', 'kill'])
      expect(ctx.decoded.filter((u) => u.includes(`stick-body-${strength}-`))).toHaveLength(4);
    expect(ctx.decoded.some((u) => u.includes('body-falls'))).toBe(true);
    const way = (engine.bus('AMBIENCE') as unknown as FakeGain).connections[0] as FakeGain;
    const before = way.gain.value;
    playCue('sound.weapon-whoosh', 0, 2, 0);
    expect(way.gain.value).toBe(before);
    // Close by all the way down; ten times as far, a tenth of it.
    const { x, y, z } = camera.position;
    playCue('sound.blow-stick-body-light', x + 40, y, z);
    expect(way.gain.value).toBeCloseTo(0.95, 5);
    playCue('sound.blow-stick-body-light', x + 2, y, z);
    expect(way.gain.value).toBe(0.5);
    await flush();
  });
  afterEach(() => audio.dispose());

  it('no cue ends the picture that asked for it, and it is told of once (#310)', async () => {
    await run(0.5);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    playCue('sound.blow-stick-body-light', Number.NaN, 2, 0);
    expect(warn).not.toHaveBeenCalled();
    vi.spyOn(engine, 'duck').mockImplementation(() => {
      throw new TypeError('no');
    });
    for (let i = 0; i < 3; i++)
      expect(() => playCue('sound.blow-stick-body-light', 0, 2, 0)).not.toThrow();
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
    await flush();
  });

  it('plays the zone and phase beds, crossfading into night', async () => {
    await run(0.1);
    expect(audio.debug().beds).toEqual({ 'sound.autumn-day': 1 });
    store.setState({ phase: 'DUSK' });
    await run(PHASE_CROSSFADE_SECONDS / 2);
    const mid = audio.debug().beds;
    expect(mid['sound.autumn-day']).toBeGreaterThan(0.5);
    expect(mid['sound.autumn-night']).toBeGreaterThan(0.2);
    store.setState({ phase: 'NIGHT' });
    await run(PHASE_CROSSFADE_SECONDS * 1.2);
    expect(audio.debug().beds).toEqual({ 'sound.autumn-night': 1 });
  });

  it('brings in a ring accent as the listener walks out into it', async () => {
    store.setState({ phase: 'NIGHT' });
    at(0, 400); // Whispering Pines
    await run(0.1);
    const beds = audio.debug().beds;
    expect(beds['sound.autumn-night']).toBe(1);
    expect(beds['sound.pines-wind']).toBeGreaterThan(0.6);
    expect(ctx.decoded).toContain('/assets/audio/ambience/pines-wind');
  });

  it('follows the camera with the listener', async () => {
    at(12, -5);
    await run(0.05);
    expect(ctx.listener.positionX.value).toBeCloseTo(12);
    expect(ctx.listener.positionZ.value).toBeCloseTo(-5);
    expect(ctx.listener.forwardZ.value).toBeCloseTo(-1);
  });

  it('plays the fire up close, then only its far crackle from the treeline', async () => {
    await run(0.2);
    expect(ctx.decoded).toContain('/assets/audio/foley/campfire-near');
    at(0, 120);
    await run(0.2);
    expect(ctx.decoded).toContain('/assets/audio/foley/campfire-far');
  });

  it('drives the music: calm by day, safe at the fire at night, tension outside, combat on a hit', async () => {
    await run(0.1);
    expect(audio.debug().music).toBe('CALM');
    store.setState({ phase: 'NIGHT' });
    await run(1);
    expect(audio.debug().music).toBe('SAFE_AT_FIRE');
    store.setState({
      recentEvents: [{ type: 'ENTITY_DAMAGED', tick: 5, entityId: 1, sourceId: 7, amount: 4 }],
    });
    await run(0.1);
    expect(audio.debug().music).toBe('COMBAT');
    expect(ctx.decoded).toContain('/assets/audio/music/combat-pulse');
    const cues = gameContent().all(MusicCueType);
    const hold = cues.find((c) => c.state === 'COMBAT')!.holdSeconds;
    store.setState({
      entities: {
        1: { ...store.getState().entities[1]!, transform: { x: 60, y: 0, z: 0, yaw: 0 } },
      },
    });
    await run(Math.max(hold, COMBAT_LINGER_SECONDS) + 1);
    expect(audio.debug().music).toBe('TENSION');
  });

  it('plays a wild chihuahua’s bark from where it barked, and its growl from where it stands (#64)', async () => {
    await run(0.1);
    const before = audio.debug().oneShots;
    const decoded = ctx.decoded.length;
    store.setState({
      entities: {
        ...store.getState().entities,
        9: { kind: 'CHIHUAHUA', transform: { x: 4, y: 0, z: -20, yaw: 0 } },
        10: { kind: 'ENEMY', transform: { x: -4, y: 0, z: -20, yaw: 0 } },
      },
      recentEvents: [
        {
          type: 'CHIHUAHUA_BARKED',
          tick: 3,
          entityId: 9,
          chihuahuaId: 'chihuahua.standard',
          x: 4,
          y: 0,
          z: -20,
          radius: 35,
        },
        { type: 'CREATURE_WARNED', tick: 4, entityId: 9, targetId: 1, seconds: 1.5 },
        // Only a chihuahua growls: a warning from anything else plays nothing here.
        { type: 'CREATURE_WARNED', tick: 4, entityId: 10, targetId: 1, seconds: 1.5 },
      ],
    });
    await run(0.1);
    expect(audio.debug().oneShots - before).toBe(2);
    const loaded = ctx.decoded.slice(decoded);
    expect(loaded.some((u) => u.includes('chihuahua-bark'))).toBe(true);
    expect(loaded.some((u) => u.includes('chihuahua-growl'))).toBe(true);
  });

  describe('the scream of one that starts to run at someone (#492)', () => {
    const rush = (entityId: number, answer = false, x = 0, z = -20): SimEvent => ({
      type: 'RUSH_STARTED',
      tick: 3,
      entityId,
      enemyId: 'enemy.hollowed',
      position: { x, z },
      answer,
      targetId: 1,
    });
    const say = async (...recentEvents: SimEvent[]) => {
      store.setState({ recentEvents });
      await flush();
    };
    const stands = (id: number, x: number, z: number) =>
      store.setState({
        entities: {
          ...store.getState().entities,
          [id]: { kind: 'ENEMY', transform: { x, y: 0, z, yaw: 0 } },
        },
      });
    const screams = () =>
      ctx.sources.filter((s) =>
        (s.buffer as unknown as { url: string }).url.includes('rush-scream'),
      );
    const level = (s: FakeSource) => (s.connections[0] as FakeGain).gain;
    const panner = (s: FakeSource) =>
      ((s.connections[0] as FakeGain).connections[0] as FakeFilter).connections[0] as FakePanner;

    beforeEach(async () => {
      await run(0.1);
      for (let i = 0; i < 20; i++) await flush();
      for (const id of [7, 8, 9, 10]) stands(id, id - 8, -20);
      audio.update(1 / 30);
    });

    it('is at hand once the game is shown, and starts with the event, at the creature', async () => {
      expect(ctx.decoded.filter((u) => u.includes('rush-scream'))).toHaveLength(6);
      await say(rush(7));
      expect(screams()).toHaveLength(1);
      const [scream] = screams();
      expect(scream!.started).toEqual([0, 0]);
      expect(panner(scream!).positionZ.value).toBe(-20);
      // It comes along with its creature, and is louder for it.
      stands(7, -1, -8);
      audio.update(1 / 30);
      expect(panner(scream!).positionZ.value).toBe(-8);
      expect(engine.bus('VOCAL')).toBe(panner(scream!).connections[0]);
    });

    it('never plays a take twice running, and gives each creature a pitch of its own', async () => {
      const rates: Record<number, number[]> = { 7: [], 8: [] };
      for (let i = 0; i < 40; i++) {
        const id = 7 + (i % 2);
        await say({ ...rush(id, false, 0, -4), tick: 10 + i } as SimEvent);
        const scream = screams().at(-1)!;
        rates[id]!.push(scream.playbackRate.value);
        scream.end();
      }
      const takes = screams().map((s) => s.buffer);
      expect(takes).toHaveLength(40);
      for (let i = 1; i < 40; i++) expect(takes[i]).not.toBe(takes[i - 1]);
      expect(new Set(takes).size).toBe(6);
      for (const own of Object.values(rates))
        expect(Math.max(...own) - Math.min(...own)).toBeLessThan(0.035);
      const mean = (r: number[]) => r.reduce((a, b) => a + b) / r.length;
      expect(Math.abs(mean(rates[7]!) - mean(rates[8]!))).toBeGreaterThan(0.02);
    });

    it('is softer and shorter from one that answers, and never from more than three', async () => {
      await say(rush(7));
      await say(rush(8, true), rush(9, true), rush(10, true));
      expect(screams()).toHaveLength(3);
      const [lead, answer] = screams();
      const loud = (s: FakeSource) => level(s).ramp?.[0] ?? level(s).value;
      expect(loud(answer!) / loud(lead!)).toBeCloseTo(10 ** (-5 / 20), 1);
      const left = (s: FakeSource) => s.buffer!.duration - ECHO - s.started![1]!;
      expect(left(answer!)).toBeLessThan(1.3);
      expect(left(lead!)).toBeGreaterThan(3);
      // One that leads is always heard: the oldest makes room.
      await say(rush(10));
      expect(screams()).toHaveLength(4);
      expect(lead!.stopped).toBe(true);
      expect(answer!.stopped).toBe(false);
    });

    /** Runs at who listens from `z`, strikes, and lands the blow; each scream's cut against that, s. */
    const runs = async (z: number, rate: number) => {
      const dt = 1 / rate;
      stands(7, 0, z);
      const before = screams().length;
      await say(rush(7, false, 0, z));
      const scream = screams()[before]!;
      let at = scream.started![1]!;
      let cut = -1;
      const arrives = (Math.abs(z) - 1.3) / 5.6 + 0.2;
      const lands = arrives + 0.6;
      for (let t = 0, struck = false; t < lands; t += dt) {
        if (t > arrives && !struck) {
          struck = true;
          await say({
            type: 'ATTACK_STARTED',
            tick: 9,
            entityId: 7,
            attack: 'HEAVY',
            windupMs: 600,
            activeMs: 100,
            recoveryMs: 300,
          } as SimEvent);
        }
        stands(7, 0, -Math.max(1.3, Math.abs(z) - 5.6 * Math.max(0, t - 0.2)));
        audio.update(dt);
        at += dt * scream.playbackRate.value;
        if (cut < 0 && at >= scream.buffer!.duration - ECHO) cut = t + dt;
      }
      expect(scream.stopped).toBe(false);
      await say({ type: 'ENTITY_DAMAGED', tick: 12, entityId: 1, sourceId: 7, amount: 4 });
      expect(scream.stopped).toBe(true);
      scream.end();
      return lands - (cut < 0 ? lands : cut);
    };

    it.each([60, 30, 20, 10])(
      'is cut off as the blow lands, however long the run: %i a second',
      async (rate) => {
        for (const z of [-4, -7, -10, -14, -18, -21, -25])
          for (let n = 0; n < 3; n++) {
            const early = await runs(z, rate);
            expect(early, `from ${-z} m`).toBeLessThan(0.35);
          }
      },
    );

    it('comes into its recording without a click when the run is short', async () => {
      stands(7, 0, -6);
      await say(rush(7, false, 0, -6));
      const scream = screams().at(-1)!;
      expect(scream.started![1]).toBeGreaterThan(0.3);
      expect(level(scream).ramp).toEqual([expect.any(Number), 0.012]);
    });

    it.each(['ENTITY_DEFEATED', 'ENTITY_STAGGERED'] as const)('breaks off at %s', async (type) => {
      await say(rush(7));
      await say(rush(8, true));
      const [it, other] = screams();
      await say({ type, tick: 5, entityId: 7, sourceId: 1, durationMs: 300 } as SimEvent);
      expect(it!.stopped).toBe(true);
      // (Within four pictures.)
      expect(level(it!).ramp).toEqual([0, 0.06]);
      expect(other!.stopped).toBe(false);
    });

    it('breaks off when its creature is gone, and holds still while the game is paused', async () => {
      await say(rush(7));
      const [scream] = screams();
      const rate = scream!.playbackRate.value;
      store.setState({ paused: true });
      for (let i = 0; i < 90; i++) audio.update(1 / 30);
      expect(scream!.playbackRate.value).toBe(0);
      store.setState({ paused: false });
      audio.update(1 / 30);
      expect(scream!.playbackRate.value).toBeGreaterThan(0.8 * rate);
      expect(scream!.stopped).toBe(false);
      const entities = { ...store.getState().entities };
      delete entities[7];
      store.setState({ entities });
      audio.update(1 / 30);
      expect(scream!.stopped).toBe(true);
    });

    it('is not played late, nor for a creature that has no scream', async () => {
      const acquire = engine.acquire.bind(engine);
      let come = () => {};
      engine.acquire = (ref) => new Promise((done) => (come = () => void acquire(ref).then(done)));
      await say(rush(7));
      for (let i = 0; i < 20; i++) audio.update(1 / 30);
      come();
      await flush();
      expect(screams()).toHaveLength(0);
      engine.acquire = acquire;
      await say({ ...rush(8), enemyId: 'enemy.rattler' } as SimEvent);
      expect(screams()).toHaveLength(0);
    });

    it('the forest and the music fall quiet before it, for who stepped out only', async () => {
      const way = (engine.bus('AMBIENCE') as unknown as FakeGain).connections[0] as FakeGain;
      const set: [number, number][] = [];
      way.gain.linearRampToValueAtTime = (to: number, when: number) => {
        set.push([to, Number(when.toFixed(2))]);
        return way.gain as never;
      };
      await say({ type: 'RUSH_HUSHED', tick: 3, entityId: 2, seconds: 0.6 });
      expect(set).toEqual([]);
      await say({ type: 'RUSH_HUSHED', tick: 3, entityId: 1, seconds: 0.6 });
      expect(set).toEqual([
        [0.2, 0.12],
        [1, 0.87],
      ]);
    });
  });

  it('stabs when a thief takes something from camp, wherever the listener is (#50)', async () => {
    await run(0.1);
    at(0, 300);
    await run(0.1);
    const before = audio.debug().oneShots;
    const decoded = ctx.decoded.length;
    store.setState({
      recentEvents: [
        {
          type: 'ENEMY_STOLE',
          tick: 6,
          entityId: 11,
          itemId: 'item.wood',
          cacheId: 5,
          at: { x: -2.6, y: 0, z: 2.4 },
        },
      ],
    });
    await run(0.1);
    expect(audio.debug().oneShots - before).toBe(1);
    expect(ctx.decoded.slice(decoded).some((u) => u.includes('stinger-scrape'))).toBe(true);
  });

  it('clicks low as the local flashlight falters, and dull as it dies; not for others (#380)', async () => {
    await run(0.1);
    const light = (reason: 'LOW' | 'EMPTY' | 'TOGGLED', tick: number, audience?: string) => ({
      type: 'LIGHT_CHANGED' as const,
      tick,
      ...(audience ? { audience } : {}),
      entityId: 1,
      sourceId: 'light.flashlight',
      reason,
      on: reason !== 'EMPTY',
      charge: reason === 'EMPTY' ? 0 : 5,
      chargeMax: 100,
      drainPerSecond: 0.09,
    });
    const before = audio.debug().oneShots;
    const decoded = ctx.decoded.length;
    // Someone else's light (no audience: not sent to this client in a real game) and a plain
    // switch play nothing here.
    store.setState({ recentEvents: [light('LOW', 20), light('TOGGLED', 21, 'p')] });
    await run(0.1);
    expect(audio.debug().oneShots - before).toBe(0);
    store.setState({ recentEvents: [light('LOW', 22, 'p')] });
    await run(0.1);
    store.setState({ recentEvents: [light('EMPTY', 23, 'p')] });
    await run(0.1);
    expect(audio.debug().oneShots - before).toBe(2);
    expect(ctx.decoded.slice(decoded).some((u) => u.includes('flashlight-click'))).toBe(true);
  });

  it('attaches footsteps to moving players only', async () => {
    store.setState({
      entities: {
        ...store.getState().entities,
        2: {
          kind: 'PLAYER',
          transform: { x: 2, y: 0, z: 4, yaw: 0 },
          player: {
            playerId: 'b',
            displayName: 'B',
            pitch: 0,
            grounded: true,
            movement: 'WALK',
            connected: true,
            appearance: {} as never,
          },
        },
      },
    });
    await run(0.2);
    // Walk, sprint and crouch emitters on each of the two players.
    expect(audio.debug().entityVoices).toBe(6);
    expect(ctx.decoded).toContain('/assets/audio/foley/footsteps-leaves');
    const steps = ctx.playing().filter((s) => s.playbackRate.value === 1 && s.loopEnd === 8);
    expect(steps).toHaveLength(1);
    store.setState({ entities: { 1: store.getState().entities[1]! } });
    expect(audio.debug().entityVoices).toBe(3);
  });

  it('rattles on Rattlers only, once the authority says which enemy each is (#49)', async () => {
    const enemy = (x: number) => ({ kind: 'ENEMY' as const, transform: { x, y: 0, z: 6, yaw: 0 } });
    store.setState({ entities: { ...store.getState().entities, 7: enemy(3), 8: enemy(-3) } });
    await run(0.2);
    const before = audio.debug().entityVoices;
    // Not yet known: no rattle.
    expect(ctx.decoded).not.toContain('/assets/audio/creature/rattle');
    receiveEnemyEvents([
      {
        type: 'ENEMIES',
        tick: 1,
        full: true,
        enemies: [
          { entity: 7, enemyId: 'enemy.rattler' },
          { entity: 8, enemyId: 'enemy.bark-skin' },
        ],
      },
    ]);
    await run(0.2);
    // One rattle, on the Rattler.
    expect(audio.debug().entityVoices).toBe(before + 1);
    expect(ctx.decoded).toContain('/assets/audio/creature/rattle');
    // Gone with it.
    const { 7: _gone, ...rest } = store.getState().entities;
    store.setState({ entities: rest });
    expect(audio.debug().entityVoices).toBe(before);
    resetEnemyState();
  });

  it('hears a Hollowed drag its feet while it walks, and not while it stands (#394)', async () => {
    const at = (x: number) =>
      store.setState({
        entities: {
          ...store.getState().entities,
          9: { kind: 'ENEMY' as const, transform: { x, y: 0, z: 6, yaw: 0 } },
        },
      });
    at(3);
    receiveEnemyEvents([
      {
        type: 'ENEMIES',
        tick: 1,
        full: true,
        enemies: [{ entity: 9, enemyId: 'enemy.hollowed' }],
      },
    ]);
    const steps = () => ctx.playing().filter((src) => src.playbackRate.value === 0.62).length;
    await run(1);
    expect(steps()).toBe(0);
    // A walk of a metre a second, in the store's twentieths of a second.
    for (let i = 1; i <= 40; i++) {
      at(3 + i / 20);
      await run(0.05);
    }
    expect(steps()).toBe(1);
    // It fades, and the voice stops once it has been silent for a while.
    await run(10);
    expect(steps()).toBe(0);
    resetEnemyState();
  });

  it('plays only the nearest four of a pack of six rattling at once (#49)', async () => {
    const pack: Record<number, EntityState> = {};
    for (let k = 0; k < 6; k++) {
      pack[20 + k] = { kind: 'ENEMY', transform: { x: 2 + k * 3, y: 0, z: 0, yaw: 0 } };
    }
    store.setState({ entities: { ...store.getState().entities, ...pack } });
    receiveEnemyEvents([
      {
        type: 'ENEMIES',
        tick: 1,
        full: true,
        enemies: Object.keys(pack).map((e) => ({ entity: Number(e), enemyId: 'enemy.rattler' })),
      },
    ]);
    await run(0.5);
    const rattles = () => ctx.playing().filter((src) => src.loopEnd === 5).length; // the rattle loops every 5 s
    expect(rattles()).toBe(4);
    // The nearest walks off: the next in line takes its place.
    const { 20: _gone, ...rest } = store.getState().entities;
    store.setState({ entities: rest });
    await run(2);
    expect(rattles()).toBe(4);
    resetEnemyState();
  });

  it('scatters distant calls round the listener at night', async () => {
    store.setState({ phase: 'NIGHT' });
    at(0, 100);
    await run(240, 0.25);
    expect(audio.debug().oneShots).toBeGreaterThan(2);
  });

  it('creates no nodes and schedules no automation in a steady frame', async () => {
    store.setState({ phase: 'NIGHT' });
    // Settle: beds, fire and music started, the phase crossfade and fades done.
    await run(PHASE_CROSSFADE_SECONDS + 10);
    const nodes = FakeNode.created;
    const calls = FakeParam.calls;
    // Short of the scatter's shortest interval, so no one-shot is due.
    for (let i = 0; i < 60; i++) audio.update(1 / 60);
    expect(FakeNode.created).toBe(nodes);
    expect(FakeParam.calls).toBe(calls);
  });
});
