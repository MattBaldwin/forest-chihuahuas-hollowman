import { readFileSync, writeFileSync } from 'node:fs';
import { BoxGeometry, type Vector3 } from 'three';
import { expect, it, vi } from 'vitest';
import type { CameraCollider } from '../src/camera/camera-collider';
import { ThirdPersonCamera } from '../src/camera/third-person-camera';
import { QUALITY_PRESETS } from '../src/engine/quality';
import { GroundCollider } from '../src/scenes/look-trial/boom';
import { BlockCollider } from '../src/scenes/look-trial/boom-in';
import { drawnHeight } from '../src/scenes/look-trial/ground';
import { GIRTH, grove } from '../src/scenes/look-trial/grove';
import type { LastResort } from '../src/scenes/look-trial/last-resort';
import { T } from '../src/scenes/look-trial/uniforms';

/**
 * Without `&shoulder=over` the camera and what goes before it are as they were before #412: it
 * comes in for what stands in the way, and a tree goes only at the lens, or before its trunk is a quarter as broad as the picture is long. `look-trial-comes-in.json`
 * was recorded with this same test on main at 5e8d992b (`RECORD=file.json`).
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
/** A tree that has gone takes so many pictures to be back. */
const BACK_AGAIN = 20;
type Spot = { x: number; z: number };
type Frame = readonly [x: number, z: number, yaw: number];
/** Every fifth frame where the camera is, and at every frame what is not whole: x, z, how much. */
type Run = { eye: number[][]; open: Record<number, number[][]> };

/** A walk past a spot, `off` metres beside it, and a turn right round close by. */
const past = (at: Spot, off: number): Frame[] =>
  Array.from({ length: 80 }, (_, i) => [at.x + off, at.z + 4 - i * 0.12, 0] as const);
const round = (at: Spot, off: number): Frame[] =>
  Array.from({ length: 121 }, (_, i) => [at.x + off, at.z + 0.3, (i * 2 * Math.PI) / 120] as const);

const make = () => {
  const box = () => new BoxGeometry();
  const trial = new LookTrial(
    QUALITY_PRESETS.MEDIUM,
    { dispose() {} } as never,
    { standing: box(), sitting: box(), guardian: box() } as never,
  );
  trial.stamped = true;
  return trial;
};
const none = null as unknown as CameraCollider;

it('comes in for what stands in the way, and lets go what is at the lens, as before or a moment sooner', () => {
  const trial = make();
  const { slabs, resort } = trial as unknown as {
    slabs: (Spot & { h: number; w: number; d: number })[];
    resort: LastResort;
  };

  const routes: Record<string, Frame[]> = {};
  const middle = (t: Spot) => Math.hypot(t.x + 2, t.z + 8);
  for (let kind = 0; kind < 8; kind++) {
    const t = grove()
      .filter((g) => g.kind === kind)
      .sort((a, b) => middle(a) - middle(b))[0]!;
    // Through the needles of a young one people walk.
    const off = kind === 7 ? 0.1 : 0.95;
    routes[`past tree ${kind}`] = past(t, off);
    routes[`round tree ${kind}`] = round(t, off);
  }
  const known = new Set<string>();
  for (const s of [...slabs].sort((a, b) => middle(a) - middle(b))) {
    const kind = [s.h, s.w, s.d].map((v) => v.toFixed(0)).join(' x ');
    if (s.h < 1.15 || Math.min(s.w, s.d) < 0.6 || known.has(kind)) continue;
    known.add(kind);
    routes[`past ${kind}`] = past(s, 2.6);
    routes[`round ${kind}`] = round(s, 2.6);
  }

  const round4 = (v: number) => Math.round(v * 1e4) / 1e4;
  const runs: Record<string, Run> = {};
  /** By run and tree, how much of the picture's longer side its trunk is broad at each picture. */
  const fills: Record<string, Map<string, number[]>> = {};
  const trunks = grove().map((t) => ({ x: t.x, z: t.z, r: GIRTH[t.kind]! * t.size }));
  // Whatever the shadows go by: main had one list for both.
  const lists = T as unknown as Record<string, { value: Vector3[] } | undefined>;
  for (const [name, route] of Object.entries(routes)) {
    const camera = new ThirdPersonCamera();
    camera.setAspect(390 / 844);
    camera.setCollider(trial.boom(none));
    T.ltTime.value += 9;
    const run: Run = { eye: [], open: {} };
    const wide = (fills[name] = new Map<string, number[]>());
    // Held upright, the picture is longer than it is wide.
    const longer = Math.tan((camera.camera.fov * Math.PI) / 360);
    [...Array.from({ length: 20 }, () => route[0]!), ...route].forEach(([x, z, yaw], i) => {
      T.ltTime.value += STEP;
      const focus = { x, y: drawnHeight(x, z), z };
      const eye = camera.update({ focus, yaw, pitch: -0.05, aiming: false, side: 1 }, STEP);
      camera.camera.updateMatrixWorld();
      trial.cull(camera.camera, { x, z });
      if (i < 20) return;
      for (const t of trunks) {
        const away = Math.hypot(t.x - eye.x, t.z - eye.z);
        if (away > 6) continue;
        const key = [t.x, t.z].map(round4).join();
        const list = wide.get(key) ?? [];
        list[i - 20] = t.r / (away * longer);
        wide.set(key, list);
      }
      if (i % 5 === 0) run.eye.push([eye.x, eye.y, eye.z].map(round4));
      const open = (lists.ltShadeless ?? lists.ltOpen)!.value.filter((v) => v.z < 1);
      if (open.length)
        run.open[i - 20] = open
          .map((v) => [v.x, v.y, v.z].map(round4))
          .sort((a, b) => a[0]! - b[0]!);
    });
    runs[name] = run;
  }
  if (process.env.RECORD) writeFileSync(process.env.RECORD, JSON.stringify(runs));
  const path = new URL('./look-trial-comes-in.json', import.meta.url);
  const was = JSON.parse(readFileSync(path, 'utf8')) as Record<string, Run>;
  expect(Object.keys(runs)).toEqual(Object.keys(was));
  // Bushes and young trees, and lamps and signs on posts, have rules of their own since then
  // (`LastResort.cover`, `prop`).
  const own = new Set(
    [...resort.covers.values(), ...resort.posts.values()].map(({ x, z }) =>
      [x, z].map((v) => round4(Math.fround(v))).join(),
    ),
  );
  const others = (open: Run['open']): Run['open'] =>
    Object.fromEntries(
      Object.entries(open).map(([i, list]) => [
        i,
        list.filter(([x, z]) => !own.has([x!, z!].map((n) => round4(Math.fround(n))).join())),
      ]),
    );
  for (const [name, run] of Object.entries(runs)) {
    let off = 0;
    run.eye.forEach((e, i) =>
      e.forEach((v, k) => (off = Math.max(off, Math.abs(v - was[name]!.eye[i]![k]!)))),
    );
    // The same things go, up to a moment sooner (`AHEAD`), and never come back sooner.
    const now = others(run.open);
    const then = others(was[name]!.open);
    for (const [i, list] of Object.entries(then))
      for (const [x, z, keep] of list)
        expect(now[+i]?.find((v) => v[0] === x && v[1] === z)?.[2], `${name} ${i}`).toBeLessThan(
          keep! + 1e-3,
        );
    for (const [i, list] of Object.entries(now))
      for (const [x, z] of list) {
        const soon = Array.from({ length: 13 }, (_, k) => +i + k);
        const went = soon.some((f) => then[f]?.some((v) => v[0] === x && v[1] === z));
        // Or its trunk is just before being as broad as a good quarter of the picture is long, or just after.
        const list = fills[name]!.get(`${x},${z}`) ?? [];
        const [from, to] = [Math.max(0, +i - BACK_AGAIN), +i + 20];
        const most = Math.max(0, ...Array.from(list.slice(from, to), (v) => v ?? 0));
        expect(
          went || most > 0.22 || soon.at(-1)! >= routes[name]!.length,
          `${name} ${i}: ${x}, ${z}, ${most}`,
        ).toBe(true);
      }
    // The torn rucksack on its stake is 1 to 3 cm smaller than it was, all round.
    expect(off, `${name}: how far the camera is from where it was (m)`).toBeLessThan(
      name.endsWith(' 1 x 1 x 2') ? 0.11 : 1e-3,
    );
  }
}, 60_000);

it('keeps its distance with `&shoulder=over`', () => {
  const page = globalThis as { fchSearch?: string };
  page.fchSearch = '?look=trial&shoulder=over';
  try {
    expect(make().boom(none)).toBeInstanceOf(GroundCollider);
  } finally {
    delete page.fchSearch;
  }
  expect(make().boom(none)).toBeInstanceOf(BlockCollider);
}, 60_000);
