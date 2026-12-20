import { ZoneType } from '@fch/content';
import { Color, SRGBColorSpace } from 'three';
import { describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import { cloneLook, DEFAULT_LOOK } from '../src/engine/look/look-settings';
import { TWILIGHT_PEAK } from '../src/engine/look/night-sky';
import {
  fogHue,
  mixSkyPhase,
  moonShadowStrength,
  resolveLook,
  SKY_PHASE_LOOKS,
  ZONE_AIR_BLEND,
  ZoneAir,
} from '../src/engine/look/zone-atmosphere';
import { freeCameraFromSearch, lookdevLook } from '../src/lookdev/atmosphere-params';
import { PALETTE } from '../src/engine/palette';

const zones = () =>
  gameContent()
    .all(ZoneType)
    .sort((a, b) => a.ring - b.ring);

const lum = (c: { r: number; g: number; b: number }) => {
  const l = new Color().setRGB(c.r, c.g, c.b, SRGBColorSpace);
  return 0.2126 * l.r + 0.7152 * l.g + 0.0722 * l.b;
};

describe('zone air', () => {
  it('holds each ring inside it and blends smoothly across boundaries', () => {
    const z = zones();
    const air = new ZoneAir(z);
    for (const zone of z) {
      const mid = (zone.innerRadius + zone.outerRadius) / 2;
      expect(air.at(mid).fogDensity).toBeCloseTo(zone.atmosphere.fogDensity, 9);
      expect(air.at(mid).cloudCover).toBeCloseTo(zone.atmosphere.cloudCover, 9);
    }
    const edge = z[0]!.outerRadius;
    const a = z[0]!.atmosphere.fogDensity;
    const b = z[1]!.atmosphere.fogDensity;
    expect(air.at(edge).fogDensity).toBeCloseTo((a + b) / 2, 9);
    expect(air.at(edge - ZONE_AIR_BLEND).fogDensity).toBeCloseTo(a, 9);
    expect(air.at(edge + ZONE_AIR_BLEND).fogDensity).toBeCloseTo(b, 9);
    // No jumps: walking out a metre at a time changes the density only a little.
    let prev = air.at(0).fogDensity;
    for (let r = 1; r < z[z.length - 1]!.outerRadius + 100; r++) {
      const d = air.at(r).fogDensity;
      expect(Math.abs(d - prev)).toBeLessThan(0.002);
      expect(d).toBeGreaterThanOrEqual(prev - 1e-12);
      prev = d;
    }
  });

  it('keeps the ring hue but the look-dev fog luminance', () => {
    const reference = lum({ r: 0x8a / 255, g: 0x99 / 255, b: 0xa6 / 255 });
    for (const zone of zones()) {
      const c = fogHue(zone.atmosphere.fogColor);
      expect(lum(c)).toBeCloseTo(reference, 2);
    }
    // Ring 1 is blue-grey: blue leads red.
    const ring1 = fogHue(zones()[0]!.atmosphere.fogColor);
    expect(ring1.b).toBeGreaterThan(ring1.r);
    expect(fogHue(PALETTE.fog).r).toBeCloseTo(0x8a / 255, 3);
  });

  it('resolves the camp at night to the signed-off look-dev values', () => {
    const camp = new ZoneAir(zones()).at(0);
    const look = resolveLook(DEFAULT_LOOK, camp, SKY_PHASE_LOOKS.NIGHT, cloneLook(DEFAULT_LOOK));
    expect(look.fog.density).toBe(DEFAULT_LOOK.fog.density);
    expect(look.fog.heightFalloff).toBe(DEFAULT_LOOK.fog.heightFalloff);
    expect(look.fog.brightness).toBe(DEFAULT_LOOK.fog.brightness);
    expect(look.moon.intensity).toBe(DEFAULT_LOOK.moon.intensity);
    expect(look.sky.twilight).toBe(0);
    expect(look.post).toEqual(DEFAULT_LOOK.post);
  });

  it('makes the heart darker, foggier and less moonlit than the camp', () => {
    const z = zones();
    const air = new ZoneAir(z);
    const heart = resolveLook(
      DEFAULT_LOOK,
      air.at(z[z.length - 1]!.outerRadius),
      SKY_PHASE_LOOKS.NIGHT,
      cloneLook(DEFAULT_LOOK),
    );
    expect(heart.fog.density).toBeGreaterThan(DEFAULT_LOOK.fog.density * 2);
    expect(heart.fog.brightness).toBeLessThan(DEFAULT_LOOK.fog.brightness);
    expect(heart.moon.intensity).toBeLessThan(DEFAULT_LOOK.moon.intensity);
  });
});

describe('sky phases', () => {
  it('glows at dusk in the west and at dawn in the east, never at night', () => {
    expect(SKY_PHASE_LOOKS.NIGHT.twilight).toBe(0);
    expect(SKY_PHASE_LOOKS.DUSK.twilight).toBeGreaterThan(0);
    expect(SKY_PHASE_LOOKS.DAWN.twilight).toBeGreaterThan(0);
    expect(Math.cos(SKY_PHASE_LOOKS.DUSK.twilightAzimuth)).toBeLessThan(0);
    expect(Math.cos(SKY_PHASE_LOOKS.DAWN.twilightAzimuth)).toBeGreaterThan(0);
  });

  it('keeps the glow dark: far under the bloom threshold and the fire', () => {
    for (const phase of Object.values(SKY_PHASE_LOOKS)) {
      const c = new Color().setRGB(
        phase.twilightColor.r,
        phase.twilightColor.g,
        phase.twilightColor.b,
        SRGBColorSpace,
      );
      const peak = Math.max(c.r, c.g, c.b) * TWILIGHT_PEAK * phase.twilight;
      expect(peak).toBeLessThan(DEFAULT_LOOK.post.bloomThreshold / 10);
    }
  });

  it('blends between phases, taking the glow from whichever end has one', () => {
    const half = mixSkyPhase(SKY_PHASE_LOOKS.NIGHT, SKY_PHASE_LOOKS.DAWN, 0.5);
    expect(half.twilight).toBeCloseTo(SKY_PHASE_LOOKS.DAWN.twilight / 2);
    expect(half.twilightAzimuth).toBe(SKY_PHASE_LOOKS.DAWN.twilightAzimuth);
    const start = mixSkyPhase(SKY_PHASE_LOOKS.DUSK, SKY_PHASE_LOOKS.NIGHT, 0.1);
    expect(start.twilightAzimuth).toBe(SKY_PHASE_LOOKS.DUSK.twilightAzimuth);
    expect(mixSkyPhase(SKY_PHASE_LOOKS.DUSK, SKY_PHASE_LOOKS.NIGHT, 1).twilight).toBe(0);
  });
});

describe('moonlight shadows', () => {
  it('are faint in the firelight and fully defined out in the trees', () => {
    const r = DEFAULT_LOOK.fire.radius;
    expect(moonShadowStrength(0, r)).toBeCloseTo(0.3);
    expect(moonShadowStrength(r * 3, r)).toBe(1);
    let prev = 0;
    for (let d = 0; d < r * 4; d += 0.5) {
      const s = moonShadowStrength(d, r);
      expect(s).toBeGreaterThanOrEqual(prev);
      prev = s;
    }
  });
});

describe('look-dev atmosphere params', () => {
  it('returns the signed-off look unless a zone or phase is asked for', () => {
    expect(lookdevLook('')).toEqual(DEFAULT_LOOK);
    expect(lookdevLook('?shot=wide')).toEqual(DEFAULT_LOOK);
  });
  it('dresses the camp in a ring and a time of night', () => {
    const hollow = lookdevLook('?zone=drowned-hollow');
    const def = zones().find((z) => (z.id as string) === 'zone.drowned-hollow')!;
    expect(hollow.fog.density).toBe(def.atmosphere.fogDensity);
    expect(lookdevLook('?zone=zone.hollowheart').fog.density).toBeGreaterThan(hollow.fog.density);
    expect(lookdevLook('?phase=dusk').sky.twilight).toBe(SKY_PHASE_LOOKS.DUSK.twilight);
    expect(lookdevLook('?zone=nowhere').fog.density).toBe(zones()[0]!.atmosphere.fogDensity);
  });
});

describe('look-dev free camera param', () => {
  it('reads six numbers or nothing', () => {
    expect(freeCameraFromSearch('?camera=1,2,3,4,5,6')).toEqual({
      position: [1, 2, 3],
      target: [4, 5, 6],
    });
    expect(freeCameraFromSearch('?camera=1,2,3')).toBeNull();
    expect(freeCameraFromSearch('?camera=1,2,3,4,5,x')).toBeNull();
    expect(freeCameraFromSearch('')).toBeNull();
  });
});
