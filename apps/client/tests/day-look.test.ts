import { ZoneType } from '@fch/content';
import { PHASES } from '@fch/protocol';
import { type Color, type ShaderMaterial, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import { Moonlight } from '../src/engine/look/lights';
import { cloneLook, DEFAULT_LOOK } from '../src/engine/look/look-settings';
import { NightSky } from '../src/engine/look/night-sky';
import {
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
  it('dims the flashlight alike on a landscape and an upright phone, all through dusk and dawn', () => {
    const base = DEFAULT_LOOK.flashlight;
    for (const [from, to, sign] of [
      ['DAY', 'DUSK', 1],
      ['DUSK', 'NIGHT', 0],
      ['NIGHT', 'DAWN', 0],
      ['DAWN', 'DAY', -1],
    ] as const) {
      let last = Number.NaN;
      for (let i = 0; i <= 20; i++) {
        const phase = mixSkyPhase(SKY_PHASE_LOOKS[from], SKY_PHASE_LOOKS[to], i / 20);
        const f = resolveLook(DEFAULT_LOOK, camp(), phase, cloneLook(DEFAULT_LOOK)).flashlight;
        const share = f.upright.intensity / base.upright.intensity;
        expect(share).toBeCloseTo(f.intensity / base.intensity, 6);
        // One steady ramp: no step to see, and never brighter than at night.
        expect(share).toBeLessThanOrEqual(1);
        if (i > 0) {
          expect(Math.abs(share - last)).toBeLessThan(0.05);
          expect(Math.sign(Math.round((share - last) * 1e6))).toBe(sign);
        }
        last = share;
      }
    }
  });

  it('draws every phase of the loop', () => {
    expect([...SKY_PHASES]).toEqual([...PHASES]);
  });

  it('is clear sunlit daylight: no fog wall, distance fades into haze, and no moon (#259)', () => {
    const day = lookAt('DAY');
    const night = lookAt('NIGHT');
    expect(day.sky.daylight).toBe(1);
    expect(night.sky.daylight).toBe(0);
    // Fog is a local effect by day: under a tenth of the night's. The haze lets the eye travel.
    expect(day.fog.density).toBeLessThan(night.fog.density / 10);
    expect(day.day.hazeDistance).toBeGreaterThan(150);
    expect(day.day.shafts).toBeGreaterThan(0);
    expect(night.day.shafts).toBe(0);
    // Dread sits in the shade: closed canopy takes most of the light.
    expect(day.day.shade).toBeGreaterThanOrEqual(0.6);
    expect(day.sky.stars).toBe(0);
    expect(day.sky.moonBrightness).toBe(0);
    expect(day.sky.twilight).toBe(0);
    // Sunlight, and a sky fill that lifts the shadows.
    expect(day.moon.intensity).toBeGreaterThan(night.moon.intensity);
    expect(day.moon.skyIntensity).toBeGreaterThan(night.moon.skyIntensity);
    // Sunlight drowns a flashlight.
    expect(day.flashlight.intensity).toBeLessThan(night.flashlight.intensity * 0.15);
    // On a phone held upright too: its own beam was left at full, a bright disc by the player (#259).
    expect(day.flashlight.upright.intensity).toBeLessThan(
      night.flashlight.upright.intensity * 0.15,
    );
    // The night stays exactly as signed off.
    expect(night.flashlight).toEqual(DEFAULT_LOOK.flashlight);
    expect(night.fog.density).toBe(camp().fogDensity);
    expect(night.post.grade).toEqual(DEFAULT_LOOK.post.grade);
    expect(night.moon.kelvin).toBe(DEFAULT_LOOK.moon.kelvin);
    expect(night.moon.skyIntensity).toBe(DEFAULT_LOOK.moon.skyIntensity);
    expect(night.moon.cloudShade).toBe(DEFAULT_LOOK.moon.cloudShade);
    expect(night.sky.moonBrightness).toBe(DEFAULT_LOOK.sky.moonBrightness);
  });

  it('drains the colour and the sun from the outer rings (bible → Forest composition)', () => {
    const zones = gameContent()
      .all(ZoneType)
      .sort((a, b) => a.ring - b.ring);
    const at = (r: number) =>
      resolveLook(
        DEFAULT_LOOK,
        new ZoneAir(zones).at(r),
        SKY_PHASE_LOOKS.DAY,
        cloneLook(DEFAULT_LOOK),
      );
    const lush = at(100);
    const dead = at(835);
    expect(dead.post.grade.saturation).toBeLessThan(lush.post.grade.saturation * 0.6);
    expect(dead.moon.intensity).toBeLessThan(lush.moon.intensity);
    expect(dead.sky.cloudCover).toBeGreaterThan(lush.sky.cloudCover);
  });

  it('eases from day into dusk, picking up dusk’s glow on the way', () => {
    const half = mixSkyPhase(SKY_PHASE_LOOKS.DAY, SKY_PHASE_LOOKS.DUSK, 0.5);
    expect(half.daylight).toBeCloseTo(0.5);
    expect(half.twilight).toBeCloseTo(SKY_PHASE_LOOKS.DUSK.twilight / 2);
    expect(half.twilightAzimuth).toBe(SKY_PHASE_LOOKS.DUSK.twilightAzimuth);
    const back = mixSkyPhase(SKY_PHASE_LOOKS.DAWN, SKY_PHASE_LOOKS.DAY, 1);
    expect(back).toEqual(SKY_PHASE_LOOKS.DAY);
  });

  it('lifts the sky to daylight that stays under the bloom threshold', () => {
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

  it('turns the key light to sunlight and the sky term to blue over green', () => {
    const moon = new Moonlight(256, false);
    moon.update(lookAt('NIGHT'));
    const nightSky = moon.sky.color.clone();
    const nightKey = moon.key.color.clone();
    // A closed summer canopy still lets some moonlight down; the sun's shadows are full.
    expect(moon.key.shadow.intensity).toBe(0.5);
    moon.update(lookAt('DAY'));
    expect(moon.sky.color.equals(nightSky)).toBe(false);
    expect(moon.key.shadow.intensity).toBe(1);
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
