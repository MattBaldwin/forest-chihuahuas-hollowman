import { initPhysics, PhysicsWorld, type StaticPrimitive } from '@fch/sim';
import { stampWorld, worldColliders, type WorldStamp } from '@fch/worldgen';
import { beforeAll, expect, it } from 'vitest';
import { SINGLE_PLAYER_SEED } from '../src/net/single-player-seed';
import written from '../src/scenes/look-trial/stamp.json';
import { worldForSeed } from '../src/world';

const TICK = 0.05;
const RUN = 6.4;
const SIDES = 8;
const WAYS = 16;
/** All of it takes minutes: `SLIDES=all`. Else every body still gets three pushes in a hundred. */
const EVERY = process.env['SLIDES'] === 'all' ? 1 : 32;
/** Up and down by more than this is seen. */
const SEEN = 0.01;

/** Where they may stand though `open` finds a way. */
const CLOSED = [
  // Between a chair and the stone beside it: narrower than a body, if only just.
  { x: 2.46, z: -14.85 },
  // On a ledge of a boulder, in the notch of two faces that lean.
  { x: 13.58, z: -44.51 },
];

type At = { x: number; y: number; z: number };
type Flat = { x: number; z: number };
const { posts, boxes, placed, models } = written as unknown as {
  posts: number[][];
  boxes: number[][];
  placed: [number, number, number, number, number][];
  models: number[][][];
};
const FIRE: StaticPrimitive = {
  shape: { type: 'CYLINDER', halfHeight: 0.4, radius: 0.9 },
  position: { x: 0, y: 0, z: 0 },
};

/** Everything that stands where players walk, and how far round its middle it reaches. */
const bodies: { x: number; z: number; r: number; name: string }[] = [
  { x: 0, z: 0, r: 0.9, name: 'the camp fire' },
  ...posts.map((p) => ({ x: p[0]!, z: p[1]!, r: p[2]!, name: 'a post' })),
  ...boxes.map((b) => ({ x: b[0]!, z: b[1]!, r: 0.6, name: 'a box' })),
  ...placed.map(([m, x, z, , size]) => {
    const flat = models[m]!.flatMap((h) =>
      h.filter((_, i) => i % 3 === 0).map((v, i) => [v, h[i * 3 + 2]!]),
    );
    return {
      x,
      z,
      r: size * Math.max(...flat.map((p) => Math.hypot(p[0]!, p[1]!))),
      name: `model ${m}`,
    };
  }),
].filter((b) => Math.hypot(b.x / 34, (b.z + 22) / 50) < 0.97);

let world: PhysicsWorld;
beforeAll(async () => {
  await initPhysics();
  world = new PhysicsWorld(TICK);
  const wood = stampWorld(worldForSeed(SINGLE_PLAYER_SEED), written as unknown as WorldStamp);
  world.addStaticWorld(worldColliders(wood));
  world.step();
  world.addPrimitives([{ ...FIRE, position: { x: 0, y: 0.3, z: 0 } }]);
  world.step();
  world.addCharacter(1, { x: 0, y: 5, z: 0 });
}, 60_000);

/** Pushing one way for so many ticks: where they were after each. */
function push(from: At, way: Flat, ticks: number): At[] {
  world.setCharacterPosition(1, from);
  world.step();
  const path: At[] = [];
  let [vy, grounded] = [0, true];
  for (let i = 0; i < ticks; i++) {
    vy = grounded ? -1 : vy - 1;
    const by = { x: way.x * RUN * TICK, y: vy * TICK, z: way.z * RUN * TICK };
    const got = world.moveCharacter(1, by, grounded);
    world.step();
    grounded = got.grounded;
    path.push(got);
  }
  return path;
}

/**
 * Which way one who stands at `at` and pushes `way` could still slide on, if any: a line within 65
 * degrees of it on which each of four strides goes where it is meant to, level: getting on top of
 * something is no sliding. Flatter than that they push nearly head-on. Null in a corner, where a
 * second wall throws them back, or head-on.
 */
function open(at: At, way: Flat): string | null {
  const a = Math.atan2(way.z, way.x);
  const stride = RUN * TICK;
  for (let off = 5; off <= 65; off += 5)
    for (const turn of [off, -off]) {
      const b = {
        x: Math.cos(a + (turn * Math.PI) / 180),
        z: Math.sin(a + (turn * Math.PI) / 180),
      };
      let from = at;
      const free = push({ ...at, y: at.y + 0.005 }, b, 4).every((to) => {
        const by = { x: to.x - from.x, y: to.y - from.y, z: to.z - from.z };
        from = to;
        const on = by.x * b.x + by.z * b.z;
        const aside = Math.abs(by.x * b.z - by.z * b.x);
        return on > 0.9 * stride && aside < 0.1 * stride && Math.abs(by.y) < 0.05;
      });
      if (free) return `${turn} degrees aside`;
    }
  return null;
}

it('lets a player who pushes slantwise slide past everything in the wood', () => {
  const wrong: string[] = [];
  let n = 0;
  for (const [i, { x, z, r, name }] of bodies.entries())
    for (let s = 0; s < SIDES; s++)
      for (let k = 0; k < WAYS; k++) {
        const [a, d] = [(s * 2 * Math.PI) / SIDES, (k * 2 * Math.PI) / WAYS + 0.07];
        if (Math.cos(d - a) > 0.2) continue;
        if (name !== 'the camp fire' && (n++ + i) % EVERY) continue;
        const from = { x: x + Math.cos(a) * (r + 0.45), y: 0, z: z + Math.sin(a) * (r + 0.45) };
        from.y = world.groundHeightAt(from.x, from.z)! + 0.02;
        const way = { x: Math.cos(d), z: Math.sin(d) };
        const path = push(from, way, 60);
        const last = path.slice(-20);
        const end = last.at(-1)!;
        const went = Math.hypot(end.x - last[0]!.x, end.z - last[0]!.z);
        if (went > 0.3) continue;
        const what = `${name} at ${x}, ${z}, side ${s}, push ${k}, at ${end.x.toFixed(2)}, ${end.z.toFixed(2)}`;
        let [turns, was] = [0, 0];
        let shaken = 0;
        for (let j = 1; j < last.length; j++) {
          const by = last[j]!.y - last[j - 1]!.y;
          shaken += Math.hypot(last[j]!.x - last[j - 1]!.x, last[j]!.z - last[j - 1]!.z);
          if (Math.abs(by) < SEEN) continue;
          if (was * by < 0) turns++;
          was = by;
        }
        if (turns > 2) wrong.push(`${what}: bobs`);
        if (shaken > 0.3 && shaken > 3 * went) wrong.push(`${what}: shakes`);
        const closed = CLOSED.some((c) => Math.hypot(end.x - c.x, end.z - c.z) < 0.1);
        const on = went < 0.02 && !closed ? open(end, way) : null;
        if (on) wrong.push(`${what}: stands still, open ${on}`);
      }
  expect(wrong).toEqual([]);
}, 900_000);
