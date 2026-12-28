import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import * as simModule from '@fch/sim';
import { describe, expect, it } from 'vitest';
import { LOCAL_PLAYER_ID, LocalGameHost } from '../src/net/local-host';
import { wantsTestSpawn } from '../src/net/starter-kit';
import { worldForSeed } from '../src/world';

/** Start single player with `spawnNear`, and return the enemies standing in it. */
async function startWith(spawnNear: string) {
  const world = worldForSeed('client-terrain');
  let sim: simModule.Sim | null = null;
  const host = new LocalGameHost(
    { seed: 'client-terrain', displayName: 'Solo', world, spawnNear },
    () => {},
    () => 0,
  );
  await host.start(
    { initSim: simModule.initSim, createSim: (options) => (sim = simModule.createSim(options)) },
    false,
  );
  const s = (sim as simModule.Sim | null)!;
  const me = s.getPlayerMotion(LOCAL_PLAYER_ID)!;
  const enemies = Object.values(s.snapshot().entities).filter((e) => e.kind === 'ENEMY');
  host.stop();
  return { me, enemies };
}

/** Every source file under `dir`. */
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return sources(path);
    return /\.tsx?$/.test(name) ? [path] : [];
  });
}

describe('?spawn=enemy.<id> (#353: a first fight with nobody else in the game)', () => {
  it('is honoured only behind the test-kit switch, like the other test spawns', () => {
    expect(wantsTestSpawn('?kit=1&spawn=enemy.hollowed', true)).toBe('enemy.hollowed');
    expect(wantsTestSpawn('?kit=1&spawn=enemy.hollowed', false)).toBeNull();
    expect(wantsTestSpawn('?kit=1&spawn=enemy.', true)).toBeNull();
  });

  it('places that enemy straight ahead of the player in single player', async () => {
    const { me, enemies } = await startWith('enemy.hollowed');
    expect(enemies).toHaveLength(1);
    const e = enemies[0]!;
    // Forward is (−sin yaw, −cos yaw): the enemy is on that line, a step or two away.
    const at = e.transform!;
    const [dx, dz] = [at.x - me.x, at.z - me.z];
    const ahead = -Math.sin(me.yaw) * dx - Math.cos(me.yaw) * dz;
    const aside = Math.cos(me.yaw) * dx - Math.sin(me.yaw) * dz;
    expect(ahead).toBeGreaterThan(1);
    expect(Math.abs(aside)).toBeLessThan(0.01);
  });

  it('ignores an id that is no enemy, quietly', async () => {
    const { enemies } = await startWith('enemy.no-such-thing');
    expect(enemies).toHaveLength(0);
  });

  it('is never reachable on a server: only the local host reads it', () => {
    const root = join(__dirname, '../../..');
    const reading = (dir: string, pattern: RegExp) =>
      sources(join(root, dir))
        .filter((f) => pattern.test(readFileSync(f, 'utf8')))
        .map((f) => f.slice(root.length + 1))
        .sort();
    // No server reads the switch at all.
    expect(reading('apps/server/src', /spawnNear|wantsTestSpawn/)).toEqual([]);
    // What is spawned goes only to the local host. (The scene reads the switch too, on the
    // playable branch, to mirror a test trunk into its own copy of the world, #333: it spawns
    // nothing.)
    expect(reading('apps/client/src', /spawnNear/)).toEqual([
      'apps/client/src/net/create-transport.ts',
      'apps/client/src/net/local-host.ts',
    ]);
    // And the transport hands it only to the local host's options.
    const transport = readFileSync(join(root, 'apps/client/src/net/create-transport.ts'), 'utf8');
    expect(transport.match(/spawnNear/g)).toHaveLength(1);
  });
});
