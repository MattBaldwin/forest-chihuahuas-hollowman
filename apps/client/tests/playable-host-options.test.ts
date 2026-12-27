import { describe, expect, it } from 'vitest';
import { LocalGameHost, type SimModule } from '../src/net/local-host';

/*
 * Playable build 1 (#393): the single-player host hands the build's enemy numbers to the sim. The
 * browser's worker goes through this host; `enemiesPerPlayer` once stopped here, and the owner's
 * build had three Hollowed by day where one was meant.
 */
describe('the single-player host passes the playable build enemy options on', () => {
  it('per player and the spawn tuning reach createSim', async () => {
    let seen: Record<string, unknown> | null = null;
    const stop = new Error('stop after createSim');
    const module = {
      initSim: () => Promise.resolve(),
      createSim: (options: Record<string, unknown>) => {
        seen = options;
        throw stop;
      },
    } as unknown as SimModule;
    const tuning = { campClearRadius: 30, graceSeconds: 120, visitPlayer: true };
    const host = new LocalGameHost(
      {
        seed: 'host-options',
        lootSeed: 'host-options',
        displayName: 'Ann',
        enemySpawns: true,
        enemySpawnTuning: tuning,
        enemiesPerPlayer: 1,
      },
      () => {},
    );
    await expect(host.start(module, false)).rejects.toBe(stop);
    expect(seen).not.toBeNull();
    expect(seen!['enemySpawnTuning']).toEqual(tuning);
    expect(seen!['config']).toEqual({ ai: { population: { perPlayer: 1 } } });
  });
});
