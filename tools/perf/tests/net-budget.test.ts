/**
 * #159 acceptance: the wire format's size at a full room (ADR 0027).
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { GLOBAL_BUDGETS } from '../../../apps/client/src/engine/perf/budgets';
import type { WorldData } from '@fch/worldgen';
import { benchWorld, runNetBench } from '../src/net-bench';

let world: WorldData;
beforeAll(() => {
  world = benchWorld();
});

describe('network diet (#159)', () => {
  it('keeps every snapshot at or under 1.5 KB with 10 players moving', async () => {
    for (const rttMs of [0, 150, 300]) {
      const r = await runNetBench({ world, rttMs, chihuahuasPerPlayer: 0, ticks: 400 });
      expect(r.joinBytes.keyframe).toBeLessThanOrEqual(1536);
      expect(r.snapshotBytes.max).toBeLessThanOrEqual(1536);
      // Before #159, every tick was a full msgpack snapshot of several KB.
      expect(r.fullSnapshotMsgpackBytes).toBeGreaterThan(10 * r.snapshotBytes.mean);
    }
  }, 120_000);

  it('averages at most 32 kbps per client over 60 s with 10 players and 40 chihuahuas', async () => {
    // Chihuahuas that stop, start, dash, turn and hop (the default), and the smooth orbit.
    const orbit = await runNetBench({ world, rttMs: 150, chihuahuaMotion: 'orbit' });
    expect(orbit.kbps).toBeLessThanOrEqual(32);
    // The gated run counts a client that mispredicts all the time: one MOTION every second.
    const r = await runNetBench({ world, rttMs: 150 });
    expect(r.chihuahuaMotion).toBe('wander');
    expect(r.resyncsPerSecond).toBe(1);
    expect(r.motionBytesPerSecond).toBeGreaterThan(50);
    expect(r.joinBytes.motion).toBeGreaterThan(50);
    expect(r.ticks).toBe(1200);
    expect(r.chihuahuas).toBe(40);
    expect(r.snapshotBytes.max).toBeLessThanOrEqual(1536);
    expect(r.kbps).toBeLessThanOrEqual(32);
    expect(r.bytesPerSecond).toBeLessThanOrEqual(GLOBAL_BUDGETS.networkDownBytesPerSecond);
  }, 120_000);

  it('stays within 32 kbps at night, every flashlight on and every camera orbiting (#231)', async () => {
    // Lit players send where they look (for their beams), and the bots turn their cameras
    // all the time, standing still too: the worst case for that field.
    const r = await runNetBench({ world, rttMs: 150, lightsOn: true });
    expect(r.kbps).toBeLessThanOrEqual(32);
    expect(r.snapshotBytes.max).toBeLessThanOrEqual(1536);
  }, 120_000);
});
