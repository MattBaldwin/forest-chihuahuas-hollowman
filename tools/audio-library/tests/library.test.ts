import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { BLOWS } from '../src/blows';
import { encodeArgs, layerLength, normalizeGain, renderArgs } from '../src/graph';
import { ALLOWED_LICENSES, outputFiles, SOUNDS, SOURCES } from '../src/library';
import { LISTED, listeningPage } from '../src/listen';
import { PUBLIC_DIR, REPO_ROOT } from '../src/paths';
import { SCREAMS } from '../src/screams';

const assetsMd = readFileSync(join(REPO_ROOT, 'ASSETS.md'), 'utf8');
const graphOf = (args: string[]) => args[args.indexOf('-filter_complex') + 1]!;

describe('sources', () => {
  it.each(Object.entries(SOURCES))('%s is licensed, pinned and credited', (_key, source) => {
    expect(ALLOWED_LICENSES).toContain(source.license);
    expect(source.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(source.page).toMatch(/^https:\/\/freesound\.org\/people\/[^/]+\/sounds\/\d+\/$/);
    expect(source.url).toMatch(/^https:\/\/cdn\.freesound\.org\/previews\//);
    expect(source.url).toContain(`/${source.id}_`);
    expect(assetsMd).toContain(source.page);
  });

  it('every source is used by a sound', () => {
    const used = new Set([
      ...[...SOUNDS, ...BLOWS].flatMap((s) => s.layers.map((l) => l.source)),
      ...SCREAMS.flatMap((s) => [s.voice.source, s.over.source]),
    ]);
    expect([...used].sort()).toEqual(Object.keys(SOURCES).sort());
  });
});

describe('sounds', () => {
  it('have unique kebab-case names', () => {
    const names = [...SOUNDS, ...BLOWS, ...SCREAMS].map((s) => s.name);
    expect(new Set(names).size).toBe(names.length);
    for (const n of names) expect(n).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it('cover every category the issue asks for', () => {
    const names = SOUNDS.map((s) => s.name);
    for (const required of [
      'forest-night',
      'campfire-near',
      'campfire-far',
      'footsteps-leaves',
      'footsteps-dirt',
      'footsteps-wood',
      'flashlight-click',
      'chihuahua-bark',
      'chihuahua-growl',
      'hollowman-breathing',
      'wood-creak',
      'branch-snap',
      'hollowman-growl-distant',
      'stinger-slam',
      'dread-drone',
    ]) {
      expect(names).toContain(required);
    }
  });

  it.each(SOUNDS.map((s) => [s.name, s] as const))('%s has sane layers', (_name, sound) => {
    expect(sound.layers.length).toBeGreaterThan(0);
    for (const layer of sound.layers) {
      expect(layer.end).toBeGreaterThan(layer.start);
      expect(layerLength(layer)).toBeGreaterThan(0);
      expect(layer.at ?? 0).toBeLessThan(sound.length);
    }
    if (sound.loop) expect(sound.loop.crossfade).toBeLessThan(sound.length / 2);
    expect(sound.peakDb).toBeLessThanOrEqual(-1);
  });
});

describe('built files', () => {
  it.each([...SOUNDS, ...BLOWS].map((s) => [s.name, s] as const))(
    '%s is shipped as Opus and AAC and listed in ASSETS.md',
    (_name, sound) => {
      const files = outputFiles(sound);
      const ogg = readFileSync(join(PUBLIC_DIR, files.ogg));
      expect(ogg.toString('latin1', 0, 4)).toBe('OggS');
      expect(ogg.includes(Buffer.from('OpusHead'))).toBe(true);
      const aac = readFileSync(join(PUBLIC_DIR, files.aac));
      expect(aac.toString('latin1', 4, 8)).toBe('ftyp');
      expect(assetsMd).toContain(`\`${files.ogg}\``);
      expect(assetsMd).toContain(`\`${files.aac}\``);
    },
  );

  it('has no stray files in the audio bundle', () => {
    const dir = join(PUBLIC_DIR, 'assets/audio');
    const expected = [...SOUNDS, ...BLOWS, ...SCREAMS]
      .flatMap((s) => Object.values(outputFiles(s)))
      .sort();
    const found = readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => `assets/audio/${relative(dir, join(e.parentPath, e.name)).split(sep).join('/')}`)
      .sort();
    expect(found).toEqual(expected);
  });

  const opusBytes = (sounds: readonly Parameters<typeof outputFiles>[0][]) =>
    sounds.reduce((sum, s) => sum + statSync(join(PUBLIC_DIR, outputFiles(s).ogg)).size, 0);

  it('stays well inside the 20 MB first-playable budget', () => {
    // Core sounds only: streamed ones load on demand once the game runs (#75).
    expect(opusBytes([...SOUNDS.filter((s) => !s.streamed), ...BLOWS, ...SCREAMS])).toBeLessThan(
      2.5 * 1024 * 1024,
    );
    // The blows alone (#487): every take of every pair.
    expect(opusBytes(BLOWS)).toBeLessThan(300 * 1024);
    // And the screams (#492).
    expect(opusBytes(SCREAMS)).toBeLessThan(100 * 1024);
  });

  it('keeps the streamed zone accents and music small', () => {
    const streamed = SOUNDS.filter((s) => s.streamed);
    expect(streamed.length).toBeGreaterThan(0);
    expect(opusBytes(streamed)).toBeLessThan(2.5 * 1024 * 1024);
  });
});

describe('graph', () => {
  const byName = (n: string) => SOUNDS.find((s) => s.name === n)!;

  it('reads one input per layer and writes a float WAV', () => {
    const sound = byName('stinger-slam');
    const args = renderArgs(
      sound,
      sound.layers.map((_, i) => `in${i}.mp3`),
      'out.wav',
    );
    expect(args.filter((a) => a === '-i')).toHaveLength(sound.layers.length);
    expect(args.slice(-3)).toEqual(['-c:a', 'pcm_f32le', 'out.wav']);
    const graph = graphOf(args);
    expect(graph).toContain(`amix=inputs=${sound.layers.length}:normalize=0`);
    expect(graph).toContain('areverse');
    expect(graph).toContain('adelay=500:all=1');
    expect(graph).toContain('afir=');
    expect(graph).toContain('anoisesrc=');
  });

  it('rejects a mismatched input list', () => {
    expect(() => renderArgs(byName('forest-night'), ['a.mp3'], 'o.wav')).toThrow();
  });

  it('crossfades a loop seamlessly and cuts it to length', () => {
    const sound = byName('campfire-near');
    const graph = graphOf(renderArgs(sound, ['fire.mp3'], 'o.wav'));
    const x = sound.loop!.crossfade;
    expect(graph).toContain(`atrim=0:${sound.length + x}`);
    expect(graph).toContain(`atrim=${x}:${sound.length + x}`);
    expect(graph).toContain(`adelay=${(sound.length - x) * 1000}:all=1`);
    expect(graph).toMatch(/atrim=0:30\[out\]$/);
  });

  it('pads and fades a one-shot to its length', () => {
    const graph = graphOf(renderArgs(byName('flashlight-click'), ['c.mp3'], 'o.wav'));
    expect(graph).toMatch(/apad,atrim=0:0\.3,afade=t=out:st=0\.25:d=0\.05\[out\]$/);
  });

  it('pitches with a sample-rate change', () => {
    const graph = graphOf(renderArgs(byName('hollowman-breathing'), ['b.mp3'], 'o.wav'));
    expect(graph).toContain('asetrate=37440,aresample=48000');
  });

  it('normalizes to the target peak and encodes both formats', () => {
    const sound = byName('chihuahua-bark');
    expect(normalizeGain(sound, -10)).toBe(8);
    const opus = encodeArgs(sound, 'r.wav', 8, 'opus', 'x.ogg');
    expect(opus).toContain('libopus');
    expect(opus.join(' ')).toContain('-ac 1');
    expect(opus.join(' ')).toContain('volume=8dB');
    const aac = encodeArgs(byName('forest-night'), 'r.wav', 0, 'aac', 'x.m4a');
    expect(aac).toContain('aac');
    expect(aac.join(' ')).toContain('-ac 2');
  });
});

describe('listening page', () => {
  it('plays every sound with its fallback and credits its sources', () => {
    const html = listeningPage(LISTED, '../public');
    for (const sound of LISTED) {
      const files = outputFiles(sound);
      expect(html).toContain(`../public/${files.ogg}`);
      expect(html).toContain(`../public/${files.aac}`);
    }
    for (const source of Object.values(SOURCES)) expect(html).toContain(source.page);
  });
});
