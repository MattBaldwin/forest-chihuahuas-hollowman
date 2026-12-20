import { ZoneType } from '@fch/content';
import { PHASES } from '@fch/protocol';
import { type Color, type ShaderMaterial, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import { Moonlight } from '../src/engine/look/lights';
import { cloneLook, DEFAULT_LOOK } from '../src/engine/look/look-settings';
import { NightSky } from '../src/engine/look/night-sky';
import {
  DAYLIGHT_KELVIN,
  mixSkyPhase,
  phaseAmbience,
  resolveLook,
  SKY_PHASE_LOOKS,
  SKY_PHASES,
  ZoneAir,
} from '../src/engine/look/zone-atmosphere';

const camp = () =>
  new ZoneAir(
    gameContent()
      .all(ZoneType)
      .sort((a, b) => a.ring - b.ring),
  ).at(0);

const lookAt = (phase: (typeof SKY_PHASES)[number]) =>
  resolveLook(DEFAULT_LOOK, camp(), SKY_PHASE_LOOKS[phase], cloneLook(DEFAULT_LOOK));

const lum = (c: Color) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

describe('the day look (#29)', () => {
  it('draws every phase of the loop', () => {
    expect([...SKY_PHASES]).toEqual([...PHASES]);
  });

  it('is overcast daylight: brighter than night, but still foggy, grey and moonless', () => {
    const day = lookAt('DAY');
    const night = lookAt('NIGHT');
    expect(day.sky.daylight).toBe(1);
    expect(night.sky.daylight).toBe(0);
    // Pale fog, just as thick: the forest still vanishes at a distance.
    expect(day.fog.brightness).toBeGreaterThan(night.fog.brightness * 3);
    expect(day.fog.density).toBe(night.fog.density);
    expect(day.sky.stars).toBe(0);
    expect(day.sky.moonBrightness).toBe(0);
    expect(day.sky.twilight).toBe(0);
    // A soft key from behind the clouds, near-neutral, and a sky fill that lifts the shadows.
    expect(day.moon.intensity).toBeGreaterThan(night.moon.intensity);
    expect(day.moon.kelvin).toBe(DAYLIGHT_KELVIN);
    expect(day.moon.skyIntensity).toBeGreaterThan(night.moon.skyIntensity);
    // The night stays exactly as signed off.
    expect(night.moon.kelvin).toBe(DEFAULT_LOOK.moon.kelvin);
    expect(night.moon.skyIntensity).toBe(DEFAULT_LOOK.moon.skyIntensity);
    expect(night.moon.cloudShade).toBe(DEFAULT_LOOK.moon.cloudShade);
    expect(night.sky.moonBrightness).toBe(DEFAULT_LOOK.sky.moonBrightness);
  });

  it('eases from day into dusk, picking up dusk’s glow on the way', () => {
    const half = mixSkyPhase(SKY_PHASE_LOOKS.DAY, SKY_PHASE_LOOKS.DUSK, 0.5);
    expect(half.daylight).toBeCloseTo(0.5);
    expect(half.twilight).toBeCloseTo(SKY_PHASE_LOOKS.DUSK.twilight / 2);
    expect(half.twilightAzimuth).toBe(SKY_PHASE_LOOKS.DUSK.twilightAzimuth);
    const back = mixSkyPhase(SKY_PHASE_LOOKS.DAWN, SKY_PHASE_LOOKS.DAY, 1);
    expect(back).toEqual(SKY_PHASE_LOOKS.DAY);
  });

  it('lifts the sky to an overcast deck that stays under the bloom threshold', () => {
    const sky = new NightSky(100);
    const uniforms = (sky.mesh.material as ShaderMaterial).uniforms;
    const zenith = () => (uniforms.uZenith!.value as Color).clone();
    sky.update(lookAt('NIGHT'), 0.016, new Vector3());
    const nightZenith = zenith();
    sky.update(lookAt('DAY'), 0.016, new Vector3());
    const dayZenith = zenith();
    expect(lum(dayZenith)).toBeGreaterThan(lum(nightZenith) * 4);
    for (const name of ['uZenith', 'uHorizon', 'uCloudDark', 'uCloudLit']) {
      const c = uniforms[name]!.value as Color;
      expect(Math.max(c.r, c.g, c.b)).toBeLessThan(DEFAULT_LOOK.post.bloomThreshold);
    }
    expect(uniforms.uMoon!.value).toBe(0);
    expect(uniforms.uStars!.value).toBe(0);
  });

  it('turns the key light to daylight and the sky term to grey over leaf litter', () => {
    const moon = new Moonlight(256, false);
    moon.update(lookAt('NIGHT'));
    const nightSky = moon.sky.color.clone();
    const nightKey = moon.key.color.clone();
    moon.update(lookAt('DAY'));
    expect(moon.sky.color.equals(nightSky)).toBe(false);
    // Daylight is warmer than moonlight: less blue relative to red.
    expect(moon.key.color.b / moon.key.color.r).toBeLessThan(nightKey.b / nightKey.r);
    expect(moon.sky.intensity).toBeCloseTo(lookAt('DAY').moon.skyIntensity);
  });

  it('crossfades the ambience with the same ease as the sky', () => {
    expect(phaseAmbience('NIGHT', 'NIGHT', 1)).toEqual({ DAY: 0, DUSK: 0, NIGHT: 1, DAWN: 0 });
    expect(phaseAmbience('DAY', 'DUSK', 0.25)).toEqual({
      DAY: 0.75,
      DUSK: 0.25,
      NIGHT: 0,
      DAWN: 0,
    });
    expect(phaseAmbience('DAWN', 'DAY', 2)).toEqual({ DAY: 1, DUSK: 0, NIGHT: 0, DAWN: 0 });
    const out = { DAY: 9, DUSK: 9, NIGHT: 9, DAWN: 9 };
    expect(phaseAmbience('NIGHT', 'DAWN', 0.5, out)).toBe(out);
    expect(Object.values(out).reduce((a, b) => a + b, 0)).toBe(1);
  });
});
