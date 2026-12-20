import { describe, expect, it } from 'vitest';
import { AUDIO, DEMO_DURATION, type SoundId } from '../../../apps/client/src/lookdev/demo/timeline';
import { frameName, frameRange, lookdevFrames } from '../src/capture';
import { biquad, encodeWav, osc, reverb, SAMPLE_RATE, samples } from '../src/dsp';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { LIMIT, mixArgs } from '../src/mix';
import { parseSoundSource, RECORDED, recordedPath } from '../src/recorded';
import { renderSound, SOUND_LENGTHS } from '../src/sounds';

const rms = (x: Float32Array) => Math.sqrt(x.reduce((s, v) => s + v * v, 0) / x.length);

describe('dsp', () => {
  it('writes a 48 kHz stereo 16-bit WAV header', () => {
    const wav = encodeWav({ left: new Float32Array(10), right: new Float32Array(10) });
    expect(wav.toString('ascii', 0, 4)).toBe('RIFF');
    expect(wav.toString('ascii', 8, 12)).toBe('WAVE');
    expect(wav.readUInt16LE(22)).toBe(2);
    expect(wav.readUInt32LE(24)).toBe(SAMPLE_RATE);
    expect(wav.readUInt16LE(34)).toBe(16);
    expect(wav.length).toBe(44 + 10 * 4);
  });

  it('low-passes high frequencies away and keeps low ones', () => {
    const high = biquad(
      osc(0.5, () => 8000),
      'lowpass',
      300,
    );
    const low = biquad(
      osc(0.5, () => 100),
      'lowpass',
      300,
    );
    expect(rms(high)).toBeLessThan(0.01);
    expect(rms(low)).toBeGreaterThan(0.5);
  });

  it('adds a reverb tail', () => {
    const dry = new Float32Array(samples(0.1));
    dry[0] = 1;
    const wet = reverb(dry, 0.5, 1);
    expect(wet.length).toBe(dry.length + samples(1));
    expect(Math.abs(wet[samples(0.5)]!)).toBeGreaterThan(0);
  });
});

describe('sounds', () => {
  // Each test renders multi-second stereo audio (twice for determinism) and compares every
  // sample. That takes a few seconds alone and more while turbo runs every package's tests in
  // parallel, so allow longer than vitest's 5 s default.
  const RENDER_TIMEOUT = 30_000;
  const ids = [...new Set(AUDIO.map((c) => c.sound))] as SoundId[];

  it.each(ids)(
    '%s is deterministic, audible and never clips',
    (id) => {
      const a = renderSound(id);
      const b = renderSound(id);
      expect(a.left).toEqual(b.left);
      expect(a.right).toEqual(b.right);
      for (const ch of [a.left, a.right]) {
        let peak = 0;
        for (const v of ch) peak = Math.max(peak, Math.abs(v));
        expect(peak).toBeLessThanOrEqual(1);
        expect(rms(ch)).toBeGreaterThan(0.001);
      }
    },
    RENDER_TIMEOUT,
  );

  it(
    'is long enough for every cue',
    () => {
      for (const cue of AUDIO) {
        expect(SOUND_LENGTHS[cue.sound]).toBeGreaterThanOrEqual(cue.duration - 1e-9);
        expect(renderSound(cue.sound).left.length).toBeGreaterThanOrEqual(
          samples(cue.duration) - 1,
        );
      }
    },
    RENDER_TIMEOUT,
  );
});

describe('mix', () => {
  const args = mixArgs(AUDIO, (s) => `${s}.wav`, DEMO_DURATION, 'mix.wav');
  const graph = args[args.indexOf('-filter_complex') + 1]!;

  it('reads one input per cue and writes the mix', () => {
    expect(args.filter((a) => a === '-i')).toHaveLength(AUDIO.length);
    expect(args.at(-1)).toBe('mix.wav');
  });

  it('places, levels and fades each cue', () => {
    for (const [i, cue] of AUDIO.entries()) {
      const chain = graph.split(';')[i]!;
      const ms = Math.round(cue.at * 1000);
      expect(chain).toContain(`adelay=${ms}|${ms}`);
      expect(chain).toContain(`volume=${cue.gainDb}dB`);
      expect(chain).toContain(`atrim=0:${cue.duration}`);
    }
  });

  it('sums without normalizing, pads to the video length and limits', () => {
    expect(graph).toContain(`amix=inputs=${AUDIO.length}:normalize=0`);
    expect(graph).toContain(`atrim=0:${DEMO_DURATION}`);
    expect(graph).toContain(`alimiter=limit=${LIMIT}`);
  });
});

describe('recorded sound (#138)', () => {
  const repoRoot = fileURLToPath(new URL('../../..', import.meta.url));
  const ids = [...new Set(AUDIO.map((c) => c.sound))] as SoundId[];

  it('is the default; synthesis is opt-in', () => {
    expect(parseSoundSource(undefined)).toBe('recorded');
    expect(parseSoundSource('synth')).toBe('synth');
    expect(() => parseSoundSource('chiptune')).toThrow();
  });

  it.each(ids)('%s comes from a shipped library recording', (id) => {
    expect(existsSync(recordedPath(repoRoot, id))).toBe(true);
  });

  it('loops the beds for as long as their cues', () => {
    const args = mixArgs(
      AUDIO,
      (s) => `${s}.ogg`,
      DEMO_DURATION,
      'mix.wav',
      (s) => RECORDED[s].loop,
    );
    const looped = AUDIO.filter((c) => RECORDED[c.sound].loop).length;
    expect(args.filter((a) => a === '-stream_loop')).toHaveLength(looped);
    for (const [i, a] of args.entries()) {
      if (a === '-stream_loop') expect(args.slice(i + 1, i + 3)).toEqual(['-1', '-i']);
    }
  });
});

describe('capture', () => {
  it('numbers frames from zero at 30 fps', () => {
    expect(frameRange(0, 1)).toHaveLength(30);
    expect(frameRange(55, 70)[0]).toBe(1650);
    expect(frameName(7)).toBe('00007.jpg');
  });

  it('renders the title, scene and end card with the director', () => {
    const frames = lookdevFrames();
    expect(frames[0]).toBe(0);
    expect(frames).toContain(1649);
    expect(frames).not.toContain(1650);
    expect(frames.at(-1)).toBe(DEMO_DURATION * 30 - 1);
  });
});
