import { emptyInput, INPUT_BUTTON } from '@fch/protocol';
import { createSim, initSim } from '@fch/sim';
import { beforeAll, describe, expect, it } from 'vitest';
import { SINGLE_PLAYER_SEED } from '../src/net/single-player-seed';
import { hideSpot, type HideSpot, lowSpot, withHideLog, withLowLog } from '../src/net/low-log';
import { wantsTestSpawn } from '../src/net/starter-kit';
import { worldForSeed } from '../src/world';
import type { WorldData } from '@fch/worldgen';

describe('?spawn=hide', () => {
  let world: WorldData;
  let spot: HideSpot;
  beforeAll(async () => {
    await initSim();
    const seed = worldForSeed(SINGLE_PLAYER_SEED);
    world = withHideLog(seed);
    spot = hideSpot(seed)!;
  });

  /** Whether the enemy beyond the trunk comes for a player behind it who holds `buttons`. */
  const noticed = (buttons: number) => {
    const sim = createSim({ seed: 'hide', mode: 'SINGLE_PLAYER', world });
    sim.addPlayer('p', { displayName: 'P' });
    sim.setPlayerMotion('p', { ...sim.getPlayerMotion('p')!, ...spot.start });
    const step = (t: number) => {
      sim.applyInput('p', { ...emptyInput(t, sim.tick + 1), yaw: spot.start.yaw, buttons });
      sim.tickOnce();
    };
    for (let t = 1; t <= 10; t++) step(t);
    const enemy = sim.spawnEnemy('enemy.practice-hollowed', spot.enemy, spot.enemy.yaw);
    for (let t = 11; t <= 60; t++) step(t);
    const at = sim.snapshot().entities[enemy]!.transform!;
    return spot.enemy.z + 1 < at.z;
  };

  it('does not hide whoever stands behind the trunk', () => {
    expect(noticed(0)).toBe(true);
  });

  it('hides whoever crouches behind it', () => {
    expect(noticed(INPUT_BUTTON.CROUCH)).toBe(false);
  });
});

/* The test spot to crawl at (#333). */
describe('?spawn=low', () => {
  beforeAll(() => initSim());

  it('is only for test launches', () => {
    expect(wantsTestSpawn('?spawn=low', true)).toBe('low');
    expect(wantsTestSpawn('?spawn=low', false)).toBeNull();
  });

  it('stops whoever walks, and lets whoever crouches through and stand up again', () => {
    const world = withLowLog(worldForSeed(SINGLE_PLAYER_SEED));
    const { start } = lowSpot(worldForSeed(SINGLE_PLAYER_SEED))!;
    const go = (buttons: number) => {
      const sim = createSim({ seed: 'low', mode: 'SINGLE_PLAYER', world });
      sim.addPlayer('p', { displayName: 'P' });
      sim.setPlayerMotion('p', { ...sim.getPlayerMotion('p')!, ...start });
      let held = 0;
      for (let t = 1; t <= 90; t++) {
        // Lets go of crouch half way: under the log.
        const low = t < 45 ? buttons : 0;
        sim.applyInput('p', {
          seq: t,
          tick: sim.tick + 1,
          moveX: 0,
          moveY: 1,
          yaw: start.yaw,
          pitch: 0,
          buttons: low,
        });
        sim.tickOnce();
        if (sim.getPlayerMotion('p')!.cramped && low === 0) held++;
      }
      const p = sim.getPlayerMotion('p')!;
      return { gone: Math.hypot(p.x - start.x, p.z - start.z), low: p.low, held };
    };
    expect(go(0).gone).toBeLessThan(3.5);
    const crawled = go(INPUT_BUTTON.CROUCH);
    expect(crawled.gone).toBeGreaterThan(5);
    expect(crawled.held).toBeGreaterThan(3);
    expect(crawled.low).toBe(0);
  });
});
