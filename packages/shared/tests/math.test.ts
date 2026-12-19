import { describe, expect, it } from 'vitest';
import {
  TAU,
  angleDelta,
  clamp,
  damp,
  distance2D,
  distance3D,
  dot2,
  dot3,
  isInViewCone,
  length3,
  lerp,
  smoothstep,
  wrapAngle,
} from '../src/math';

const v = (x: number, y: number, z: number) => ({ x, y, z });
const DEG = Math.PI / 180;

describe('scalar helpers', () => {
  it('clamp', () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-1, 0, 10)).toBe(0);
    expect(clamp(11, 0, 10)).toBe(10);
  });

  it('lerp', () => {
    expect(lerp(0, 10, 0)).toBe(0);
    expect(lerp(0, 10, 0.25)).toBe(2.5);
    expect(lerp(0, 10, 1)).toBe(10);
  });

  it('damp is frame-rate independent', () => {
    const oneStep = damp(0, 1, 5, 0.1);
    let twoSteps = damp(0, 1, 5, 0.05);
    twoSteps = damp(twoSteps, 1, 5, 0.05);
    expect(oneStep).toBeCloseTo(twoSteps, 12);
    expect(damp(3, 7, 5, 0)).toBe(3);
    expect(damp(3, 7, 1000, 10)).toBeCloseTo(7, 10);
  });

  it('smoothstep', () => {
    expect(smoothstep(0, 1, -1)).toBe(0);
    expect(smoothstep(0, 1, 0.5)).toBe(0.5);
    expect(smoothstep(0, 1, 2)).toBe(1);
    expect(smoothstep(0, 1, 0.25)).toBeCloseTo(0.15625, 12);
    expect(smoothstep(2, 2, 1)).toBe(0);
    expect(smoothstep(2, 2, 2)).toBe(1);
  });

  it('wrapAngle maps into (-PI, PI]', () => {
    expect(wrapAngle(0)).toBe(0);
    expect(wrapAngle(Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(wrapAngle(-Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(wrapAngle(TAU + 0.5)).toBeCloseTo(0.5, 12);
    expect(wrapAngle(-TAU - 0.5)).toBeCloseTo(-0.5, 12);
    expect(wrapAngle(3 * Math.PI)).toBeCloseTo(Math.PI, 12);
  });

  it('angleDelta takes the short way round', () => {
    expect(angleDelta(170 * DEG, -170 * DEG)).toBeCloseTo(20 * DEG, 12);
    expect(angleDelta(-170 * DEG, 170 * DEG)).toBeCloseTo(-20 * DEG, 12);
  });
});

describe('vector helpers', () => {
  it('distances, dots and length', () => {
    expect(distance2D({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
    expect(distance3D(v(1, 2, 3), v(1, 2, 3))).toBe(0);
    expect(distance3D(v(0, 0, 0), v(2, 3, 6))).toBe(7);
    expect(dot2({ x: 1, y: 2 }, { x: 3, y: 4 })).toBe(11);
    expect(dot3(v(1, 2, 3), v(4, 5, 6))).toBe(32);
    expect(length3(v(2, 3, 6))).toBe(7);
  });
});

describe('isInViewCone', () => {
  const origin = v(0, 0, 0);
  const forward = v(0, 0, -1);

  it('sees a target straight ahead within range', () => {
    expect(isInViewCone(origin, forward, v(0, 0, -5), 30 * DEG, 10)).toBe(true);
  });

  it('does not see a target beyond maxDist', () => {
    expect(isInViewCone(origin, forward, v(0, 0, -11), 30 * DEG, 10)).toBe(false);
  });

  it('sees a target exactly at maxDist', () => {
    expect(isInViewCone(origin, forward, v(0, 0, -10), 30 * DEG, 10)).toBe(true);
  });

  it('does not see a target behind', () => {
    expect(isInViewCone(origin, forward, v(0, 0, 5), 30 * DEG, 10)).toBe(false);
  });

  it('respects the half-angle boundary', () => {
    const inside = v(Math.tan(29 * DEG), 0, -1);
    const outside = v(Math.tan(31 * DEG), 0, -1);
    expect(isInViewCone(origin, forward, inside, 30 * DEG, 10)).toBe(true);
    expect(isInViewCone(origin, forward, outside, 30 * DEG, 10)).toBe(false);
  });

  it('does not require a normalized forward vector and works from any origin', () => {
    expect(isInViewCone(v(10, 2, 10), v(0, 0, -50), v(10, 2, 5), 10 * DEG, 10)).toBe(true);
  });

  it('works in 3D (vertical offsets count)', () => {
    expect(isInViewCone(origin, forward, v(0, 5, -5), 30 * DEG, 10)).toBe(false);
    expect(isInViewCone(origin, forward, v(0, 5, -5), 46 * DEG, 10)).toBe(true);
  });

  it('a zero forward vector sees nothing', () => {
    expect(isInViewCone(origin, v(0, 0, 0), v(0, 0, -1), 90 * DEG, 10)).toBe(false);
  });

  it('a target at the origin is seen', () => {
    expect(isInViewCone(origin, forward, origin, 1 * DEG, 10)).toBe(true);
  });

  it('a half-angle of PI or more sees all around; a negative one sees nothing', () => {
    expect(isInViewCone(origin, forward, v(0, 0, 5), Math.PI, 10)).toBe(true);
    expect(isInViewCone(origin, forward, v(0, 0, -5), -0.1, 10)).toBe(false);
  });
});
