import { describe, expect, it } from 'vitest';
import { createRng } from '@fch/shared';
import {
  ambientVolume,
  createJerk,
  createStalker,
  edgeProximity,
  lightGutter,
  nearestIndex,
  presenceStrength,
  snapEase,
  stepJerk,
  stepStalker,
  type PresenceConfig,
  type StopMotionConfig,
} from '../src';

const CFG: StopMotionConfig = {
  travel: {
    hold: { min: 0.4, max: 1.6 },
    snapSeconds: 0.066,
    step: { min: 0.5, max: 1.4 },
    skipAhead: { chance: 0.25, factor: 2.2 },
    stopDistance: 1.6,
  },
  headTrack: {
    hold: { min: 0.7, max: 2.4 },
    snapSeconds: 0.1,
    maxYawDeg: 75,
    maxPitchDeg: 30,
    tiltDeg: 24,
    range: 40,
  },
  eyeTrackDeg: 14,
  fingerFlex: {
    hold: { min: 0.25, max: 1.3 },
    snapSeconds: 0.05,
    amount: { min: 0.05, max: 0.85 },
  },
};

const PRESENCE: PresenceConfig = {
  radius: 18,
  innerRadius: 6,
  fogDensity: 0.2,
  fogRadius: 6,
  ambientSilence: 1,
  lightGutter: { depth: 0.45, hz: 1.6, band: 3 },
};

const DT = 1 / 30;

/** Run a stalker toward a goal; return its ground position every tick. */
function run(seed: string, ticks: number, cfg = CFG) {
  const s = createStalker(seed, { x: 0, z: -20, yaw: 0 }, 8, cfg);
  const out: { x: number; z: number; snapped: boolean }[] = [];
  for (let i = 0; i < ticks; i++) {
    const { snapped } = stepStalker(s, cfg, {
      dt: DT,
      goal: { x: 0, z: 0 },
      headPosition: { x: s.travel.value[0]!, y: 2.6, z: s.travel.value[1]! },
      players: [{ x: 1, y: 1.6, z: 0 }],
    });
    out.push({ x: s.travel.value[0]!, z: s.travel.value[1]!, snapped });
  }
  return { s, out };
}

describe('stop-motion jerks', () => {
  it('holds perfectly still between jerks, then snaps in at most a few frames', () => {
    const { out } = run('hold', 900);
    let moving = 0;
    let longestMove = 0;
    let stillTicks = 0;
    for (let i = 1; i < out.length; i++) {
      const moved = out[i]!.z !== out[i - 1]!.z || out[i]!.x !== out[i - 1]!.x;
      if (moved) {
        moving++;
        longestMove = Math.max(longestMove, moving);
      } else {
        moving = 0;
        stillTicks++;
      }
    }
    // A jerk lasts snapSeconds (2 frames at 30 fps), never a walk.
    expect(longestMove).toBeLessThanOrEqual(Math.ceil(CFG.travel.snapSeconds / DT) + 1);
    // He spends most of his time dead still.
    expect(stillTicks / out.length).toBeGreaterThan(0.8);
  });

  it('front-loads each snap: the first frame covers most of the jerk', () => {
    expect(snapEase(0.5)).toBeGreaterThan(0.8);
    expect(snapEase(0)).toBe(0);
    expect(snapEase(2)).toBe(1);
  });

  it('sometimes skips ahead: some jerks cover more than the normal maximum step', () => {
    const s = createStalker('skip', { x: 0, z: -200, yaw: 0 }, 1, CFG);
    const steps: number[] = [];
    let start = s.travel.value[1]!;
    for (let i = 0; i < 30 * 120; i++) {
      const { snapped } = stepStalker(s, CFG, {
        dt: DT,
        goal: { x: 0, z: 0 },
        headPosition: { x: 0, y: 2.6, z: s.travel.value[1]! },
        players: [],
      });
      if (snapped && i > 0) {
        steps.push(s.travel.to[1]! - s.travel.from[1]!);
        start = s.travel.from[1]!;
      }
    }
    expect(start).toBeLessThan(0);
    const max = CFG.travel.step.max;
    expect(steps.some((d) => d > max + 1e-9)).toBe(true);
    expect(steps.every((d) => d <= max * CFG.travel.skipAhead.factor + 1e-9)).toBe(true);
    expect(steps.every((d) => d >= CFG.travel.step.min - 1e-9)).toBe(true);
  });

  it('stops short of the goal and faces it', () => {
    const { s } = run('arrive', 30 * 60);
    expect(Math.hypot(s.travel.value[0]!, s.travel.value[1]!)).toBeCloseTo(
      CFG.travel.stopDistance,
      5,
    );
    expect(s.travel.value[2]).toBeCloseTo(0, 5); // facing +z, toward the goal
  });

  it('is deterministic for a seed', () => {
    expect(run('same', 300).out).toEqual(run('same', 300).out);
    expect(run('same', 300).out).not.toEqual(run('other', 300).out);
  });

  it('keeps a held value exactly unchanged and keeps holding when there is no target', () => {
    const j = createJerk([1, 2], 0.5);
    const rng = createRng('j');
    expect(stepJerk(j, { hold: { min: 1, max: 1 }, snapSeconds: 0 }, 0.2, rng, () => [5, 5])).toBe(
      false,
    );
    expect(j.value).toEqual([1, 2]);
    expect(stepJerk(j, { hold: { min: 1, max: 1 }, snapSeconds: 0 }, 0.4, rng, () => null)).toBe(
      false,
    );
    expect(j.holdLeft).toBe(1);
    expect(j.value).toEqual([1, 2]);
    // A zero-length snap lands within its tick.
    j.holdLeft = 0;
    expect(stepJerk(j, { hold: { min: 1, max: 1 }, snapSeconds: 0 }, 0.01, rng, () => [5, 6])).toBe(
      true,
    );
    expect(j.value).toEqual([5, 6]);
  });
});

describe('head, eyes and fingers', () => {
  it('turns the head toward the nearest player, always cocked, and the eyes follow', () => {
    const s = createStalker('head', { x: 0, z: 0, yaw: 0 }, 8, CFG);
    // A near player to his right (+x), a far one straight ahead.
    const players = [
      { x: 0, y: 1.6, z: 30 },
      { x: 6, y: 1.6, z: 2 },
    ];
    for (let i = 0; i < 30 * 6; i++) {
      stepStalker(s, CFG, { dt: DT, goal: null, headPosition: { x: 0, y: 2.6, z: 0 }, players });
    }
    expect(s.tracked).toBe(1);
    const [yaw, pitch, roll] = s.head.value as [number, number, number];
    expect(yaw).toBeGreaterThan(0.9); // turned well toward +x
    expect(pitch).toBeLessThan(0); // looking down at a shorter player
    expect(Math.abs(roll)).toBeGreaterThanOrEqual(
      ((CFG.headTrack.tiltDeg / 3) * Math.PI) / 180 - 1e-9,
    );
    // The eyes make up what the head has not turned, within their range.
    const target = Math.atan2(6, 2);
    expect(Math.abs(yaw + s.eyes[0] - target)).toBeLessThan(Math.abs(yaw - target) + 1e-9);
    expect(Math.abs(s.eyes[0])).toBeLessThanOrEqual((CFG.eyeTrackDeg * Math.PI) / 180 + 1e-9);
  });

  it('ignores players out of range', () => {
    expect(nearestIndex({ x: 0, y: 0, z: 0 }, [{ x: 50, y: 0, z: 0 }], 40)).toBe(-1);
    expect(
      nearestIndex({ x: 0, y: 0, z: 0 }, [
        { x: 5, y: 0, z: 0 },
        { x: 2, y: 0, z: 0 },
      ]),
    ).toBe(1);
  });

  it('flexes fingers within their range, in jerks', () => {
    const s = createStalker('fingers', { x: 0, z: 0, yaw: 0 }, 8, CFG);
    const seen = new Set<string>();
    for (let i = 0; i < 30 * 10; i++) {
      stepStalker(s, CFG, {
        dt: DT,
        goal: null,
        headPosition: { x: 0, y: 2.6, z: 0 },
        players: [],
      });
      if (s.fingers.snapT < 0) seen.add(s.fingers.value.join(','));
      for (const v of s.fingers.value) {
        expect(v).toBeGreaterThanOrEqual(CFG.fingerFlex.amount.min - 1e-9);
        expect(v).toBeLessThanOrEqual(CFG.fingerFlex.amount.max + 1e-9);
      }
    }
    expect(seen.size).toBeGreaterThan(4);
  });
});

describe('presence', () => {
  it('fades in from the radius to full strength inside the inner radius', () => {
    expect(presenceStrength(PRESENCE, 30)).toBe(0);
    expect(presenceStrength(PRESENCE, 18)).toBe(0);
    expect(presenceStrength(PRESENCE, 12)).toBeCloseTo(0.5);
    expect(presenceStrength(PRESENCE, 3)).toBe(1);
    expect(ambientVolume(PRESENCE, 3)).toBe(0); // the insects go silent
    expect(ambientVolume(PRESENCE, 40)).toBe(1);
  });

  it('gutters a light only while the source is near its edge, and never puts it out', () => {
    const R = 9;
    let min = 1;
    for (let t = 0; t < 10; t += 0.01) {
      const g = lightGutter(PRESENCE, R + 0.5, R, t);
      min = Math.min(min, g);
      expect(g).toBeGreaterThanOrEqual(1 - PRESENCE.lightGutter.depth - 1e-9);
      expect(g).toBeLessThanOrEqual(1);
      expect(lightGutter(PRESENCE, R + 10, R, t)).toBe(1);
    }
    expect(min).toBeLessThan(0.75);
    expect(edgeProximity(PRESENCE, R, R)).toBe(1);
    expect(edgeProximity(PRESENCE, R + 3, R)).toBe(0);
  });
});
