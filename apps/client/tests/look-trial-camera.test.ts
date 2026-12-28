import { readFileSync, writeFileSync } from 'node:fs';
import {
  type BufferGeometry,
  DoubleSide,
  Mesh,
  MeshBasicMaterial,
  Raycaster,
  Texture,
  Vector3,
} from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ThirdPersonCamera } from '../src/camera/third-person-camera';
import { QUALITY_PRESETS } from '../src/engine/quality';
import { readBody } from '../src/scenes/look-trial/body';
import { type Block, BlockCollider } from '../src/scenes/look-trial/boom';
import { drawnHeight } from '../src/scenes/look-trial/ground';
import { WOOD } from '../src/scenes/look-trial/steer';

/**
 * What the follow camera does round the things too big to see past (#315): tents, tarps, huts. It
 * comes in front of them, they never go see-through, and nothing on the screen jumps meanwhile.
 * The game's own camera is walked and turned round every kind of them, a thirtieth of a second at a
 * time. `TRACE=file.json` keeps its distance, frame by frame, for a drawing of it.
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

const STEP = 1 / 30;
/** The run of the rules (m/s), a brisk swipe (radians/s), half a player (m). */
const RUN = 5.5;
const TURN = Math.PI / 2;
const HALF = 0.42;
const SHAPES = { upright: 390 / 844, sideways: 844 / 390 };

interface Slab {
  x: number;
  z: number;
  w: number;
  d: number;
  h: number;
  yaw: number;
}
interface Insides {
  stamped: boolean;
  slabs: Slab[];
  blocks: Block[];
  trunks: { x: number; z: number }[];
  boom(inner: null): { blocks: never; ground: never };
  plants: { rows: { crop: { matrices: Float32Array; levels: { geometry: BufferGeometry }[] } }[] };
}

// The figures as this branch's LookTrial takes them: a body read from its file, and its paint
// (#326), as in look-trial-whole.test.ts.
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
) as unknown as Insides;
trial.stamped = true;

/** Everything drawn with its foot at the middle of a slab. */
function drawnAt(s: Slab): Mesh[] {
  const out: Mesh[] = [];
  for (const { crop } of trial.plants.rows)
    for (let i = 0; i < crop.matrices.length; i += 16) {
      if (Math.hypot(crop.matrices[i + 12]! - s.x, crop.matrices[i + 14]! - s.z) > 0.02) continue;
      const mesh = new Mesh(crop.levels[0]!.geometry, new MeshBasicMaterial({ side: DoubleSide }));
      mesh.matrixAutoUpdate = false;
      mesh.matrix.fromArray(crop.matrices, i);
      mesh.updateMatrixWorld(true);
      out.push(mesh);
    }
  return out;
}

const kinds = new Map<string, Slab>();
for (const s of trial.slabs)
  if (
    trial.blocks.some((b) => Math.hypot(b.x - s.x, b.z - s.z) < 2) &&
    // Where a player can stand: inside the wood's edge.
    Math.hypot((s.x - WOOD.x) / WOOD.rx, (s.z - WOOD.z) / WOOD.rz) < 1 &&
    drawnAt(s).length
  )
    kinds.set([s.h, s.w, s.d].map((v) => v.toFixed(1)).join(' x '), s);

type Frame = readonly [x: number, z: number, yaw: number, pitch: number];

/** Walks along every side, turns on the spot at each, and steps backwards into it. */
function* routes(s: Slab): Generator<Frame[]> {
  const [c, sn] = [Math.cos(s.yaw), Math.sin(s.yaw)];
  const [w, d] = [s.w + HALF, s.d + HALF];
  const at = (u: number, v: number) => [s.x + u * c + v * sn, s.z - u * sn + v * c] as const;
  for (const [u, v] of [
    [w, 0],
    [-w, 0],
    [0, d],
    [0, -d],
    [w, d],
    [w * 0.6, d],
    [w, d * 0.6],
  ] as const)
    for (const pitch of [0, -0.3, 0.35])
      yield Array.from({ length: 121 }, (_, i) => [...at(u, v), i * TURN * STEP, pitch] as const);
  for (const [along, off] of [
    [true, d],
    [false, w],
    [true, -d],
    [false, -w],
  ] as const)
    for (let k = 0; k < 8; k++)
      yield Array.from({ length: 66 }, (_, i) => {
        const q = -6 + i * RUN * STEP;
        return [...(along ? at(q, off) : at(off, q)), (k * Math.PI) / 4 + 0.2, -0.05] as const;
      });
  for (const [u, v] of [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ] as const)
    yield Array.from({ length: 50 }, (_, i) => {
      const q = Math.max(0, 5 - i * RUN * STEP);
      const [x, z] = at(u * (w + q), v * (d + q));
      return [x, z, Math.atan2(s.x - x, s.z - z), -0.05] as const;
    });
}

/** The distance (m) from the camera to the chest, and at every third frame whether a prop hides it. */
function follow(route: readonly Frame[], aspect: number, props: Mesh[]) {
  let now = 0;
  const camera = new ThirdPersonCamera();
  camera.setAspect(aspect);
  const { blocks, ground } = trial.boom(null);
  camera.setCollider(new BlockCollider(null as never, blocks, ground, () => now));
  const ray = new Raycaster();
  const step = ([x, z, yaw, pitch]: Frame, i: number) => {
    now += STEP;
    const y = drawnHeight(x, z);
    const from = new Vector3().copy(
      camera.update({ focus: { x, y, z }, yaw, pitch, aiming: false, side: 1 }, STEP),
    );
    const to = new Vector3(x, y + 1.25, z).sub(from);
    const away = to.length();
    ray.set(from, to.normalize());
    ray.far = away;
    return { away, hidden: i % 3 === 0 && ray.intersectObjects(props).length > 0 };
  };
  // It has stood there for a while.
  for (let i = 0; i < 40; i++) step(route[0]!, 1);
  return route.map(step);
}

/** The frames at which it stops going out and comes in, or the other way, by 4 % at least. */
function turnsOf(away: readonly number[]): number[] {
  const turns: number[] = [];
  let way = 0;
  let [far, near] = [0, 0];
  away.forEach((d, i) => {
    if (d > away[far]!) far = i;
    if (d < away[near]!) near = i;
    const inward = way >= 0 && d < away[far]! * 0.96;
    if (!inward && !(way <= 0 && d > away[near]! * 1.04)) return;
    const at = inward ? far : near;
    if (at) turns.push(at);
    way = inward ? -1 : 1;
    far = near = i;
  });
  return turns;
}

const trace: Record<string, number[]> = {};

describe('the camera round what is too big to see past', () => {
  it('knows several kinds of it', () => {
    expect(kinds.size).toBeGreaterThan(3);
  });

  for (const [name, slab] of kinds)
    for (const [shape, aspect] of Object.entries(SHAPES))
      it(`keeps the player in sight and never jumps: ${name}, ${shape}`, () => {
        const props = drawnAt(slab);
        let [frames, hidden, most, trembles] = [0, 0, 0, 0];
        let n = 0;
        for (const route of routes(slab)) {
          const run = follow(route, aspect, props);
          if (process.env.TRACE) trace[`${name} ${shape} ${n}`] = run.map((f) => f.away);
          n++;
          const turns = turnsOf(run.map((f) => f.away));
          trembles += turns.filter((at, i) => (turns[i + 2] ?? Infinity) - at <= 8).length;
          run.forEach((f, i) => {
            frames++;
            if (f.hidden) hidden++;
            if (i) most = Math.max(most, Math.abs(Math.log(f.away / run[i - 1]!.away)));
          });
        }
        expect((3 * hidden) / frames, 'share of frames with the player hidden').toBeLessThan(0.005);
        expect(most, 'most a figure grows or shrinks in one frame').toBeLessThan(0.13);
        // Out, in and out again within a quarter of a second.
        expect(trembles, 'trembles').toBe(0);
      });

  it.runIf(process.env.TRACE)('keeps the trace', () => {
    writeFileSync(process.env.TRACE!, JSON.stringify(trace));
  });
});
