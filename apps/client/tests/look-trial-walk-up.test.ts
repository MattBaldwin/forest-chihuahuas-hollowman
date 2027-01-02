import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FLAT_GROUND, initPhysics, PhysicsWorld, type StaticPrimitive } from '@fch/sim';
import type { WorldStamp } from '@fch/worldgen';
import { type BufferGeometry, Box3, Matrix4, Mesh, Quaternion, Texture, Vector3 } from 'three';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { QUALITY_PRESETS } from '../src/engine/quality';
import { readBody } from '../src/scenes/look-trial/body';
import { CABIN } from '../src/scenes/look-trial/building';
import { drawnHeight } from '../src/scenes/look-trial/ground';
import { CABIN_AT } from '../src/scenes/look-trial/layout';
import { Scatter } from '../src/scenes/look-trial/scatter';
import { bodies, type Standing } from '../src/scenes/look-trial/solids';
import { drawnPart } from './drawn-part';
import written from '../src/scenes/look-trial/stamp.json';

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

/** The player's body (m), how fast they walk and run (m/s), and a tick (s). */
const BODY = 0.35;
const WALK = 3.6;
const RUN = 6.4;
const TICK = 1 / 20;
const SIDES = 16;

interface Walk {
  /** Where they were after every tick, and whether on the ground. */
  path: { x: number; y: number; z: number; grounded: boolean }[];
  /** Where something first held them up. */
  held?: { x: number; y: number; z: number };
  across: boolean;
}

/** Walks at what stands at the origin from 5 m off: at its middle, or `off` metres beside it. */
function walkAt(solids: readonly StaticPrimitive[], side: number, speed: number, off = 0): Walk {
  const world = new PhysicsWorld(TICK);
  world.addStaticWorld(FLAT_GROUND);
  world.addPrimitives(solids);
  const a = (side * 2 * Math.PI) / SIDES;
  const from = 5;
  const start = {
    x: Math.cos(a) * from - Math.sin(a) * off,
    y: 0.02,
    z: Math.sin(a) * from + Math.cos(a) * off,
  };
  world.addCharacter(1, start);
  world.step();
  const path: Walk['path'] = [];
  let held: Walk['held'];
  let last: { x: number; z: number } = start;
  let [vy, on] = [0, true];
  for (let t = 0; t < (2.2 * from) / speed; t += TICK) {
    vy = on ? -1 : vy - 20 * TICK;
    const step = { x: -Math.cos(a) * speed * TICK, y: vy * TICK, z: -Math.sin(a) * speed * TICK };
    const m = world.moveCharacter(1, step, on);
    world.step();
    on = m.grounded;
    path.push(m);
    if (!held && Math.hypot(m.x - last.x, m.z - last.z) < 0.5 * speed * TICK) held = m;
    last = m;
  }
  world.dispose();
  const end = path.at(-1)!;
  return { path, held, across: end.x * Math.cos(a) + end.z * Math.sin(a) < 0 };
}

/** What is drawn and stops a body: points all over it, x, y and z in turn. */
function plan(s: Standing, size: number): number[] {
  const out: number[] = [];
  for (const t of bodies(s.shapes, s.sink, size))
    for (let i = 0; i < t.length; i += 9) {
      const p = t.slice(i, i + 9).map((v) => v * size);
      const n = Math.ceil(Math.max(...[0, 3, 6].map((k) => side(p, k, (k + 3) % 9))) / 0.03) || 1;
      for (let j = 0; j <= n; j++)
        for (let k = 0; k <= n - j; k++) {
          const at = (o: number) => (p[o]! * (n - j - k) + p[o + 3]! * j + p[o + 6]! * k) / n;
          if (at(1) > 0.1) out.push(at(0), at(1), at(2));
        }
    }
  return out;
}
const side = (p: readonly number[], a: number, b: number) =>
  Math.hypot(p[a]! - p[b]!, p[a + 2]! - p[b + 2]!);

const { models, placed } = written as unknown as {
  models: number[][][];
  placed: [number, number, number, number, number, number?, number?][];
};
const solidsOf = (model: number, size: number): StaticPrimitive[] =>
  models[model]!.map((piece) => ({
    shape: { type: 'HULL', points: piece.map((v) => v * size) },
    position: { x: 0, y: 0, z: 0 },
  }));

/** What is handed over to be drawn many times over. */
interface Drawn {
  levels: { geometry: BufferGeometry; until: number }[];
  matrices: Float32Array;
  cover?: boolean;
}

describe('walking up to what stands in the trial’s wood', () => {
  /** How high over the ground the meshes at a spot reach, as they lie there. */
  const reaches = new Map<string, number>();
  /** What is drawn at a spot, and how big. */
  const drawn: { s: Standing; x: number; z: number }[] = [];
  const at = (x: number, z: number) =>
    drawn.reduce((a, b) => (Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a));
  /** Every corner of a stone as it is drawn, by where it lies. */
  const stones: { x: number; z: number; corners: Vector3[] }[] = [];
  beforeAll(async () => {
    const add = vi.spyOn(Scatter.prototype, 'add');
    await initPhysics();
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
    const trial = new LookTrial(QUALITY_PRESETS.MEDIUM, player, figures);
    const root = (trial as unknown as { root: Mesh }).root;
    root.updateMatrixWorld(true);
    for (const o of root.children) {
      if (!(o instanceof Mesh) || (o.position.x === 0 && o.position.z === 0)) continue;
      const top = new Box3().setFromBufferAttribute(
        (o as Mesh).geometry.clone().applyMatrix4(o.matrixWorld).getAttribute('position') as never,
      ).max.y;
      const [x, z] = [o.position.x, o.position.z];
      reaches.set(`${x}, ${z}`, top - drawnHeight(x, z));
    }
    const rocks = new Set<number>();
    for (const s of trial.asDrawn())
      if (s.sink) for (const g of s.shapes) rocks.add(g.getAttribute('position').count);
    const m = new Matrix4();
    for (const [{ levels, matrices, cover }] of add.mock.calls as unknown as [Drawn][]) {
      const drawn = levels[1]?.geometry.getAttribute('position');
      if (!drawn || cover || !rocks.has(drawn.count) || levels[0]!.until !== 15) continue;
      for (let i = 0; i < matrices.length; i += 16) {
        m.fromArray(matrices, i);
        const corners = Array.from({ length: drawn.count }, (_, k) =>
          new Vector3().fromBufferAttribute(drawn as never, k).applyMatrix4(m),
        );
        stones.push({ x: matrices[i + 12]!, z: matrices[i + 14]!, corners });
      }
    }
    for (const s of trial.asDrawn()) for (const o of s.at) drawn.push({ s, x: o.x, z: o.z });
    for (const { parts } of (written as unknown as WorldStamp).sites)
      for (const o of parts) {
        const s = { shapes: [drawnPart(o.part)], at: [{ ...o, size: 1 }] };
        drawn.push({ s, x: o.x, z: o.z });
      }
  }, 90_000);

  it('stops them at its own outline from every side, or lets them over it', () => {
    const off: string[] = [];
    const report: string[] = [];
    for (let m = 0; m < models.length; m++) {
      const [, x, z, , size] = placed.find((p) => p[0] === m)!;
      // A house with a door has an outline one goes into: `look-trial-cabin.test.ts`.
      if (at(x, z).s.pieces) continue;
      const ground = plan(at(x, z).s, size);
      const top = Math.max(...models[m]!.flat().filter((_, i) => i % 3 === 1)) * size;
      const gaps: number[] = [];
      let over = 0;
      for (let k = 0; k < SIDES; k++) {
        const { path, held, across } = walkAt(solidsOf(m, size), k, WALK);
        if (across) {
          over++;
          continue;
        }
        const end = held ?? path.at(-1)!;
        // From its outline; but what is under the knee they may stand on, and be over it.
        let [gap, high] = [Infinity, Infinity];
        for (let i = 0; i < ground.length; i += 3) {
          const d = Math.hypot(ground[i]! - end.x, ground[i + 2]! - end.z);
          gap = Math.min(gap, d);
          if (ground[i + 1]! > end.y + 0.3) high = Math.min(high, d);
        }
        if (gap < BODY) gap = Math.min(BODY, high);
        gaps.push(gap - BODY);
      }
      const [least, most] = [Math.min(...gaps), Math.max(...gaps)];
      report.push(
        `${m}\t(${x}, ${z})\thigh ${top.toFixed(2)}\tover ${over}/${SIDES}\tgap ${gaps.length ? `${least.toFixed(2)}..${most.toFixed(2)}` : '-'}`,
      );
      // Shapes are looked at in squares of 5 cm: one is as true as they get.
      if (gaps.length && (most > 0.16 || least < -0.05)) off.push(report.at(-1)!);
    }
    if (process.env['REPORT']) console.log(report.join('\n'));
    expect(off).toEqual([]);
  }, 120_000);

  it('reaches no higher than it is drawn, also what has fallen over', () => {
    const seen: string[] = [];
    let most = -1;
    for (const [m, x, z, , size] of placed) {
      const high = reaches.get(`${x}, ${z}`);
      if (high === undefined) continue;
      seen.push(`${x}, ${z}`);
      const top = Math.max(...models[m]!.flat().filter((_, i) => i % 3 === 1)) * size;
      most = Math.max(most, top - high);
      expect(top - high, `${x}, ${z}: ${top} for ${high}`).toBeLessThan(0.02);
    }
    if (process.env['REPORT']) console.log(`${most.toFixed(3)} m higher at most`);
    // The lost boot among them, which lies on its side.
    expect(seen).toContain('2.45, -4.3');
  });

  it('leans as the stone does that is drawn there', () => {
    const turn = new Quaternion();
    const [at, up, v] = [new Vector3(), new Vector3(0, 1, 0), new Vector3()];
    let leaning = 0;
    let worst = 0;
    for (const [m, x, z, yaw, size, u = 0, w = 0] of placed) {
      if (!u && !w) continue;
      leaning++;
      const near = stones.reduce((a, b) =>
        Math.hypot(b.x - x, b.z - z) < Math.hypot(a.x - x, a.z - z) ? b : a,
      );
      turn
        .setFromUnitVectors(up, v.set(u, Math.sqrt(1 - u * u - w * w), w))
        .multiply(new Quaternion().setFromAxisAngle(up, yaw));
      for (const piece of models[m]!)
        for (let i = 0; i < piece.length; i += 3) {
          // Under the ground a body goes straight down, whatever lies there.
          if (piece[i + 1]! < 0) continue;
          at.fromArray(piece, i).multiplyScalar(size).applyQuaternion(turn);
          at.add(v.set(x, drawnHeight(x, z), z));
          const gap = Math.min(...near.corners.map((c) => c.distanceTo(at)));
          worst = Math.max(worst, gap);
        }
    }
    if (process.env['REPORT']) console.log(`${leaning} lean, ${worst.toFixed(3)} m off at most`);
    expect(leaning).toBeGreaterThan(30);
    expect(worst).toBeLessThan(0.02);
  });

  it('takes them over a log, a stone, a stump and a pack at any slant, not along it', () => {
    const at = (x: number, z: number) =>
      placed.reduce((a, b) =>
        Math.hypot(b[1] - x, b[2] - z) < Math.hypot(a[1] - x, a[2] - z) ? b : a,
      );
    const low = [at(-0.7, -2.5), at(-2.5, 0.3), at(2.45, -4.3), at(-1.7, -7.4)];
    for (const [m, x, z, , size] of low)
      for (let deg = 0; deg <= 65; deg += 5)
        for (const speed of [WALK, RUN]) {
          // `side` counts sixteenths of a turn; 12 comes straight at a log's long side.
          const { path, across } = walkAt(solidsOf(m, size), 12 + deg / 22.5, speed);
          const end = path.at(-1)!;
          const a = ((12 + deg / 22.5) * 2 * Math.PI) / SIDES;
          const aside = Math.abs(end.x * Math.sin(a) - end.z * Math.cos(a));
          expect(across, `${x}, ${z} at ${deg}`).toBe(true);
          expect(aside, `${x}, ${z} at ${deg}`).toBeLessThan(0.45);
        }
  });

  it('neither trembles against what holds them up, nor gets on what is higher than a step', () => {
    const wrong: string[] = [];
    for (let m = 0; m < models.length; m++) {
      const [, x, z, , size] = placed.find((p) => p[0] === m)!;
      const top = Math.max(...models[m]!.flat().filter((_, i) => i % 3 === 1)) * size;
      // A crate or a chopping block may be climbed in two steps, but nothing higher.
      // In a building that is from its floor.
      const inside = Math.hypot(x - CABIN_AT.x, z - CABIN_AT.z) < 0.01 ? CABIN.floor : 0;
      const limit = top < 0.9 ? top + 0.1 : 0.45 + inside;
      if (top < 0.5) continue;
      for (let k = 0; k < SIDES * 2; k++)
        for (const off of [-0.5, 0, 0.5]) {
          const { path } = walkAt(solidsOf(m, size), k / 2, k % 2 ? RUN : WALK, off);
          // Up and down again and again over the last second, not one step onto something.
          let [turns, way] = [0, 0];
          for (const [i, { y }] of path.slice(-20).entries()) {
            const by = i ? y - path.slice(-20)[i - 1]!.y : 0;
            if (Math.abs(by) < 0.005) continue;
            if (way * by < 0) turns++;
            way = by;
          }
          const up = Math.max(...path.map((p) => p.y));
          const what = `${m} (${x}, ${z}) ${top.toFixed(2)} high, side ${k / 2}, ${off} beside`;
          const end = path.slice(-20);
          const moved = Math.hypot(end[0]!.x - end.at(-1)!.x, end[0]!.z - end.at(-1)!.z);
          if (moved < 0.3 && turns > 1) wrong.push(`${what}: trembles, ${turns} turns`);
          if (up > limit) wrong.push(`${what}: gets ${up.toFixed(2)} up`);
        }
    }
    expect(wrong).toEqual([]);
  }, 120_000);
});
