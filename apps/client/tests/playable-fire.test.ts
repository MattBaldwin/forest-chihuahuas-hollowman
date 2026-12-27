import { createSim, initSim, type Sim } from '@fch/sim';
import { sampleHeightmap, stampWorld, type WorldData, type WorldStamp } from '@fch/worldgen';
import { beforeAll, describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import { SINGLE_PLAYER_SEED } from '../src/net/single-player-seed';
import written from '../src/scenes/look-trial/stamp.json';
import { worldForSeed } from '../src/world';

/*
 * Playable build 1 (#393): the camp fire carries a careful player through the first night and
 * not an idle one. Day 600 s and dusk 150 s, so dark comes 750 s in; the night is 270 s and the
 * dawn 45 s. The careful player feeds it the wood a short walk from camp gives (three, handed
 * over here) whenever it runs low; the idle one never does.
 */
const TPS = 20;
const DARK = 750;
const MORNING = 750 + 270 + 45;

describe('playable build 1: the first night by the fire', () => {
  let world: WorldData;
  beforeAll(async () => {
    await initSim();
    world = stampWorld(worldForSeed(SINGLE_PLAYER_SEED), written as unknown as WorldStamp);
  });

  const start = (): { sim: Sim; me: number } => {
    const sim = createSim({
      seed: SINGLE_PLAYER_SEED,
      lootSeed: 'fire',
      mode: 'SINGLE_PLAYER',
      content: gameContent(),
      world,
      containersOn: true,
      campfireOn: true,
      downedRulesOn: true,
      enemySpawns: true,
      nightWavesOn: true,
      enemySpawnTuning: { campClearRadius: 30, graceSeconds: 120, visitPlayer: true },
      config: { ai: { population: { perPlayer: 1 } } },
    });
    const me = sim.addPlayer('ann', { displayName: 'Ann' });
    const y = sampleHeightmap(world.heightmap, 1.8, 0) + 0.05;
    sim.setPlayerMotion('ann', {
      ...sim.getPlayerMotion('ann')!,
      x: 1.8,
      y,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
    });
    return { sim, me };
  };

  const night = (careful: boolean) => {
    const { sim, me } = start();
    const fire = sim.campfire!;
    if (careful) sim.giveItem('ann', 'item.wood', 3);
    let seq = 0;
    let litAtDark = false;
    let outAt = -1;
    let feeds = 0;
    let downs = 0;
    let wasDown = false;
    for (let t = 0; t < MORNING * TPS; t++) {
      sim.applyInput('ann', {
        moveX: 0,
        moveY: 0,
        yaw: 0,
        pitch: 0,
        buttons: 0,
        seq: ++seq,
        tick: sim.tick + 1,
      });
      sim.tickOnce();
      if (t % TPS) continue;
      const s = t / TPS;
      const st = fire.state();
      if (s === DARK) litAtDark = st.lit;
      if (!st.lit && outAt < 0) outAt = s;
      if (careful && s >= DARK - 60 && st.lit && st.fuel < 60) {
        const r = sim.handleIntent('ann', { type: 'ADD_FUEL', itemId: 'item.wood' });
        if (r === null || (r as { ok?: boolean }).ok) feeds++;
      }
      const action = sim.snapshot().entities[me]?.combat?.action;
      const down = action === 'DOWNED' || action === 'DEFEATED';
      if (down && !wasDown) downs++;
      wasDown = down;
    }
    return { litAtDark, outAt, feeds, downs };
  };

  it('an idle player’s fire is still lit at dark and out within about a minute after', () => {
    const r = night(false);
    console.log('idle', JSON.stringify(r));
    expect(r.litAtDark).toBe(true);
    expect(r.outAt).toBeGreaterThan(DARK);
    expect(r.outAt).toBeLessThan(DARK + 90);
  }, 120_000);

  it('a careful player keeps it lit till morning with two or three feeds', () => {
    const r = night(true);
    console.log('careful', JSON.stringify(r));
    expect(r.outAt).toBe(-1);
    expect(r.feeds).toBeGreaterThanOrEqual(2);
    expect(r.feeds).toBeLessThanOrEqual(3);
  }, 120_000);
});
