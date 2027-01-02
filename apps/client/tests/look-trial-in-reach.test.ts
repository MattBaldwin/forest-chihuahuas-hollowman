import { readFileSync } from 'node:fs';
import { initPhysics, PhysicsWorld } from '@fch/sim';
import { stampWorld, worldColliders, type WorldStamp } from '@fch/worldgen';
import { Texture, Vector3 } from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { ThirdPersonCamera } from '../src/camera/third-person-camera';
import { QUALITY_PRESETS } from '../src/engine/quality';
import { SINGLE_PLAYER_SEED } from '../src/net/single-player-seed';
import { readBody } from '../src/scenes/look-trial/body';
import { GroundCollider, type Mound, Rise } from '../src/scenes/look-trial/boom';
import { drawnHeight } from '../src/scenes/look-trial/ground';
import { type Openings, OPENINGS, TRUNK_REACH } from '../src/scenes/look-trial/openings';
import written from '../src/scenes/look-trial/stamp.json';
import { worldForSeed } from '../src/world';

/**
 * Whoever runs against something sees what it is (owner's play build 15): a lamp post and the chair
 * beside it went for the camera as the player came up to them, who then ran against nothing.
 * Up to everything solid from eight sides, with the game's own rules and camera.
 *
 * `EVERY=1` takes every tree, not one in eight, and every copy of a shape; `TURNS=1,2,3,4,5,6,7` turns the camera so many
 * eighths round them. (With both, of 53,424 runs six fail: a log at the closed edge of the wood that
 * goes with the trunk it lies against, for somebody who runs at the camera.)
 */
vi.mock('../src/scenes/look-trial/textures', async (original) => {
  const { Texture } = await import('three');
  const none = Object.fromEntries(
    Object.entries(await original<object>()).map(([name, value]) => [
      name,
      typeof value === 'function' ? () => new Texture() : value,
    ]),
  );
  const all = new Proxy({}, { get: () => new Texture() });
  return { ...none, painting: () => ({ next: () => ({ done: true, value: all }) }) };
});
const { LookTrial } = await import('../src/scenes/look-trial/look-trial');

const stamp = written as unknown as WorldStamp;
const TICK = 1 / 30;
const RUN = 5.5;
const BODY = 0.35;
const SIDES = 8;
const EVERY = Number(process.env['EVERY'] ?? 8);
const TURNS = (process.env['TURNS'] ?? '0').split(',').map(Number);
/** How long they run on against it (s), and how many pictures of that and of before are looked at. */
const HELD = 0.6;
const PICTURES = 40;

interface Solid {
  name: string;
  /** Where it is drawn from: by this it goes (`Openings`). */
  x: number;
  z: number;
  /** Its outline on the ground, from above (m). */
  outline: [number, number][];
}
/** The corners round some points, in turn. */
function round(points: [number, number][]): [number, number][] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: [number, number][]) => {
    const out: [number, number][] = [];
    for (const q of list) {
      while (out.length > 1) {
        const [a, b] = [out.at(-2)!, out.at(-1)!];
        if ((b[0] - a[0]) * (q[1] - a[1]) - (b[1] - a[1]) * (q[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(q);
    }
    return out.slice(0, -1);
  };
  return [...half(p), ...half(p.reverse())];
}
function away({ outline }: Solid, x: number, z: number): number {
  let [least, within] = [Infinity, true];
  outline.forEach(([ax, az], i) => {
    const [bx, bz] = outline[(i + 1) % outline.length]!;
    const [dx, dz] = [bx - ax, bz - az];
    const t = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    least = Math.min(least, Math.hypot(ax + dx * t - x, az + dz * t - z));
    if (dx * (z - az) - dz * (x - ax) < 0) within = false;
  });
  return within ? 0 : least;
}
const solids: Solid[] = [
  ...stamp.posts.map(([x, z, r], i) => ({
    name: `post ${i}`,
    x,
    z,
    outline: round(
      Array.from({ length: 16 }, (_, k) => [
        x + r * Math.cos((k * Math.PI) / 8),
        z + r * Math.sin((k * Math.PI) / 8),
      ]),
    ),
  })),
  ...stamp.boxes.map(([x, z, yaw, w, d], i) => ({
    name: `box ${i}`,
    x,
    z,
    outline: round(
      [-1, 1].flatMap((a) =>
        [-1, 1].map((b): [number, number] => [
          x + a * w * Math.cos(yaw) + b * d * Math.sin(yaw),
          z - a * w * Math.sin(yaw) + b * d * Math.cos(yaw),
        ]),
      ),
    ),
  })),
  ...(stamp.placed ?? []).flatMap(([model, x, z, yaw, size], i) =>
    stamp.models![model]!.map((piece, k) => ({
      name: `placed ${i}.${k} (model ${model})`,
      x,
      z,
      outline: round(
        Array.from({ length: piece.length / 3 }, (_, n): [number, number] => {
          const [u, v] = [piece[3 * n]! * size, piece[3 * n + 2]! * size];
          return [
            x + u * Math.cos(yaw) + v * Math.sin(yaw),
            z - u * Math.sin(yaw) + v * Math.cos(yaw),
          ];
        }),
      ),
    })),
  ),
];

const box = (name: string) => ({
  shape: readBody(
    new Uint8Array(readFileSync(new URL(`../src/scenes/look-trial/${name}.bin`, import.meta.url)))
      .buffer,
  ).geometry,
  paint: { color: new Texture(), relief: new Texture() },
});
const trial = new LookTrial(
  QUALITY_PRESETS.MEDIUM,
  { dispose() {} } as never,
  {
    standing: box('hollowed-standing'),
    sitting: box('hollowed-sitting'),
    guardian: box('guardian'),
  } as never,
) as unknown as { stamped: boolean; mounds: Mound[]; openings: Openings };
trial.stamped = true;

let now = 0;
const out = Array.from({ length: OPENINGS }, () => new Vector3());
/** What is left of something after a walk, seen by the camera that looks along `yaw`. */
function left(path: readonly [number, number][], yaw: number, aspect: number, at: Solid): number {
  const camera = new ThirdPersonCamera();
  camera.setAspect(aspect);
  camera.setCollider(new GroundCollider(null, drawnHeight, () => now, trial.mounds));
  const rise = new Rise(trial.mounds, drawnHeight);
  now += 9;
  for (const [x, z] of path) {
    now += TICK;
    const y = drawnHeight(x, z);
    const { rig } = camera;
    const up = rise.over({ x, y, z }, yaw, -rig.viewPitch, now, rig, rig.shoulder, true);
    camera.update({ focus: { x, y, z }, yaw, pitch: -up, aiming: false, side: 1 }, TICK);
    const lens = camera.camera;
    const half = Math.atan(aspect * Math.tan((lens.fov * Math.PI) / 360));
    trial.openings.update(lens.position, now, out, { x, y: y + 1.1, z }, half);
  }
  return Math.min(
    1,
    ...out.filter((v) => Math.hypot(v.x - at.x, v.y - at.z) < TRUNK_REACH).map((v) => v.z),
  );
}

describe('whoever runs against something', () => {
  let world: PhysicsWorld;
  beforeAll(async () => {
    await initPhysics();
    world = new PhysicsWorld(TICK);
    world.addStaticWorld(worldColliders(stampWorld(worldForSeed(SINGLE_PLAYER_SEED), stamp)));
    world.step();
  }, 60_000);

  let id = 0;
  /** Runs from a spot, and on for a while against whatever is there. */
  const run = (x: number, z: number, yaw: number, far: number) => {
    world.addCharacter(++id, { x, y: drawnHeight(x, z) + 0.05, z });
    world.step();
    const path: [number, number][] = [];
    let [vy, on, held] = [0, true, 0];
    for (let t = 0; t < 1.5 + far / RUN && held < HELD; t += TICK) {
      vy = on ? -1 : vy - 20 * TICK;
      const step = [-Math.sin(yaw) * RUN * TICK, -Math.cos(yaw) * RUN * TICK] as const;
      const m = world.moveCharacter(id, { x: step[0], y: vy * TICK, z: step[1] }, on);
      world.step();
      on = m.grounded;
      const was = path.at(-1);
      held = was && Math.hypot(m.x - was[0], m.z - was[1]) < 0.15 * RUN * TICK ? held + TICK : 0;
      path.push([m.x, m.z]);
    }
    world.removeCharacter(id);
    return { path: path.slice(-PICTURES), held: held >= HELD };
  };

  it('sees what it is', { timeout: 900_000 }, () => {
    const bad = new Map<string, string[]>();
    let n = 0;
    // One of each shape is enough: no two of a shape are treated differently.
    const known = new Set<string>();
    const again = ({ name }: Solid) => {
      const shape = /\.\d+ .*$/.exec(name)?.[0];
      if (!shape || !known.has(shape)) {
        if (shape) known.add(shape);
        return false;
      }
      return true;
    };
    for (const [i, s] of solids.entries()) {
      if (EVERY > 1 && (again(s) || (i < stamp.posts.length && i % EVERY))) continue;
      const wide = Math.max(...s.outline.map(([x, z]) => Math.hypot(x - s.x, z - s.z)));
      const mid = s.outline.reduce(
        (m, [x, z]) => [m[0] + x / s.outline.length, m[1] + z / s.outline.length] as const,
        [0, 0] as readonly [number, number],
      );
      for (let k = 0; k < SIDES; k++) {
        const yaw = (k / SIDES) * 2 * Math.PI;
        const far = Math.min(wide, 2) + 1.4;
        const from = [mid[0] + Math.sin(yaw) * far, mid[1] + Math.cos(yaw) * far] as const;
        if (solids.some((o) => away(o, ...from) < BODY + 0.05)) continue;
        const { path, held } = run(...from, yaw, far);
        if (!held) continue;
        const [x, z] = path.at(-1)!;
        const near = solids.map((o) => [away(o, x, z), o] as const).sort((a, b) => a[0] - b[0])[0]!;
        if (near[0] > BODY + 0.2) continue;
        for (const [shape, aspect] of [
          ['upright', 390 / 844],
          ['sideways', 844 / 390],
        ] as const)
          for (const turned of TURNS) {
            n++;
            const rest = left(path, yaw + (turned * Math.PI) / 4, aspect, near[1]);
            if (rest > 0.2) continue;
            const key = near[1].name;
            bad.set(key, [
              ...(bad.get(key) ?? []),
              `${shape} ${k}/${turned} at ${x.toFixed(2)}, ${z.toFixed(2)}: ${rest.toFixed(2)}`,
            ]);
          }
      }
    }
    expect(n).toBeGreaterThan(2000);
    expect(Object.fromEntries(bad)).toEqual({});
  });

  it(
    'gets through wherever two things people left look open between them',
    { timeout: 120_000 },
    () => {
      const left = solids.filter((s) => s.name.startsWith('placed'));
      const thing = ({ name }: Solid) => name.replace(/\..*/, '');
      /** From a corner of `a` to the nearest spot on `b`, the closest of those. */
      const across = (a: Solid, b: Solid) => {
        let best = {
          gap: Infinity,
          from: [0, 0] as [number, number],
          to: [0, 0] as [number, number],
        };
        for (const [x, z] of a.outline)
          b.outline.forEach(([bx, bz], i) => {
            const [cx, cz] = b.outline[(i + 1) % b.outline.length]!;
            const [dx, dz] = [cx - bx, cz - bz];
            const t = ((x - bx) * dx + (z - bz) * dz) / (dx * dx + dz * dz || 1);
            const k = Math.min(1, Math.max(0, t));
            const to: [number, number] = [bx + dx * k, bz + dz * k];
            const gap = Math.hypot(to[0] - x, to[1] - z);
            if (gap < best.gap) best = { gap, from: [x, z], to };
          });
        return best;
      };
      // Things of several pieces by the narrowest way between any two.
      const gaps = new Map<string, ReturnType<typeof across>>();
      for (const a of left)
        for (const b of left) {
          if (thing(a) === thing(b) || Math.hypot(a.x - b.x, a.z - b.z) > 9) continue;
          const key = [thing(a), thing(b)].sort().join(' - ');
          const way = across(a, b);
          if (way.gap < (gaps.get(key)?.gap ?? Infinity)) gaps.set(key, way);
        }
      const looksOpen = [...gaps].filter(([, { gap }]) => gap > 0.45 && gap < 0.95);
      const shut = looksOpen.filter(([, { from, to }]) => {
        const long = Math.hypot(to[0] - from[0], to[1] - from[1]);
        const [dx, dz] = [-(to[1] - from[1]) / long, (to[0] - from[0]) / long];
        return [1, -1].some((s) => {
          const [x, z] = [(from[0] + to[0]) / 2 - 2 * s * dx, (from[1] + to[1]) / 2 - 2 * s * dz];
          const { path } = run(x, z, Math.atan2(-dx * s, -dz * s), 2);
          const [ex, ez] = path.at(-1)!;
          return Math.hypot(ex - x, ez - z) < 3;
        });
      });
      expect(shut.map(([name]) => name)).toEqual([]);
      // The chair and the lantern it faces belong together: clearly open.
      const posts = [...gaps].filter(([, { gap }]) => gap > 0.95 && gap < 1.15);
      expect(posts.length).toBeGreaterThanOrEqual(18);
    },
  );
});
