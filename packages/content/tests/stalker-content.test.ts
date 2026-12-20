import { describe, expect, it } from 'vitest';
import { ContentRegistry } from '../src/registry';
import { loadGameContent } from '../src/game-content';
import PresenceType from '../src/types/presence';
import StopMotionType from '../src/types/stop-motion';

const content = loadGameContent();

describe('stop-motion and presence content (#137)', () => {
  it('defines the Hollowman stop-motion: still holds, sharp snaps, skip-ahead jerks', () => {
    const m = content.require(StopMotionType, 'stop-motion.hollowman');
    // Sharp: a jerk lands within a few frames at 30 fps, and he holds far longer than he moves.
    expect(m.travel.snapSeconds).toBeLessThanOrEqual(0.1);
    expect(m.travel.hold.min).toBeGreaterThan(m.travel.snapSeconds * 4);
    expect(m.travel.skipAhead.chance).toBeGreaterThan(0);
    expect(m.travel.skipAhead.factor).toBeGreaterThan(1);
    expect(m.headTrack.tiltDeg).toBeGreaterThan(0);
    expect(m.eyeTrackDeg).toBeGreaterThan(0);
  });

  it('defines the Hollowman presence: fog, silence and a guttering fire', () => {
    const p = content.require(PresenceType, 'presence.hollowman');
    expect(p.fogDensity).toBeGreaterThan(0);
    expect(p.ambientSilence).toBeGreaterThan(0);
    expect(p.lightGutter.depth).toBeGreaterThan(0);
    expect(p.lightGutter.depth).toBeLessThan(1); // gutters, never goes out
  });

  it('rejects a presence whose inner radius is outside its radius, and a jerk that never moves', () => {
    const bad = new ContentRegistry().addTypes([PresenceType, StopMotionType]);
    expect(() =>
      bad.register([
        {
          id: 'presence.bad',
          radius: 4,
          innerRadius: 6,
          fogDensity: 0,
          fogRadius: 1,
          ambientSilence: 0,
          lightGutter: { depth: 0, hz: 1, band: 1 },
        },
      ]),
    ).toThrow(/innerRadius/);
    const still = structuredClone(content.require(StopMotionType, 'stop-motion.hollowman'));
    const r = new ContentRegistry().addTypes([StopMotionType]).register([
      {
        ...still,
        id: 'stop-motion.still',
        travel: { ...still.travel, step: { min: 0, max: 0 } },
      },
    ]);
    expect(r.validate().map((i) => i.message)).toContain('stop-motion: a jerk must move');
  });
});
