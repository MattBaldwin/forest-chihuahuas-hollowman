import { PHASES } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import {
  MUSIC_STATES,
  MusicCueType,
  SoundEmitterType,
  SoundscapeType,
  SoundType,
  checkMusicCues,
  checkSoundscapes,
  type SoundDef,
} from '../src/audio';
import { loadGameContent } from '../src/game-content';
import ZoneType from '../src/types/zone';

const content = loadGameContent();
const sounds = new Map(content.all(SoundType).map((s) => [s.id as string, s]));
const sound = (id: string): SoundDef => {
  const s = sounds.get(id);
  if (!s) throw new Error(`no ${id}`);
  return s;
};

describe('audio content (#75)', () => {
  it('maps every sound to recorded library files in a variation pool', () => {
    expect(sounds.size).toBeGreaterThan(10);
    for (const s of sounds.values()) {
      expect(s.variations.length).toBeGreaterThan(0);
      for (const v of s.variations) {
        expect(v.asset).toMatch(/^(ambience|foley|creature|stinger|music)\/[a-z0-9-]+$/);
        expect(v.weight).toBeGreaterThan(0);
      }
    }
    // At least one real pool, so the no-repeat pick is exercised by content.
    expect([...sounds.values()].some((s) => s.variations.length > 1)).toBe(true);
  });

  it('gives every zone ring one soundscape with looping beds for every phase', () => {
    const scapes = content.all(SoundscapeType);
    expect(checkSoundscapes(scapes)).toEqual([]);
    expect(scapes.map((s) => s.zone).sort()).toEqual(
      content
        .all(ZoneType)
        .map((z) => z.id)
        .sort(),
    );
    for (const scape of scapes) {
      for (const phase of PHASES) {
        expect(scape.phases[phase].length, `${scape.id} ${phase}`).toBeGreaterThan(0);
        for (const layer of scape.phases[phase]) {
          const s = sound(layer.sound);
          expect(s.loopSeconds, layer.sound).toBeDefined();
          expect(s.bus).toBe('AMBIENCE');
          expect(s.spatial).toBeUndefined();
        }
      }
      for (const scatter of scape.scatter) {
        const s = sound(scatter.sound);
        expect(s.loopSeconds, scatter.sound).toBeUndefined();
        expect(s.spatial, scatter.sound).toBeDefined();
      }
    }
  });

  it('keeps a little late-season insect life at night for the presence cue to silence', () => {
    const night = content.all(SoundscapeType).find((s) => s.zone === 'zone.campground-edge');
    expect(night?.phases.NIGHT.map((l) => l.sound)).toContain('sound.autumn-night');
  });

  it('has exactly one looping music cue per state', () => {
    const cues = content.all(MusicCueType);
    expect(checkMusicCues(cues)).toEqual([]);
    expect(cues.map((c) => c.state).sort()).toEqual([...MUSIC_STATES].sort());
    for (const cue of cues) {
      for (const layer of cue.layers) {
        expect(sound(layer.sound).bus).toBe('MUSIC');
        expect(sound(layer.sound).loopSeconds).toBeDefined();
      }
    }
  });

  it('rejects a duplicated or missing music state, and two soundscapes for one zone', () => {
    const cue = (id: string, state: (typeof MUSIC_STATES)[number]) => ({ id, state });
    const all = MUSIC_STATES.map((s, i) => cue(`music-cue.${i}`, s));
    expect(checkMusicCues(all)).toEqual([]);
    expect(checkMusicCues(all.slice(1))).toEqual([
      { message: 'Need exactly one music-cue for CALM, found 0' },
    ]);
    expect(checkMusicCues([...all, cue('music-cue.x', 'COMBAT')])[0]?.message).toMatch(/2/);
    expect(
      checkSoundscapes([
        { id: 'soundscape.a', zone: 'zone.x' },
        { id: 'soundscape.b', zone: 'zone.x' },
      ]),
    ).toEqual([
      { id: 'soundscape.b', path: ['zone'], message: 'zone.x already has soundscape soundscape.a' },
    ]);
  });

  it('attaches looping, positional emitters to entities and the camp fire', () => {
    const emitters = content.all(SoundEmitterType);
    expect(emitters.some((e) => e.anchor.type === 'CAMP_FIRE')).toBe(true);
    expect(emitters.some((e) => e.anchor.type === 'ENTITY' && e.anchor.kind === 'PLAYER')).toBe(
      true,
    );
    for (const e of emitters) {
      for (const layer of e.layers) {
        expect(sound(layer.sound).loopSeconds, layer.sound).toBeDefined();
        expect(sound(layer.sound).spatial, layer.sound).toBeDefined();
      }
    }
  });

  it('sounds water from the watercourses, and switches footsteps by wet feet (#242)', () => {
    const emitters = content.all(SoundEmitterType);
    const water = emitters.filter((e) => e.anchor.type === 'WATER');
    expect(water.length).toBeGreaterThan(0);
    for (const e of water) {
      for (const layer of e.layers) expect(sound(layer.sound).spatial).toBeDefined();
    }
    // Every player footstep emitter says which ground it is for, and both grounds are covered.
    const steps = emitters.filter((e) => e.anchor.type === 'ENTITY' && e.anchor.kind === 'PLAYER');
    const surfaces = steps.map((e) => (e.anchor.type === 'ENTITY' ? e.anchor.surface : null));
    expect(new Set(surfaces)).toEqual(new Set(['DRY', 'WATER']));
    const base = { id: 'sound-emitter.x', layers: [{ sound: 'sound.creek' }] };
    const parsed = SoundEmitterType.schema.parse({ ...base, anchor: { type: 'WATER' } });
    expect(parsed.anchor).toEqual({
      type: 'WATER',
      features: ['STREAM'],
      maxVoices: 3,
      stretchLength: 40,
      deepGainDb: 0,
    });
    const bad = (anchor: object) => SoundEmitterType.schema.safeParse({ ...base, anchor }).success;
    expect(bad({ type: 'WATER', maxVoices: 0 })).toBe(false);
    expect(bad({ type: 'WATER', features: ['GULLY'] })).toBe(false);
    expect(bad({ type: 'ENTITY', kind: 'PLAYER', surface: 'MUD' })).toBe(false);
    expect(bad({ type: 'ENTITY', kind: 'PLAYER', surface: 'WATER' })).toBe(true);
  });

  it('validates sound definitions', () => {
    const base = { id: 'sound.x', bus: 'SFX', variations: [{ asset: 'foley/x' }] };
    expect(SoundType.schema.safeParse(base).success).toBe(true);
    expect(SoundType.schema.safeParse({ ...base, variations: [] }).success).toBe(false);
    expect(SoundType.schema.safeParse({ ...base, bus: 'MASTER' }).success).toBe(false);
    expect(
      SoundType.schema.safeParse({ ...base, spatial: { refDistance: 10, maxDistance: 5 } }).success,
    ).toBe(false);
    const parsed = SoundType.schema.parse(base);
    expect(parsed.variations[0]).toEqual({ asset: 'foley/x', weight: 1, gainDb: 0 });
    expect(parsed.pitchJitter).toBe(0);
  });
});
