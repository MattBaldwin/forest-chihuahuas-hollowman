import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { Moonlight } from '../src/engine/look/lights';
import { cloneLook, DEFAULT_LOOK, mergeLook } from '../src/engine/look/look-settings';
import { cloudDensity, MOON_DIRECTION, NightSky } from '../src/engine/look/night-sky';

describe('night sky', () => {
  it('keeps cloud density in 0..1 and scales coverage with the cover setting', () => {
    const dirs = Array.from({ length: 400 }, (_, i) =>
      new Vector3(Math.cos(i * 2.4), 0.2 + (i % 7) * 0.1, Math.sin(i * 2.4)).normalize(),
    );
    const mean = (cover: number) =>
      dirs.reduce((s, d) => {
        const c = cloudDensity(d, 10, cover, 0.01);
        expect(c).toBeGreaterThanOrEqual(0);
        expect(c).toBeLessThanOrEqual(1);
        return s + c;
      }, 0) / dirs.length;
    expect(mean(0)).toBeLessThan(0.05);
    expect(mean(1)).toBeGreaterThan(0.95);
    const half = mean(0.55);
    expect(half).toBeGreaterThan(0.2);
    expect(half).toBeLessThan(0.8);
  });

  it('drifts: the cloud over the moon changes over time', () => {
    const samples = new Set<number>();
    for (let t = 0; t < 600; t += 20) {
      samples.add(Math.round(cloudDensity(MOON_DIRECTION, t, 0.55, 0.012) * 10));
    }
    expect(samples.size).toBeGreaterThan(2);
  });

  it('places the moon above the horizon and follows the camera', () => {
    expect(MOON_DIRECTION.length()).toBeCloseTo(1, 6);
    expect(MOON_DIRECTION.y).toBeGreaterThan(0.3);
    const sky = new NightSky(100);
    sky.update(DEFAULT_LOOK, 0.016, new Vector3(3, 2, -4));
    expect(sky.mesh.position.toArray()).toEqual([3, 2, -4]);
    expect(sky.moonCover).toBeGreaterThanOrEqual(0);
    expect(sky.moonCover).toBeLessThanOrEqual(1);
  });
});

describe('moonlight', () => {
  it('shines from the moon and dims when cloud covers it', () => {
    const moon = new Moonlight(512, true);
    moon.follow(5, 5);
    const dir = moon.key.position.clone().sub(moon.key.target.position).normalize();
    expect(dir.distanceTo(MOON_DIRECTION)).toBeLessThan(1e-6);
    const look = cloneLook(DEFAULT_LOOK);
    moon.update(look, 0);
    const clear = moon.key.intensity;
    moon.update(look, 1);
    expect(moon.key.intensity).toBeCloseTo(clear * (1 - look.moon.cloudShade), 6);
  });

  it('accepts old look exports without the new sky fields', () => {
    const merged = mergeLook(DEFAULT_LOOK, { moon: { intensity: 0.3 } });
    expect(merged.moon.intensity).toBe(0.3);
    expect(merged.sky).toEqual(DEFAULT_LOOK.sky);
  });
});
