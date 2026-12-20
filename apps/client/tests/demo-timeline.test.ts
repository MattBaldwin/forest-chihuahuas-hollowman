import { appearancePresets } from '@fch/content';
import { describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import {
  AUDIO,
  BUILDER,
  DEMO_DURATION,
  DEMO_FPS,
  LOBBY,
  OVERLAYS,
  SCENE,
  SCENE_WINDOW,
  SEGMENTS,
  VERTICAL_CUT,
} from '../src/lookdev/demo/timeline';
import { envelope, isSorted, sample, type Track } from '../src/lookdev/demo/tracks';

describe('demo tracks', () => {
  const track: Track<number> = [
    { t: 1, v: 0 },
    { t: 3, v: 10, ease: 'linear' },
    { t: 5, v: 20 },
    { t: 6, v: 0, ease: 'hold' },
  ];

  it('holds the ends and interpolates between keys', () => {
    expect(sample(track, 0)).toBe(0);
    expect(sample(track, 2)).toBe(5);
    expect(sample(track, 4)).toBe(15); // smoothstep is symmetric at the midpoint
    expect(sample(track, 3.5)).toBeLessThan(12.5); // eases in
    expect(sample(track, 9)).toBe(0);
  });

  it('holds the previous value until a hold key', () => {
    expect(sample(track, 5.99)).toBe(20);
    expect(sample(track, 6)).toBe(0);
  });

  it('switches booleans exactly at the key and lerps vectors', () => {
    const on: Track<boolean> = [
      { t: 0, v: false },
      { t: 2, v: true },
    ];
    expect(sample(on, 1.999)).toBe(false);
    expect(sample(on, 2)).toBe(true);
    const v: Track<[number, number]> = [
      { t: 0, v: [0, 0] },
      { t: 1, v: [2, 4], ease: 'linear' },
    ];
    expect(sample(v, 0.5)).toEqual([1, 2]);
  });

  it('fades an envelope in and out', () => {
    expect(envelope(0.5, 1, 4, 1, 1)).toBe(0);
    expect(envelope(1.5, 1, 4, 1, 1)).toBe(0.5);
    expect(envelope(2.5, 1, 4, 1, 1)).toBe(1);
    expect(envelope(3.75, 1, 4, 1, 1)).toBe(0.25);
    expect(envelope(4, 1, 4, 1, 1)).toBe(0);
  });
});

describe('demo timeline', () => {
  it('covers the whole video with contiguous segments, in storyboard order', () => {
    expect(SEGMENTS[0]!.start).toBe(0);
    for (let i = 1; i < SEGMENTS.length; i++) expect(SEGMENTS[i]!.start).toBe(SEGMENTS[i - 1]!.end);
    expect(SEGMENTS.at(-1)!.end).toBe(DEMO_DURATION);
    expect(DEMO_DURATION).toBeGreaterThanOrEqual(60);
    expect(DEMO_DURATION).toBeLessThanOrEqual(90);
    expect(DEMO_FPS).toBe(30);
    expect(SEGMENTS.map((s) => s.id)).toEqual([
      'title',
      'approach',
      'fireside',
      'treeline',
      'builder',
      'lobby',
      'end',
    ]);
  });

  it('keeps every track sorted by time', () => {
    for (const [name, track] of Object.entries(SCENE)) {
      if (name === 'scares') continue;
      expect(isSorted(track as Track<unknown>), name).toBe(true);
    }
    expect(isSorted(OVERLAYS.black)).toBe(true);
    expect(isSorted(BUILDER.presets.map((p) => ({ t: p.at, v: p.id })))).toBe(true);
    expect(isSorted(LOBBY.steps.map((s) => ({ t: s.at, v: s.do })))).toBe(true);
  });

  it('stages the storyboard beats inside their segments', () => {
    const seg = (id: string) => SEGMENTS.find((s) => s.id === id)!;
    expect(OVERLAYS.title.end).toBeLessThanOrEqual(seg('title').end);
    expect(OVERLAYS.bubble.text).toBe('STAY IN THE LIGHT.');
    expect(OVERLAYS.bubble.start).toBeGreaterThanOrEqual(seg('fireside').start);
    expect(OVERLAYS.bubble.end).toBeLessThanOrEqual(seg('fireside').end);
    const treeline = seg('treeline');
    expect(sample(SCENE.flashlight, treeline.start)).toBe(false);
    expect(sample(SCENE.flashlight, treeline.end - 3)).toBe(true);
    expect(sample(SCENE.hollowmanVisible, seg('fireside').end - 1)).toBe(false);
    for (const t of SCENE.scares) expect(t).toBeGreaterThan(treeline.start);
    // The jump scare cuts to black before the builder.
    expect(sample(OVERLAYS.black, SCENE_WINDOW.end)).toBe(1);
    expect(SCENE_WINDOW.end).toBeLessThanOrEqual(treeline.end);
    expect(OVERLAYS.end.start).toBe(seg('end').start);
  });

  it('montages real presets from teen to elderly', () => {
    const presets = appearancePresets(gameContent());
    const bands = BUILDER.presets.map((p) => {
      const preset = presets.find((c) => String(c.id) === p.id);
      expect(preset, p.id).toBeDefined();
      return preset!.appearance.ageBand;
    });
    expect(bands[0]).toBe('TEEN');
    expect(bands.at(-1)).toBe('ELDERLY');
    expect(new Set(bands).size).toBe(5);
  });

  it('has two players join the lobby and ready up', () => {
    const joins = LOBBY.steps.filter((s) => s.do === 'join').map((s) => s.actor);
    expect(new Set(joins).size).toBe(2);
    const readies = LOBBY.steps.filter((s) => s.do === 'ready').map((s) => s.actor);
    for (const a of joins) expect(readies).toContain(a);
    // A joiner opens the link before joining.
    for (const a of joins) {
      const open = LOBBY.steps.findIndex((s) => s.do === 'open-link' && s.actor === a);
      const join = LOBBY.steps.findIndex((s) => s.do === 'join' && s.actor === a);
      expect(open).toBeGreaterThanOrEqual(0);
      expect(open).toBeLessThan(join);
    }
  });

  it('cuts a 10-second vertical clip of the Hollowman beat', () => {
    expect(VERTICAL_CUT.end - VERTICAL_CUT.start).toBe(10);
    expect(VERTICAL_CUT.start).toBeGreaterThanOrEqual(SCENE_WINDOW.start);
    for (const t of SCENE.scares) {
      expect(t).toBeGreaterThan(VERTICAL_CUT.start);
      expect(t).toBeLessThan(VERTICAL_CUT.end);
    }
    expect(VERTICAL_CUT.width).toBe(1080);
    expect(VERTICAL_CUT.height).toBe(1920);
  });

  it('mixes every required sound inside the video', () => {
    const sounds = new Set(AUDIO.map((c) => c.sound));
    for (const s of ['ambience', 'fire', 'growl', 'stinger', 'bark'] as const)
      expect(sounds.has(s), s).toBe(true);
    for (const c of AUDIO) {
      expect(c.at).toBeGreaterThanOrEqual(0);
      expect(c.at + c.duration).toBeLessThanOrEqual(DEMO_DURATION + 1e-9);
      expect(c.fadeIn + c.fadeOut).toBeLessThanOrEqual(c.duration);
    }
    // The stinger's hit (0.5 s into the sound) lands on the scare.
    const stinger = AUDIO.find((c) => c.sound === 'stinger')!;
    expect(stinger.at + 0.5).toBeCloseTo(SCENE.scares[0]!, 5);
  });
});
