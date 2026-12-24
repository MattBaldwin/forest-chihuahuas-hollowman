import * as simModule from '@fch/sim';
import { DEFAULT_CAMERA, ThirdPersonCamera } from '../src/camera/third-person-camera';
import type { BufferAttribute, InstancedMesh, Mesh } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { GroundCoverType, TreeSpeciesType } from '@fch/content';
import { gameContent } from '../src/content';
import {
  createVegetationView,
  createVegetationViewInSteps,
} from '../src/scenes/flora/vegetation-view';
import { LocalGameHost } from '../src/net/local-host';
import { LOG_DRAW_DISTANCE } from '../src/scenes/deadfall/deadfall-view';
import { createTerrainView } from '../src/scenes/terrain-view';
import { worldForSeed, zones } from '../src/world';

describe('worldForSeed', () => {
  it('generates the world from the zone content and reuses it for the same seed', () => {
    const a = worldForSeed('client-terrain');
    expect(a.zones.map((z) => z.ring)).toEqual([1, 2, 3, 4, 5]);
    expect(worldForSeed('client-terrain')).toBe(a);
  });
});

describe('terrain view', () => {
  const world = worldForSeed('client-terrain');
  const view = createTerrainView(world, zones());
  const chunks = view.root.children.filter((c) => c.name === 'terrain-chunk') as Mesh[];

  it('draws the whole heightmap as chunked meshes at the heightmap heights', () => {
    const hm = world.heightmap;
    const vertices = chunks.reduce((n, m) => n + m.geometry.getAttribute('position').count, 0);
    expect(vertices).toBeGreaterThanOrEqual((hm.rows + 1) * (hm.cols + 1));
    const pos = chunks[0]!.geometry.getAttribute('position') as BufferAttribute;
    for (let i = 0; i < pos.count; i += 97) {
      expect(pos.getY(i)).toBeCloseTo(view.heightAt(pos.getX(i), pos.getZ(i)), 3);
    }
    expect(view.collidables).toEqual(expect.arrayContaining(chunks));
  });

  it('blends ground colours by zone', () => {
    // Average vertex colour near camp and in the outer ring differ (Campground Edge's mossy
    // ground against Hollowheart's near-black).
    const average = (minR: number, maxR: number) => {
      let sum = 0;
      let n = 0;
      for (const mesh of chunks) {
        const pos = mesh.geometry.getAttribute('position');
        const col = mesh.geometry.getAttribute('color');
        for (let i = 0; i < pos.count; i += 7) {
          const r = Math.hypot(pos.getX(i), pos.getZ(i));
          if (r < minR || r > maxR) continue;
          sum += col.getX(i) + col.getY(i) + col.getZ(i);
          n++;
        }
      }
      return sum / n;
    };
    expect(average(40, 180)).toBeGreaterThan(average(1000, 1180) * 1.3);
  });

  it('draws water surfaces and the deadfall logs', () => {
    expect(view.root.children.some((c) => c.name === 'water')).toBe(true);
    const deadfall = view.root.children.find((c) => c.name === 'deadfall')!;
    const drawnAround = (x: number, z: number) => {
      view.update({ x, z });
      return deadfall.children.reduce((n, m) => n + (m as InstancedMesh).count, 0);
    };
    // Every log within the draw distance of the eye, and none beyond it.
    const log = world.logs[0]!;
    const inRange = world.logs.filter(
      (l) => Math.hypot(l.x - log.x, l.z - log.z) <= LOG_DRAW_DISTANCE,
    ).length;
    expect(drawnAround(log.x, log.z)).toBe(inRange);
    expect(inRange).toBeGreaterThan(0);
  });

  it('keeps the camera out of the ground', () => {
    // Steep pitches either way would put an unblocked camera under the ground.
    for (const pitch of [-1.3, 1.3]) {
      const camera = new ThirdPersonCamera(DEFAULT_CAMERA);
      camera.setCollidables(view.collidables);
      const y = view.heightAt(0, 0);
      for (let i = 0; i < 30; i++) {
        camera.update({ focus: { x: 0, y, z: 0 }, yaw: 0, pitch, aiming: false, side: 1 }, 0.1);
      }
      const p = camera.camera.position;
      expect(p.y).toBeGreaterThan(view.heightAt(p.x, p.z));
    }
  });
});

describe('single player on generated terrain', () => {
  it('runs the sim on the world generated from the seed', async () => {
    const world = worldForSeed('client-terrain');
    let sim: simModule.Sim | null = null;
    const host = new LocalGameHost(
      { seed: 'client-terrain', displayName: 'Solo', world },
      () => {},
      () => 0,
    );
    await host.start(
      {
        initSim: simModule.initSim,
        createSim: (options) => (sim = simModule.createSim(options)),
      },
      false,
    );
    const s = sim as simModule.Sim | null;
    expect(s?.terrain?.world).toBe(world);
    expect(s?.zoneAt({ x: 0, z: 0 })?.id).toBe('zone.campground-edge');
    host.stop();
  });

  it('generates the world when the game starts, from a function (the sim worker, #161)', async () => {
    const make = vi.fn(() => worldForSeed('client-terrain'));
    let sim: simModule.Sim | null = null;
    const host = new LocalGameHost(
      { seed: 'client-terrain', displayName: 'Solo', world: make },
      () => {},
      () => 0,
    );
    expect(make).not.toHaveBeenCalled();
    await host.start(
      { initSim: simModule.initSim, createSim: (options) => (sim = simModule.createSim(options)) },
      false,
    );
    expect(make).toHaveBeenCalledTimes(1);
    expect((sim as simModule.Sim | null)?.terrain?.world).toBe(worldForSeed('client-terrain'));
    host.stop();
  });
});

describe('vegetation view in steps', () => {
  it('builds the same view as the one-go build, pausing between steps', async () => {
    const world = worldForSeed('client-terrain');
    const content = gameContent();
    const opts = {
      trees: world.trees,
      cover: world.cover,
      species: content.all(TreeSpeciesType),
      groundCover: content.all(GroundCoverType),
      drawDistance: 120,
    };
    const whole = createVegetationView(opts);
    const pause = vi.fn(() => Promise.resolve());
    const stepped = await createVegetationViewInSteps(opts, pause);
    expect(pause.mock.calls.length).toBeGreaterThanOrEqual(2);
    const names = (v: typeof whole) => v.root.children.map((c) => c.name);
    expect(names(stepped)).toEqual(names(whole));
    expect(stepped.triangles).toEqual(whole.triangles);
    whole.update({ x: 0, z: 0 });
    stepped.update({ x: 0, z: 0 });
    const counts = (v: typeof whole) => v.root.children.map((c) => (c as InstancedMesh).count);
    expect(counts(stepped)).toEqual(counts(whole));
    whole.dispose();
    stepped.dispose();
  });
});
