import { EnemyType, loadGameContent } from '@fch/content';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND, type StaticPrimitive } from '../src/physics/static-world';
import { createSim } from '../src/sim';

/*
 * A patroller held by something the nav grid does not know (#315). Its path says the way is clear,
 * so finding it again leads back into the same thing: it must give that walk up.
 */

const CONTENT = loadGameContent().register([
  EnemyType.define({
    id: 'enemy.test-walker',
    name: 'Walker',
    healthMax: 60,
    model: 'models/test',
    xpTier: 1,
  }),
]);
const HERE = { x: 60, z: -60 };

/** The longest it wants to walk without getting anywhere, in ticks, over `ticks`. */
function longestPush(seed: string, ticks: number): number {
  // Low walls all round: it sees over them to where its rounds go, and cannot step up.
  const wall = (dx: number, dz: number): StaticPrimitive => ({
    shape: { type: 'BOX', halfExtents: { x: dx ? 0.2 : 3, y: 0.5, z: dz ? 0.2 : 3 } },
    position: { x: HERE.x + dx, y: 0.5, z: HERE.z + dz },
  });
  const sim = createSim({
    seed,
    mode: 'MULTIPLAYER',
    content: CONTENT,
    staticWorld: {
      ...FLAT_GROUND,
      primitives: [wall(1.4, 0), wall(-1.4, 0), wall(0, 1.4), wall(0, -1.4)],
    },
  });
  sim.addPlayer('p', { displayName: 'P' });
  const eid = sim.spawnEnemy('enemy.test-walker', HERE);
  let [most, pushing] = [0, 0];
  let was = { x: Infinity, z: 0 };
  for (let i = 0; i < ticks; i++) {
    sim.tickOnce();
    const { transform, velocity } = sim.snapshot().entities[eid]!;
    const now = { x: transform!.x, z: transform!.z };
    const held = Math.hypot(now.x - was.x, now.z - was.z) < 1e-3;
    pushing = held && Math.hypot(velocity!.x, velocity!.z) > 0.1 ? pushing + 1 : 0;
    most = Math.max(most, pushing);
    was = now;
  }
  return most;
}

describe('a patroller held by what is not on its map', () => {
  it.each(['a', 'b', 'c'])('gives up and goes somewhere else within three seconds: %s', (seed) => {
    const most = longestPush(seed, 1200);
    // It does run into the wall: otherwise this shows nothing.
    expect(most).toBeGreaterThan(20);
    expect(most).toBeLessThanOrEqual(60);
  });
});
