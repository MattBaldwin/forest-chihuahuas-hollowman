import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ResourceNodeType } from '@fch/content';
import {
  stampWorld,
  sampleHeightmap,
  TerrainQueries,
  type WorldData,
  type WorldStamp,
} from '@fch/worldgen';
import { containerSites } from '@fch/sim/loot-sites';
import { Texture } from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { gameContent } from '../src/content';
import { QUALITY_PRESETS } from '../src/engine/quality';
import { SINGLE_PLAYER_SEED } from '../src/net/single-player-seed';
import { readBody } from '../src/scenes/look-trial/body';
import { drawnHeight } from '../src/scenes/look-trial/ground';
import { drawnPart } from './drawn-part';
import written from '../src/scenes/look-trial/stamp.json';
import { WOOD } from '../src/scenes/look-trial/steer';
import { worldForSeed } from '../src/world';

/** Only where things stand matters here, and painting the textures takes most of the time. */
vi.mock('../src/scenes/look-trial/textures', async (original) => {
  const { Texture } = await import('three');
  const real = Object.entries(await original<object>());
  const none = Object.fromEntries(
    real.map(([name, v]) => [name, typeof v === 'function' ? () => new Texture() : (v as unknown)]),
  );
  const all = new Proxy({}, { get: () => new Texture() });
  return { ...none, painting: () => ({ next: () => ({ done: true, value: all }) }) };
});

const place = written as unknown as WorldStamp;
const made = async (level: 'MEDIUM' | 'LOW', pause?: () => Promise<void>): Promise<WorldStamp> => {
  const { LookTrial } = await import('../src/scenes/look-trial/look-trial');
  const still = (name: string) => ({
    shape: readBody(
      new Uint8Array(readFileSync(resolve(__dirname, `../src/scenes/look-trial/${name}.bin`)))
        .buffer,
    ).geometry,
    paint: { color: new Texture(), relief: new Texture() },
  });
  const figures = {
    standing: still('hollowed-standing'),
    sitting: still('hollowed-sitting'),
    guardian: still('guardian'),
  };
  const player = { dispose: () => undefined } as never;
  if (!pause) return new LookTrial(QUALITY_PRESETS[level], player, figures).stamp(drawnPart);
  return (await LookTrial.build(QUALITY_PRESETS[level], player, figures, pause)).stamp(drawnPart);
};
const inWood = (x: number, z: number) =>
  Math.hypot((x - WOOD.x) / WOOD.rx, (z - WOOD.z) / WOOD.rz) < 1;

describe('the trial’s place in the world the simulation runs in', () => {
  let drawn: WorldStamp;
  beforeAll(async () => {
    drawn = JSON.parse(JSON.stringify(await made('MEDIUM'))) as WorldStamp;
    // After a change to the trial: `WRITE_STAMP=1 npx vitest run tests/look-trial-stamp.test.ts`.
    if (process.env['WRITE_STAMP'])
      writeFileSync(
        resolve(__dirname, '../src/scenes/look-trial/stamp.json'),
        `${JSON.stringify(drawn).replace(/("(?:posts|boxes|models|placed|nodes|sites|blend)":)/g, '\n$1')}\n`,
      );
  }, 90_000);

  it.skipIf(process.env['WRITE_STAMP'])('is written down as it is drawn', () => {
    expect(place).toEqual(drawn);
  });

  it('is the same place on Low, and put up a part at a time', async () => {
    let pauses = 0;
    const pause = () => {
      pauses++;
      return Promise.resolve();
    };
    expect(JSON.parse(JSON.stringify(await made('LOW', pause)))).toEqual(drawn);
    expect(pauses).toBeGreaterThan(8);
  }, 90_000);

  describe.skipIf(process.env['WRITE_STAMP'])('laid into single player’s world', () => {
    const before = worldForSeed(SINGLE_PLAYER_SEED);
    const kept = before.trees.x.length;
    let world: WorldData;
    beforeAll(() => {
      world = stampWorld(before, place);
    });

    it('has the drawn ground', () => {
      const off: number[] = [];
      for (let x = -34; x <= 34; x += 1.3)
        for (let z = -70; z <= 26; z += 1.3)
          if (inWood(x, z))
            off.push(Math.abs(sampleHeightmap(world.heightmap, x, z) - drawnHeight(x, z)));
      off.sort((a, b) => a - b);
      expect(off[Math.floor(off.length / 2)]).toBeLessThan(0.06);
      expect(off.at(-1)).toBeLessThan(0.5);
    });

    it('has no tree in it that is not drawn, and leaves the world it was made from alone', () => {
      expect(before.trees.x.length).toBe(kept);
      expect(world.trees.x.length).toBeLessThan(kept);
      for (let i = 0; i < world.trees.x.length; i++)
        expect(inWood(world.trees.x[i]!, world.trees.z[i]!)).toBe(false);
    });

    it('has things to gather and to search along the way, clear of all that is solid', () => {
      const nodes = world.resourceNodes.filter((n) => inWood(n.x, n.z));
      const known = new Set(
        gameContent()
          .all(ResourceNodeType)
          .map((d) => d.id as string),
      );
      expect(nodes.length).toBe(place.nodes.length);
      for (const n of nodes) {
        expect(known).toContain(n.node);
        for (const [x, z, r] of place.posts)
          expect(Math.hypot(n.x - x, n.z - z) - r).toBeGreaterThan(0.6);
      }
      const finds = containerSites(world.pois, gameContent()).filter((c) => inWood(c.x, c.z));
      expect(finds.length).toBe(place.sites.length);
      world.resourceNodes.forEach((n, i) => expect(n.id).toBe(i));
      world.pois.forEach((p, i) => expect(p.id).toBe(i));
      expect(new TerrainQueries(world).heightAt(nodes[0]!.x, nodes[0]!.z)).toBeCloseTo(nodes[0]!.y);
    });
  });
});
