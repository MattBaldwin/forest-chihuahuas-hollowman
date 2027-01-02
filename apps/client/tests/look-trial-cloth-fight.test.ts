import { readFileSync } from 'node:fs';
import { type BufferGeometry, Matrix4, Sphere, Texture, Vector3 } from 'three';
import { describe, expect, it, vi } from 'vitest';
import { ThirdPersonCamera } from '../src/camera/third-person-camera';
import { QUALITY_PRESETS } from '../src/engine/quality';
import { readBody } from '../src/scenes/look-trial/body';
import { GroundCollider, type Mound, Rise } from '../src/scenes/look-trial/boom';
import { drawnHeight } from '../src/scenes/look-trial/ground';
import { type Openings, OPENINGS } from '../src/scenes/look-trial/openings';

/**
 * In a fight the camera stands still to the player and does not rise over the tent behind them, as it
 * does on a walk: the cloth filled the lower half of the picture and hid them to the chest (#484).
 * There the tent goes instead. The game's own fight camera, round every tent, both ways a phone is held.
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
const RUN = 5.5;
const HALF = 0.42;
/** What is looked for of the player: shins, hips, belly, chest (m). */
const BODY = [0.35, 0.8, 1.1, 1.4];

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
  mounds: Mound[];
  openings: Openings;
  plants: { rows: { crop: { matrices: Float32Array; levels: { geometry: BufferGeometry }[] } }[] };
}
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

/** The triangles of all that is drawn from a spot, for `meets`: a corner and two sides of each, in the world. */
function drawnAt(s: Slab): Lot[] {
  const out: number[] = [];
  const [at, to] = [new Matrix4(), new Vector3()];
  for (const { crop } of trial.plants.rows)
    for (let i = 0; i < crop.matrices.length; i += 16) {
      if (Math.hypot(crop.matrices[i + 12]! - s.x, crop.matrices[i + 14]! - s.z) > 0.02) continue;
      at.fromArray(crop.matrices, i);
      const { geometry } = crop.levels[0]!;
      const position = geometry.getAttribute('position');
      const index = geometry.getIndex();
      const n = index?.count ?? position.count;
      for (let t = 0; t < n; t += 3) {
        const [a, b, c] = [0, 1, 2].map((k) =>
          to
            .fromBufferAttribute(position, index ? index.getX(t + k) : t + k)
            .applyMatrix4(at)
            .toArray(),
        ) as [Corner, Corner, Corner];
        out.push(...a, ...b.map((v, k) => v - a[k]!), ...c.map((v, k) => v - a[k]!));
      }
    }
  // In lots of a few next to each other, each in a ball: most lines pass most of them by.
  const lots: Lot[] = [];
  for (let i = 0; i < out.length; i += 9 * LOT) {
    const of = Float64Array.from(out.slice(i, i + 9 * LOT));
    const corners = Array.from({ length: of.length / 3 }, (_, k) => {
      const first = k - (k % 3);
      const p = new Vector3().fromArray(of, k * 3);
      return k % 3 ? p.add(to.fromArray(of, first * 3)) : p;
    });
    lots.push({ of, ball: new Sphere().setFromPoints(corners) });
  }
  return lots;
}
const LOT = 24;
type Corner = [x: number, y: number, z: number];
interface Lot {
  of: Float64Array;
  ball: Sphere;
}
/** Whether a line from `o` along `d` meets any of them within `far`, from either side (Möller, Trumbore). */
function meets(lots: readonly Lot[], o: Vector3, d: Vector3, far: number): boolean {
  return lots.some(({ of, ball: { center: c, radius } }) => {
    const [x, y, z] = [c.x - o.x, c.y - o.y, c.z - o.z];
    const along = Math.min(far, Math.max(0, x * d.x + y * d.y + z * d.z));
    const off = (x - along * d.x) ** 2 + (y - along * d.y) ** 2 + (z - along * d.z) ** 2;
    return off <= (radius + 1e-6) ** 2 && meetsOne(of, o, d, far);
  });
}
function meetsOne(cloth: Float64Array, o: Vector3, d: Vector3, far: number): boolean {
  for (let i = 0; i < cloth.length; i += 9) {
    const [e1x, e1y, e1z] = [cloth[i + 3]!, cloth[i + 4]!, cloth[i + 5]!];
    const [e2x, e2y, e2z] = [cloth[i + 6]!, cloth[i + 7]!, cloth[i + 8]!];
    const px = d.y * e2z - d.z * e2y;
    const py = d.z * e2x - d.x * e2z;
    const pz = d.x * e2y - d.y * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (det === 0) continue;
    const tx = o.x - cloth[i]!;
    const ty = o.y - cloth[i + 1]!;
    const tz = o.z - cloth[i + 2]!;
    const u = (tx * px + ty * py + tz * pz) / det;
    if (u < 0 || u > 1) continue;
    const qx = ty * e1z - tz * e1y;
    const qy = tz * e1x - tx * e1z;
    const qz = tx * e1y - ty * e1x;
    const v = (d.x * qx + d.y * qy + d.z * qz) / det;
    if (v < 0 || u + v > 1) continue;
    const t = (e2x * qx + e2y * qy + e2z * qz) / det;
    if (t >= 0 && t <= far) return true;
  }
  return false;
}
/** One of each kind of tent the camera looks over on a walk. */
const tents = new Map<string, Slab>();
for (const s of trial.slabs)
  if (
    s.h > 1.15 &&
    Math.min(s.w, s.d) > 0.6 &&
    trial.mounds.some((m) => m.top(s.x, s.z, -99) > -99) &&
    !tents.has(s.h.toFixed(1))
  )
    tents.set(s.h.toFixed(1), s);

type Frame = readonly [x: number, z: number, yaw: number];
/** Runs along each side and off from each, the view to eight sides, and turns on the spot, a quarter a second. */
function* routes(s: Slab): Generator<Frame[]> {
  const [c, sn] = [Math.cos(s.yaw), Math.sin(s.yaw)];
  const at = (u: number, v: number) => [s.x + u * c + v * sn, s.z - u * sn + v * c] as const;
  for (const [nu, nv, off, half] of [
    [0, 1, s.d, s.w],
    [0, -1, s.d, s.w],
    [1, 0, s.w, s.d],
    [-1, 0, s.w, s.d],
  ] as const) {
    const on = (along: number, out: number) =>
      at(nu * (off + out) + nv * along, nv * (off + out) + nu * along);
    for (let k = 0; k < 8; k++)
      yield Array.from({ length: 50 }, (_, i) => [
        ...on(-half - 2 + i * RUN * STEP * 0.6, HALF),
        (k * Math.PI) / 4,
      ]);
    for (const out of [HALF, 1.2, 2.2])
      yield Array.from({ length: 120 }, (_, i) => [...on(0, out), (i * Math.PI) / 60] as const);
  }
}

/** Stands all round it, a step apart, and looks every way that has it behind them. */
function* stands(s: Slab): Generator<Frame> {
  const far = Math.hypot(s.w, s.d) + 0.8;
  for (let u = -far; u <= far; u += 0.5)
    for (let v = -far; v <= far; v += 0.5) {
      const [c, sn] = [Math.cos(s.yaw), Math.sin(s.yaw)];
      const [a, b] = [Math.abs(u * c - v * sn), Math.abs(u * sn + v * c)];
      if (a < s.w + 0.35 && b < s.d + 0.35) continue;
      for (let k = 0; k < 12; k++) {
        const yaw = (k * Math.PI) / 6;
        if (Math.cos(Math.atan2(-u, -v) - yaw) > 0.5) yield [s.x + u, s.z + v, yaw];
      }
    }
}

let now = 0;
const out = Array.from({ length: OPENINGS }, () => new Vector3());
/** The camera at the end of each picture of a route, and what is left of the tent. `fights`: or walks. */
function* follow(
  route: Iterable<Frame>,
  aspect: number,
  at: Slab,
  fights: boolean,
  still = fights,
  dt = STEP,
) {
  const camera = new ThirdPersonCamera();
  camera.setAspect(aspect);
  camera.setCollider(new GroundCollider(null, drawnHeight, () => now, trial.mounds));
  const rise = new Rise(trial.mounds, drawnHeight);
  now += 9;
  trial.openings.still = still;
  for (const [x, z, yaw] of route) {
    now += dt;
    const y = drawnHeight(x, z);
    const { rig } = camera;
    const up = rise.over({ x, y, z }, yaw, -rig.viewPitch, now, rig, rig.shoulder, !fights);
    const input = { focus: { x, y, z }, yaw, pitch: -up, aiming: false, side: 1 as const };
    camera.update({ ...input, fighting: fights, still: true }, dt);
    const lens = camera.camera;
    const half = Math.atan(aspect * Math.tan((lens.fov * Math.PI) / 360));
    trial.openings.update(lens.position, now, out, { x, y: y + 1.1, z }, half);
    const left = out.find((v) => Math.hypot(v.x - at.x, v.y - at.z) < 0.1)?.z ?? 1;
    yield { lens, left, x, y, z };
  }
}
type Seen = ReturnType<typeof follow> extends Generator<infer T> ? T : never;
/** How much of the player the cloth covers, and of the lower half of the picture. */
function covered({ lens, x, y, z }: Seen, cloth: readonly Lot[]): [body: number, picture: number] {
  lens.updateMatrixWorld(true);
  const from = lens.position;
  const hits = (to: Vector3, far: number) => meets(cloth, from, to.sub(from).normalize(), far);
  const body = BODY.filter((h) => {
    const to = new Vector3(x, y + h, z);
    return hits(to, to.distanceTo(from));
  }).length;
  let [n, full] = [0, 0];
  const away = from.distanceTo(new Vector3(x, y, z));
  for (let a = -0.9; a < 1; a += 0.45)
    for (let b = -0.95; b < 0; b += 0.3, n++)
      if (hits(new Vector3(a, b, 0.5).unproject(lens), away)) full++;
  return [body / BODY.length, full / n];
}
/**
 * Of all places to stand: how often it covers half of them, or 40 % of the picture's lower half. It
 * is not counted further than `enough`.
 */
function hides(s: Slab, aspect: number, still: boolean, enough = Infinity) {
  const cloth = drawnAt(s);
  let bad = 0;
  for (const spot of stands(s)) {
    let last: Seen | undefined;
    for (const f of follow(Array<Frame>(16).fill(spot), aspect, s, true, still, STEP * 3)) last = f;
    if (
      last!.left < 0.3 ||
      Math.hypot(last!.lens.position.x - s.x, last!.lens.position.z - s.z) > 5
    )
      continue;
    const [body, picture] = covered(last!, cloth);
    if ((body >= 0.5 || picture >= 0.4) && ++bad >= enough) break;
  }
  return bad;
}

describe('a fight beside a tent', () => {
  it('knows every kind of tent', () => expect(tents.size).toBeGreaterThan(2));

  for (const [name, tent] of tents)
    for (const [shape, aspect] of Object.entries({ upright: 390 / 844, sideways: 844 / 390 })) {
      it(`its cloth hides nobody: ${name} m high, ${shape}`, { timeout: 30_000 }, () => {
        // Only the big one ever did: without that, this would say nothing.
        if (tent.h > 2) expect(hides(tent, aspect, false, 4), 'if it stayed').toBe(4);
        expect(hides(tent, aspect, true)).toBe(0);
      });

      it(`it never blinks: ${name} m high, ${shape}`, { timeout: 30_000 }, () => {
        let [blinks, goes] = [0, 0];
        for (const route of routes(tent)) {
          let [was, i, back] = [1, 0, -99];
          for (const { left } of follow(route, aspect, tent, true)) {
            // (All at once: that is outside the picture, where nobody sees it.)
            if (was === 1 && left < 1 && left > 0) {
              goes++;
              if (i - back < 12) blinks++;
            }
            if (left === 1 && was < 1) back = i;
            was = left;
            i++;
          }
        }
        if (tent.h > 2) expect(goes).toBeGreaterThan(3);
        expect(blinks).toBe(0);
      });
    }

  it('it fades, however steeply the camera looks down on it', () => {
    // From the film: the lens right over the big tent, the player turning with their back to it.
    const big = [...tents.values()].find((t) => t.h > 2)!;
    const at = (i: number): Frame => [7.6 - 0.04 * i, -15.2 - 0.04 * i, 2.39];
    const left: number[] = [];
    for (const f of follow(
      Array.from({ length: 60 }, (_, i) => at(i)),
      390 / 844,
      big,
      true,
    ))
      left.push(f.left);
    expect(Math.min(...left)).toBe(0);
    const steps = left.slice(1).map((v, i) => Math.abs(v - left[i]!));
    expect(Math.max(...steps)).toBeLessThan(0.2);
  });

  it('on a walk no tent goes: there the camera looks over it', { timeout: 30_000 }, () => {
    for (const s of tents.values())
      for (const route of routes(s))
        for (const { left } of follow(route, 390 / 844, s, false)) expect(left).toBe(1);
  });
});
