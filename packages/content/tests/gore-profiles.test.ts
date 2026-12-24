import { describe, expect, it } from 'vitest';
import {
  GoreProfileType,
  checkGoreFallback,
  checkGoreProfiles,
  goreProfileFor,
  loadGameContent,
} from '../src';

const content = loadGameContent();

describe('gore profiles (#40)', () => {
  const profiles = content.all(GoreProfileType);

  it('ships the flesh profile enemies use until they name their own, and a bark one', () => {
    expect(profiles.map((p) => p.id)).toEqual(
      expect.arrayContaining(['gore-profile.flesh', 'gore-profile.splinter']),
    );
    expect(content.get(GoreProfileType, 'gore-profile.flesh')).toMatchObject({
      bloodLevel: 'FULL',
      allowDismemberment: true,
      deathTreatment: 'GRAPHIC',
    });
  });

  it('flesh sprays the palette blood in the air, dries darker, and splashes back a third (#251)', () => {
    const flesh = content.get(GoreProfileType, 'gore-profile.flesh')!;
    expect(flesh.sprayColor).toBe('#9b1616');
    expect(flesh.bloodColor).toBe('#6e0d0d');
    expect(flesh.entrySplash).toBeCloseTo(0.33);
    // A profile that says nothing splashes nothing.
    const splinter = content.get(GoreProfileType, 'gore-profile.splinter')!;
    expect(splinter.entrySplash).toBe(0);
  });

  it('severs only when dismemberment is allowed, and says how when it is', () => {
    const base = { allowDismemberment: true, sever: [] };
    expect(checkGoreProfiles([{ ...base, id: 'gore-profile.a' }])[0]?.path).toEqual(['sever']);
    expect(
      checkGoreProfiles([
        {
          id: 'gore-profile.b',
          allowDismemberment: false,
          sever: [{ location: 'HEAD', part: 'HEAD', minDamageFraction: 0, lethalOnly: true }],
        },
      ]).map((v) => v.message),
    ).toEqual(['sever rules need allowDismemberment']);
    expect(checkGoreProfiles(profiles)).toEqual([]);
  });

  it('has exactly one fallback profile, used for a creature that names none', () => {
    expect(profiles.filter((p) => p.fallback).map((p) => p.id)).toEqual(['gore-profile.flesh']);
    expect(goreProfileFor(content).id).toBe('gore-profile.flesh');
    expect(goreProfileFor(content, 'gore-profile.unknown').id).toBe('gore-profile.flesh');
    expect(goreProfileFor(content, 'gore-profile.splinter').id).toBe('gore-profile.splinter');
    expect(checkGoreFallback(profiles)).toEqual([]);
    const a = { id: 'gore-profile.a', fallback: false };
    const b = { id: 'gore-profile.b', fallback: true };
    expect(checkGoreFallback([a]).map((v) => v.id)).toEqual(['gore-profile.a']);
    expect(checkGoreFallback([b, { ...a, fallback: true }]).map((v) => v.id)).toEqual([
      'gore-profile.a',
    ]);
    expect(checkGoreFallback([a, b])).toEqual([]);
  });

  it('rejects a bad colour and an unknown part', () => {
    const flesh = content.get(GoreProfileType, 'gore-profile.flesh');
    expect(() => GoreProfileType.schema.parse({ ...flesh, bloodColor: 'red' })).toThrow();
    expect(() =>
      GoreProfileType.schema.parse({
        ...flesh,
        sever: [{ location: 'HEAD', part: 'TAIL' }],
      }),
    ).toThrow();
  });
});
