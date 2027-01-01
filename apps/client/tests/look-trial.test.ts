import { readFileSync } from 'node:fs';
import { createRng } from '@fch/shared';
import {
  BoxGeometry,
  type BufferGeometry,
  type InstancedMesh,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Raycaster,
  Sphere,
  Vector3,
} from 'three';
import { describe, expect, it } from 'vitest';
import { readBody } from '../src/scenes/look-trial/body';
import { chooseLookTrial, lookTrial, plainNear } from '../src/scenes/look-trial/flag';
import { type Post, type Slab, steer } from '../src/scenes/look-trial/steer';
import { cells, type Crop, type Level, Scatter } from '../src/scenes/look-trial/scatter';
import { CAMPSITE, groundHeight, TRAIL_LINE, trailDistance } from '../src/scenes/look-trial/layout';
import { drawnHeight, groundMesh } from '../src/scenes/look-trial/ground';
import { type Footprint, Footprints, footprint, TALL } from '../src/scenes/look-trial/footprints';
import { boulder, pebble, ROCK_DEPTH, ROCK_SINK } from '../src/scenes/look-trial/rocks';
import { grove } from '../src/scenes/look-trial/grove';
import { hangings, type Perch, ROPES, tie } from '../src/scenes/look-trial/hang';
import { Openings, OPENINGS, TRUNK_REACH } from '../src/scenes/look-trial/openings';
import { conifer } from '../src/scenes/look-trial/plants';
import { drawn, HALF_VIEW, views } from '../src/scenes/look-trial/lures';
import {
  clearOfHoles,
  hanging,
  leaveTraces,
  OWNERS,
  lures,
  rag,
  stickman,
  TRACES,
  watchers,
  wrong,
} from '../src/scenes/look-trial/traces';
import { log, tent } from '../src/scenes/look-trial/set';

describe('look trial (#315)', () => {
  it('is on only with ?look=trial, and only in builds that allow it', () => {
    expect(lookTrial('?look=trial', true)).toBe(true);
    expect(lookTrial('?look=trial', false)).toBe(false);
    expect(lookTrial('?look=other', true)).toBe(false);
    expect(lookTrial('', true)).toBe(false);
    expect([plainNear('?fade=off'), plainNear('?look=trial'), plainNear('')]).toEqual([
      true,
      false,
      false,
    ]);
  });

  it('reads a sculpted player that is whole and fully weighted to real joints', () => {
    const file = readFileSync(new URL('../src/scenes/look-trial/body.bin', import.meta.url));
    const { geometry, joints } = readBody(new Uint8Array(file).buffer);
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    const skin = geometry.getAttribute('skinIndex');
    const weight = geometry.getAttribute('skinWeight');
    expect(new Set(joints).size).toBe(joints.length);
    let worstWeight = 0;
    let shortest = 1;
    let highest = 0;
    for (let i = 0; i < position.count; i++) {
      let sum = 0;
      for (let k = 0; k < 4; k++) {
        sum += weight.getComponent(i, k);
        expect(skin.getComponent(i, k)).toBeLessThan(joints.length);
      }
      worstWeight = Math.max(worstWeight, Math.abs(sum - 1));
      shortest = Math.min(shortest, Math.hypot(normal.getX(i), normal.getY(i), normal.getZ(i)));
      highest = Math.max(highest, position.getY(i));
    }
    // A zero normal shades as NaN, which bloom turns into white specks.
    expect(shortest).toBeGreaterThan(0.9);
    expect(worstWeight).toBeLessThan(0.02);
    expect(highest).toBeGreaterThan(1.75);
    expect(highest).toBeLessThan(1.95);
    const index = geometry.getIndex()!;
    for (let i = 0; i < index.count; i++) expect(index.getX(i)).toBeLessThan(position.count);
  });

  it('keeps the camp near the ground the simulation walks, and the trail walkable', () => {
    for (let a = 0; a < 6.28; a += 0.4)
      expect(Math.abs(groundHeight(Math.cos(a) * 4, Math.sin(a) * 4))).toBeLessThan(0.4);
    expect(trailDistance(2.2, 0)).toBeLessThan(0.3);
  });

  /** Plants 1 m apart along the view (−Z), from 20 m behind the camera to 79 m ahead. */
  const line = (): Crop => {
    const n = 100;
    const matrices = new Float32Array(n * 16);
    for (let i = 0; i < n; i++) {
      for (const k of [0, 5, 10, 15]) matrices[i * 16 + k] = 1;
      matrices[i * 16 + 14] = 20 - i;
    }
    const geometry = new BoxGeometry();
    const material = new MeshBasicMaterial();
    return {
      material,
      levels: [
        { geometry, until: 10 },
        { geometry, until: 40 },
      ],
      casters: [{ geometry, material }],
      matrices,
      colors: new Float32Array(n * 3).fill(1),
      cell: 2,
      reach: 0.5,
    };
  };

  it('puts every plant in exactly one cell that encloses it', () => {
    const crop = line();
    let next = 0;
    for (const c of cells(crop)) {
      expect(c.start).toBe(next);
      next += c.count;
      for (let i = c.start; i < next; i++)
        expect(Math.abs(crop.matrices[i * 16 + 14]! - c.sphere.center.z)).toBeLessThan(
          c.sphere.radius,
        );
    }
    expect(next).toBe(100);
  });

  it('draws only what is ahead, simpler with distance, and stand-ins only into shadow maps', () => {
    const scatter = new Scatter(1, 30);
    scatter.add(line());
    const [near, far, caster] = scatter.root.children as InstancedMesh[];
    const camera = new PerspectiveCamera(50, 1, 0.1, 200);
    scatter.update(camera);
    expect(near!.count).toBeGreaterThanOrEqual(10);
    expect(near!.count).toBeLessThan(15);
    expect(near!.count + far!.count).toBeGreaterThanOrEqual(39);
    expect(near!.count + far!.count).toBeLessThan(46);
    expect(caster!.count).toBe(0);
    expect(caster!.userData.near).toBeLessThan(caster!.userData.casting as number);
    // Turned round, the 20 behind are ahead.
    camera.rotation.y = Math.PI;
    scatter.update(camera);
    expect(near!.count + far!.count).toBeLessThan(26);
  });

  it('changes models evenly to the end at any frame rate, so nothing shows for one picture', () => {
    for (const rate of [20, 24, 30, 47, 60, 120]) {
      const crop = { ...line(), from: 13, takes: 0.7, levels: [line().levels[1]!], casters: [] };
      const scatter = new Scatter(1, 0);
      scatter.add(crop);
      const [mesh] = scatter.root.children as InstancedMesh[];
      const camera = new PerspectiveCamera(50, 1, 0.1, 200);
      /** How much of a thing is there, by what the shader is told (`lurks`). */
      const whole = (k: number) => {
        const swap = mesh!.geometry.getAttribute('aSwap').array[k]!;
        // As the graphics card has it, in single precision.
        expect(Math.abs(swap)).toBeLessThan(Math.fround(1.9995));
        const t = Math.abs(swap) > 1 ? Math.abs(swap) - 1 : Math.abs(swap);
        return swap === 0 ? 1 : swap > 0 ? t : 1 - t;
      };
      const seen = new Map<number, number[]>();
      for (let i = 0; i < 4 * rate; i++) {
        // To where it leaves, and back to where it comes again.
        camera.position.z = i < 2 * rate ? (-2 * i) / rate : -4 + (2 * (i - 2 * rate)) / rate;
        scatter.update(camera, 1 + i / rate);
        const there = new Set<number>();
        for (let k = 0; k < mesh!.count; k++) {
          const z = mesh!.instanceMatrix.getComponent(k, 14);
          there.add(z);
          if (!seen.has(z))
            seen.set(
              z,
              Array.from({ length: i }, () => 0),
            );
          seen.get(z)!.push(whole(k));
        }
        for (const [z, shares] of seen) if (!there.has(z)) shares.push(0);
      }
      const step = 1 / rate / 0.7 + 0.02;
      const near = [...seen].filter(([z]) => z < -9 && z > -22);
      expect(near.length).toBeGreaterThan(5);
      for (const [z, shares] of near)
        shares.forEach((s, i) => {
          if (i > 1)
            expect(Math.abs(s - shares[i - 1]!), `${rate}/s, ${z}, ${i}`).toBeLessThan(step);
        });
    }
  });

  it('gives way to others who come while the player stands still, the ground at the feet last', () => {
    const camera = new PerspectiveCamera(50, 1, 0.1, 200);
    const scatter = new Scatter(1, 0, 100_000);
    const at = (z: number) => {
      const m = line();
      m.matrices.forEach((_, i) => i % 16 === 14 && (m.matrices[i] = z - (i >> 4) * 0.01));
      return m.matrices;
    };
    const [fine, plain] = [20, 10].map((n) => new BoxGeometry(1, 1, 1, n, n, n)) as [
      BoxGeometry,
      BoxGeometry,
    ];
    const bare = (over: object, z: number) => ({
      ...line(),
      casters: [],
      levels: [
        { geometry: fine, until: 12 },
        { geometry: plain, until: 60 },
      ],
      matrices: at(z).slice(0, 80),
      colors: new Float32Array(15).fill(1),
      ...over,
    });
    scatter.add(bare({ floor: 4 }, -3)); // at the feet
    scatter.add(bare({ keep: 6 }, -5)); // what people made
    scatter.add(bare({}, -8));
    const fines = () =>
      scatter.root.children.filter((_, i) => i % 2 === 0).map((m) => (m as InstancedMesh).count);
    let now = 0;
    const after = (others: number) => {
      scatter.others = others;
      for (let i = 0; i < 100; i++) scatter.update(camera, (now += 0.1));
      return fines();
    };
    expect(after(0)).toEqual([5, 5, 5]);
    // 15 things: 4800 triangles fine, 1200 plain.
    expect(after(40_000)).toEqual([5, 5, 0]);
    expect(after(50_000)).toEqual([0, 5, 0]);
    expect(after(70_000)).toEqual([0, 5, 0]);
    // What stands behind the camera costs nothing; what is ahead does.
    const body = (z: number) => [{ sphere: new Sphere(new Vector3(0, 0, z), 1), cost: 40_000 }];
    scatter.apart = body(30);
    const behind = after(0);
    scatter.apart = body(-30);
    expect([behind, after(0)]).toEqual([
      [5, 5, 5],
      [5, 5, 0],
    ]);
  });

  it('casts by where a shadow falls, not by where the thing stands', () => {
    const casting = (sun: Vector3) => {
      const scatter = new Scatter(1, 30, Infinity, 0, sun.normalize());
      scatter.add(line());
      scatter.update(new PerspectiveCamera(50, 1, 0.1, 200));
      return (scatter.root.children[2] as InstancedMesh).userData.casting as number;
    };
    // Half a metre high under a sun this low, a plant throws its shadow some twenty metres.
    const ahead = casting(new Vector3(0, 0.025, -1));
    const overhead = casting(new Vector3(0, 1, 0));
    expect(ahead).toBeGreaterThan(overhead + 15);
  });

  it('never starts or drops a shadow that shows, walking and turning through any forest', () => {
    const SHOWN = 40;
    const tall = 18;
    const wide = 3;
    for (const seed of ['shadows/a', 'shadows/b'])
      for (const sun of [new Vector3(-0.5, 0.43, -0.72), new Vector3(-0.42, 0.55, -0.72)]) {
        sun.normalize();
        const trees = grove(createRng(seed));
        const matrices = new Float32Array(trees.length * 16);
        trees.forEach((t, i) => {
          for (const k of [0, 5, 10]) matrices[i * 16 + k] = t.size;
          matrices.set([t.x, drawnHeight(t.x, t.z), t.z, 1], i * 16 + 12);
        });
        const geometry = new BoxGeometry(2 * wide, tall, 2 * wide).translate(0, tall / 2, 0);
        const material = new MeshBasicMaterial();
        const scatter = new Scatter(1, SHOWN, Infinity, 0, sun);
        scatter.add({
          material,
          levels: [{ geometry, until: 60 }],
          casters: [{ geometry, material }],
          matrices,
          colors: new Float32Array(trees.length * 3),
          cell: 1,
          reach: 20,
        });
        const caster = scatter.root.children[1] as InstancedMesh;
        const camera = new PerspectiveCamera(60, 0.46, 0.1, 300);
        const p = new Vector3();
        /** Whether any of a tree's shadow lies on ground that is in the picture and near enough. */
        const shows = (key: string) => {
          const [x, z] = key.split(' ').map(Number) as [number, number];
          const t = trees.find((o) => Math.fround(o.x) === x && Math.fround(o.z) === z)!;
          for (let h = 0; h <= 1; h += 0.05)
            for (const side of [-1, 0, 1]) {
              const up = h * tall * t.size;
              const at = side * wide * t.size;
              p.set(t.x + at - (sun.x / sun.y) * up, 0, t.z + at - (sun.z / sun.y) * up);
              p.y = drawnHeight(p.x, p.z);
              if (p.distanceTo(camera.position) > SHOWN) continue;
              p.project(camera);
              if (Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && Math.abs(p.z) < 1) return true;
            }
          return false;
        };
        let last: Set<string> | null = null;
        let changes = 0;
        for (let i = 0; i < 420; i++) {
          // Up the trail, then once round on the spot.
          const z = -Math.min(i, 300) * 0.15;
          camera.position.set(2, drawnHeight(2, z) + 2, z);
          camera.rotation.set(-0.12, i > 300 ? ((i - 300) / 120) * Math.PI * 2 : 0, 0, 'YXZ');
          scatter.update(camera, i / 30);
          const m = caster.instanceMatrix.array;
          const now = new Set<string>();
          for (let k = 0; k < (caster.userData.casting as number); k++)
            now.add(`${m[k * 16 + 12]} ${m[k * 16 + 14]}`);
          for (const key of new Set([...now, ...(last ?? now)])) {
            if (now.has(key) === (last ?? now).has(key)) continue;
            changes++;
            // It may come in a frame before it shows, never after; and go only once it does not.
            if (!now.has(key)) expect(shows(key), `${seed}: ${key} at frame ${i}`).toBe(false);
          }
          // Whatever shows is there, which also says that nothing came late.
          for (const t of i % 10 ? [] : trees) {
            const key = `${Math.fround(t.x)} ${Math.fround(t.z)}`;
            if (shows(key)) expect(now.has(key), `${seed}: ${key} at frame ${i}`).toBe(true);
          }
          last = now;
        }
        expect(changes).toBeGreaterThan(50);
      }
  });

  it('simplifies a view that costs too much, and drops nothing from it', () => {
    const count = (limit: number) => {
      const scatter = new Scatter(1, 0, limit);
      scatter.add(line());
      const [near, far] = scatter.root.children as InstancedMesh[];
      const camera = new PerspectiveCamera(50, 1, 0.1, 200);
      scatter.update(camera);
      const first = [near!.count, far!.count];
      // A camera that is carried changes models a little at a time.
      for (let i = 0; i < 90; i++) scatter.update(camera, i / 30);
      expect([near!.count, far!.count]).toEqual(first);
      return first as [number, number];
    };
    const [near, far] = count(Infinity);
    const [fewer, more] = count(1);
    // It has to be able to give up most of them: stopping at half, one place drew 731 k of 715 k.
    expect(fewer).toBeLessThan(0.4 * near);
    expect(fewer).toBeGreaterThan(0);
    expect(fewer + more).toBe(near + far);
  });

  it('dissolves one model into the next, never over the room it has, and loses nothing', () => {
    for (const room of [120, 1000]) {
      const limit = 900;
      const scatter = new Scatter(1, 0, limit, room);
      const [near, far] = line().levels as [Level, Level];
      near.geometry = new BoxGeometry(1, 1, 1, 2, 2, 2);
      scatter.add({ ...line(), levels: [near, far], casters: [] });
      const meshes = scatter.root.children as InstancedMesh[];
      const camera = new PerspectiveCamera(50, 1, 0.1, 200);
      let [most, seen] = [0, 0];
      for (let i = 0; i < 300; i++) {
        camera.position.z = -i * 0.1;
        scatter.update(camera, i / 30);
        // Whole ones, and each pair of halves: shares in and out are complements, cell by cell.
        const [coming, going] = [new Map<string, number>(), new Map<string, number>()];
        for (const m of meshes)
          for (let k = 0; k < m.count; k++) {
            const swap = m.geometry.getAttribute('aSwap').getX(k);
            const at = `${m.instanceMatrix.getComponent(k, 12)},${m.instanceMatrix.getComponent(k, 14)}`;
            if (swap > 0) coming.set(at, swap);
            if (swap < 0) going.set(at, -swap);
          }
        for (const [at, share] of going)
          if (coming.has(at)) expect(coming.get(at)).toBeCloseTo(share, 5);
        for (const at of coming.keys()) if (!going.has(at)) seen++;
        most = Math.max(most, scatter.swapping);
        expect(scatter.drawn).toBeLessThanOrEqual(limit + room);
      }
      expect(most).toBeGreaterThan(0);
      // Only what comes into range from nothing has no other half.
      expect(seen).toBeLessThan(500);
    }
  });

  it('settles while someone turns on the spot, and gives the detail back further on', () => {
    // Dear to one side of the player only, and the follow camera circles them 4 m out.
    const scatter = new Scatter(1, 0, 60);
    scatter.add(line());
    const camera = new PerspectiveCamera(50, 1, 0.1, 200);
    let now = 0;
    const lap = () =>
      Array.from({ length: 120 }, (_, i) => {
        const a = (i / 120) * Math.PI * 2;
        camera.position.set(4 * Math.sin(a), 2, 4 * Math.cos(a));
        camera.lookAt(0, 1, 0);
        scatter.update(camera, (now += 1 / 30));
        return scatter.near;
      });
    lap();
    const [second, third] = [lap(), lap()];
    expect(new Set([...second, ...third]).size).toBe(1);
    expect(second[0]).toBeLessThan(1);
    camera.position.set(200, 2, 0);
    scatter.update(camera, now);
    expect(scatter.near).toBe(1);
  });
});

describe('look trial: lantern posts', () => {
  const trail = Array.from({ length: 30 }, (_, i) => ({ x: 0, z: -i }));
  const lamp = [0.68, 2.38, 0.03] as const;
  it('keeps its light out of an opened trunk, seen from the trail', () => {
    const post = { kind: 'lanternPost', x: -4, z: -12, yaw: 0 } as const;
    // Without a hole nearby it stays as it was placed.
    expect(clearOfHoles(post, lamp, [], trail)).toBe(0);
    // One right behind the lamp, as seen from eight metres before it.
    const at = { x: -4 + 0.68, z: -12 };
    const hole = { x: at.x * 1.8, z: -4 + (at.z + 4) * 1.8 };
    const yaw = clearOfHoles(post, lamp, [hole], trail);
    expect(yaw).not.toBe(0);
    const apart = (a: number) => {
      const [x, z] = [post.x + 0.68 * Math.cos(a), post.z - 0.68 * Math.sin(a) + 4];
      return Math.abs(Math.atan2(x, z) - Math.atan2(hole.x, hole.z + 4));
    };
    expect(apart(yaw)).toBeGreaterThan(apart(0) + 0.03);
  });
});

type Flat = { x: number; z: number };
describe('look trial: trees the camera comes up to', () => {
  const slots = () => Array.from({ length: OPENINGS }, () => new Vector3());
  /** How much is left of the tree at `x`, `z`: the forest leaves it out, and it fades by itself. */
  const leftOf = (o: Openings, x = 0, z = 0) =>
    o.seen.find((t) => Math.abs(t.x - x) < 0.1 && Math.abs(t.z - z) < 0.1)?.keep ?? 1;
  /** Walks along x at `speed` (m/s), 30 frames a second, and lists what is left of the tree at 0. */
  const walk = (from: number, to: number, speed: number, o: Openings, start = 0) => {
    const out = slots();
    const left: number[] = [];
    const way = Math.sign(to - from);
    const n = Math.ceil((Math.abs(to - from) / speed) * 30);
    for (let i = 0; i <= n; i++) {
      o.update({ x: from + (way * i * speed) / 30, y: 2.4, z: 0.5 }, start + i / 30, out);
      left.push(leftOf(o));
    }
    return left;
  };

  it('go within eight pictures, never between two pictures, and always finish going', () => {
    for (const speed of [1.5, 3.2, 5.5]) {
      const o = new Openings();
      o.tree(0, 0, 0.45);
      const left = walk(6, 1, speed, o);
      expect(left[0]).toBe(1);
      expect(left.at(-1)).toBe(0);
      const half = left.filter((k) => k > 0.01 && k < 0.99).length;
      expect(half).toBeGreaterThanOrEqual(6);
      expect(half).toBeLessThanOrEqual(9);
    }
  });

  it('never come up and go down again within half a second, however the camera swings', () => {
    const rng = createRng('swings');
    for (let run = 0; run < 60; run++) {
      const o = new Openings();
      o.tree(0, 0, 0.45);
      const out = slots();
      const [pace, wide, lag] = [rng.float(1, 9), rng.float(0.3, 2.5), rng.float(0, 6)];
      let was = 1;
      let rose = -Infinity;
      for (let i = 0; i < 600; i++) {
        const now = i / 30;
        const x = 2.9 + wide * Math.sin(now * pace + lag) * Math.sin(now * 0.7);
        o.update({ x, y: 2.4, z: 0.5 }, now, out);
        const left = leftOf(o);
        if (left > was && rose < 0) rose = now;
        if (left < was) {
          expect(now - rose).toBeGreaterThan(0.5);
          // And it had come back whole.
          if (rose > 0) expect(was).toBe(1);
          rose = -Infinity;
        }
        was = left;
      }
    }
  });

  /** How much of a player's width a trunk of radius `r` at `t` covers, seen from `eye`. */
  const share = (eye: Flat, who: Flat, t: Flat, r: number) => {
    const [bx, bz] = [who.x - eye.x, who.z - eye.z];
    const far = Math.hypot(bx, bz);
    const [ax, az] = [t.x - eye.x, t.z - eye.z];
    const along = (ax * bx + az * bz) / far / far;
    if (along <= 0.02 || along >= 1) return 0;
    const [at, wide] = [(ax * bz - az * bx) / far / along, r / along];
    return Math.max(0, Math.min(0.27, at + wide) - Math.max(-0.27, at - wide)) / 0.54;
  };

  it('stay whole beside the player, and give way soon after the camera swings them before them', () => {
    const who = { x: 0, y: 1.1, z: 0 };
    for (const pace of [1.5, 3.5, 5, 7])
      for (const [boom, from] of [
        [3, 2.2],
        [3.7, 2.2],
        [4.2, 3],
      ] as const) {
        const o = new Openings();
        o.tree(0, from, 0.4);
        const out = slots();
        const run: { covers: number; left: number }[] = [];
        for (let i = 0; i < 120; i++) {
          // Round the player to right behind them, where the trunk is, and no further.
          const a = Math.min(Math.PI, 0.4 + (i / 30) * pace);
          const eye = { x: boom * Math.sin(a), y: 2.4, z: -boom * Math.cos(a) };
          o.update(eye, i / 30, out, who);
          run.push({ covers: share(eye, who, { x: 0, z: from }, 0.4), left: leftOf(o, 0, from) });
        }
        const since = run.findIndex((f) => f.covers > 0.5);
        const at = `${pace} ${boom} ${from}`;
        // It knows a fifth of a second ahead, and no sooner; and takes a fifth to go.
        for (const f of run.slice(0, since - 8)) expect(f.left, at).toBe(1);
        // At this pace it looks as if it would only sweep past, until the turn ends there.
        const ends = Math.ceil(((Math.PI - 0.4) / pace) * 30);
        const quick = pace > 3;
        if (!quick) expect(run[since + 1]!.left, at).toBeLessThan(0.5);
        for (const f of run.slice(quick ? Math.max(since, ends) + 12 : since + 4))
          expect(f.left, at).toBe(0);
        expect(leftOf(o, 0, from)).toBe(0);
      }
  });

  it('come back clear of the player by their own width, and in a fight not within a second', () => {
    const who = { x: 0, y: 1.1, z: 0 };
    for (const foe of [null, { x: 1, y: 1.1, z: 1 }]) {
      const o = new Openings();
      o.tree(0, 2.2, 0.4);
      const out = slots();
      let went = -1;
      let back = -1;
      for (let i = 0; i < 86; i++) {
        // It turns up to the trunk, waits with it just beside the player, and turns on.
        const a =
          i < 20 ? -1 + i / 20 : i < 60 ? Math.min(0.25, (i - 20) / 20) : 0.25 + (i - 60) / 20;
        const eye = { x: 4 * Math.sin(a), y: 2.4, z: 4 * Math.cos(a) };
        o.update(eye, i / 30, out, who, undefined, foe);
        const left = leftOf(o, 0, 2.2);
        if (went < 0 && left < 1) went = i;
        if (went >= 0 && left === 0) back = i;
        if (back === i) continue;
        if (back > 0 && left > 0) {
          const beside = 2.2 * Math.sin(a) - 0.4;
          expect(beside).toBeGreaterThan(0.3);
        }
      }
      expect(went).toBeGreaterThan(5);
      expect(back).toBeGreaterThan(60);
      if (foe) expect(back - went).toBeGreaterThan(29);
    }
  });

  it('go together if one stands behind the other, not one after the other', () => {
    const o = new Openings();
    o.tree(0, 1.6, 0.3);
    o.tree(0.35, 2.9, 0.3);
    const out = slots();
    const who = { x: 0, y: 1.1, z: 0 };
    const went = [-1, -1];
    for (let i = 0; i < 60; i++) {
      const a = Math.min(0, -1.2 + i / 25);
      o.update({ x: 4.2 * Math.sin(a), y: 2.4, z: 4.2 * Math.cos(a) }, i / 30, out, who);
      if (went[0]! < 0 && leftOf(o, 0, 1.6) < 1) went[0] = i;
      if (went[1]! < 0 && leftOf(o, 0.35, 2.9) < 1) went[1] = i;
    }
    expect(went[0]).toBeGreaterThan(0);
    expect(Math.abs(went[0]! - went[1]!)).toBeLessThanOrEqual(1);
  });

  it('of a young one the needles go in time too, though a player walks through those', () => {
    const o = new Openings();
    o.tree(0, 0, 1.2, 3.4);
    const out = slots();
    let late = 0;
    for (let i = 0; i < 120; i++) {
      const who = { x: 0.45, y: 1.1, z: 6 - (i * 3.6) / 30 };
      o.update({ x: 0.45, y: 2.5, z: who.z + 4.2 }, i / 30, out, who);
      if (who.z < -0.9 && who.z > -2.2 && leftOf(o) > 0.4) late++;
      if (who.z > 1.3) expect(leftOf(o)).toBe(1);
    }
    expect(late).toBe(0);
  });

  it('hide the player for hardly longer than a quarter of a second when a quick turn stops dead behind them', () => {
    const who = { x: 0, y: 1.1, z: 0 };
    for (const r of [0.33, 0.49])
      for (const way of [1, -1])
        for (let over = 4; over <= 11; over++) {
          const o = new Openings();
          o.tree(0, 1.6, r);
          const out = slots();
          let hidden = 0;
          for (let i = 0; i < 90; i++) {
            const a = way * 1.2 * (1 - Math.min(1, Math.max(0, (i - 40) / over)));
            const eye = { x: 4 * Math.sin(a), y: 2.4, z: 4 * Math.cos(a) };
            o.update(eye, i / 30, out, who);
            if (share(eye, who, { x: 0, z: 1.6 }, r) > 0.9 && leftOf(o, 0, 1.6) > 0.3) hidden++;
          }
          expect(hidden, `${r} ${way} ${over}`).toBeLessThanOrEqual(8);
          expect(leftOf(o, 0, 1.6)).toBe(0);
        }
  });

  it('stay whole when a turn only sweeps them past the player', () => {
    const who = { x: 0, y: 1.1, z: 0 };
    const o = new Openings();
    o.tree(0, 2.6, 0.17);
    const out = slots();
    let most = 0;
    for (let i = 0; i < 60; i++) {
      const a = -2 + (i / 30) * 6;
      const eye = { x: 4.4 * Math.sin(a), y: 2.4, z: 4.4 * Math.cos(a) };
      o.update(eye, i / 30, out, who);
      most = Math.max(most, share(eye, who, { x: 0, z: 2.6 }, 0.17));
      expect(leftOf(o, 0, 2.6)).toBe(1);
    }
    expect(most).toBeGreaterThan(0.8);
  });

  it('of a young tree only what is before the player counts: over a low one one sees them', () => {
    const left = (z: number, ground = 0) => {
      const o = new Openings();
      o.tree(0, z, 1.2, 3.4, ground);
      const out = slots();
      const who = { x: 0, y: 1.1, z: 0 };
      for (let i = 0; i < 20; i++) o.update({ x: 0, y: 2.6, z: 4.6 }, i / 30, out, who);
      return leftOf(o, 0, z);
    };
    // Between them, behind the player, and down in a hollow.
    expect([left(2), left(-1.5), left(2, -3)]).toEqual([0, 1, 1]);
  });

  /** Walks the player past a trunk, the camera `boom` behind and looking along -z. */
  const past = (
    vx: number,
    vz: number,
    start: { x: number; z: number },
    view: number,
    boom = 4.4,
  ) => {
    const o = new Openings();
    o.tree(0, 0, 0.35);
    const out = slots();
    return Array.from({ length: 150 }, (_, i) => {
      const who = { x: start.x + (vx * i) / 30, y: 1, z: start.z + (vz * i) / 30 };
      const eye = { x: who.x + 0.3, y: 2.4, z: who.z + boom };
      o.update(eye, i / 30, out, who, view);
      const left = leftOf(o);
      return { left, covers: share(eye, who, { x: 0, z: 0 }, 0.35) };
    });
  };

  it('give way while they hide a player who walks sideways past them, and come back after', () => {
    let gone = 0;
    for (const speed of [0.6, 1.5, 3.2, 5.5])
      for (const behind of [1.5, 2.5, 3.2]) {
        const run = past(speed, 0, { x: speed < 1 ? -1.5 : -5, z: -behind }, 0.32);
        const at = `${speed} ${behind}`;
        const first = run.findIndex((f) => f.covers > 0.5);
        const last = run.length - 1 - [...run].reverse().findIndex((f) => f.covers > 0.35);
        expect(first).toBeGreaterThan(0);
        for (const f of run.slice(0, Math.max(0, first - 8))) expect(f.left, at).toBe(1);
        for (const f of run.slice(first + 4, last + 1)) {
          expect(f.left, at).toBe(0);
          gone++;
        }
        for (const f of run.slice(last + 50)) expect(f.left, at).toBe(1);
      }
    expect(gone).toBeGreaterThan(40);
  });

  it('do not flicker before a player the camera swings round, however it does', () => {
    const rng = createRng('swings round');
    const who = { x: 0, y: 1, z: 0 };
    let turns = 0;
    for (let run = 0; run < 80; run++) {
      const o = new Openings();
      o.tree(0, rng.float(1, 3.4), 0.4);
      const [pace, wide, lag] = [rng.float(0.5, 6), rng.float(0.1, 1.5), rng.float(0, 6)];
      const out = slots();
      let [was, way, since] = [1, 0, -Infinity];
      for (let i = 0; i < 600; i++) {
        const now = i / 30;
        const a = 0.2 + wide * Math.sin(now * pace + lag) * Math.sin(now * 0.7);
        o.update({ x: 4 * Math.sin(a), y: 2.4, z: 4 * Math.cos(a) }, now, out, who);
        const left = o.seen[0]?.keep ?? 1;
        const next = Math.sign(left - was);
        if (next && next !== way) {
          // (The camera was put there at first, and what was in the way was gone at once.)
          if (since > 0) expect(now - since, `${run} ${i}`).toBeGreaterThan(0.09);
          [way, since] = [next, now];
          turns++;
        }
        was = left;
      }
    }
    expect(turns).toBeGreaterThan(100);
  });

  it('stay whole while a player walks up to them, or by at arm’s length', () => {
    const upTo = past(0, -3.2, { x: 0, z: 6 }, 0.32).filter((_, i) => i < 50);
    const by = past(0, -3.2, { x: 1.6, z: 8 }, 0.32);
    for (const f of [...upTo, ...by]) expect(f.left).toBe(1);
  });

  it('go only if they hide the player the camera follows', () => {
    const left = (who: { x: number; y: number; z: number }) => {
      const o = new Openings();
      o.tree(0, 0, 0.45);
      const out = slots();
      o.update({ x: 0, y: 2, z: 1.2 }, 0, out, who);
      return leftOf(o);
    };
    expect(left({ x: 0, y: 1, z: -3 })).toBe(0);
    expect(left({ x: 3, y: 1, z: 1.2 })).toBe(1);
  });

  it('go by the box round them if people left them, whichever way that is turned', () => {
    const left = (x: number, z: number, y = 1) => {
      const o = new Openings();
      o.prop({ x: 0, z: 0, yaw: Math.PI / 2, size: 1 }, 0, [0.3, 1.2, 2.2]);
      const out = slots();
      o.update({ x, y, z }, 0, out);
      return Math.min(...out.map((v) => v.z));
    };
    // Turned a quarter, its long side lies along x; as broad as a tent, it goes when almost touched.
    expect([left(2.6, 0), left(3.2, 0), left(0, 0.7), left(0, 1.4)]).toEqual([0, 1, 0, 1]);
    expect(left(0, 0, 2.6)).toBe(1);
  });

  it('go if they stand on a post between the camera and the player, and only then', () => {
    const left = (z: number, height: number) => {
      const o = new Openings();
      o.prop({ x: 0.2, z, yaw: 0, size: 1 }, 0, [0.3, height, 0.1]);
      const out = slots();
      o.update({ x: 0, y: 1.8, z: 4 }, 0, out, { x: 0, y: 1.1, z: 0 });
      return Math.min(...out.map((v) => v.z));
    };
    // Half way, behind the player, and a stump half way.
    expect([left(1.2, 2.4), left(-1, 2.4), left(1.2, 0.5)]).toEqual([0, 1, 1]);
  });

  it('go when the lantern on their arm hides the player, or whoever the player fights', () => {
    const left = (post: number, foe: number | null) => {
      const o = new Openings();
      // Its arm reaches 0.68 m along x, at the height the line of sight has there.
      o.prop({ x: post, z: 2.8, yaw: 0, size: 1 }, 0, [0.15, 2.5, 0.08], [0.68, 1.6, 0]);
      const out = slots();
      const at = foe === null ? null : { x: foe, y: 1.1, z: -1 };
      o.update({ x: 0, y: 1.8, z: 4.8 }, 0, out, { x: 0, y: 1.1, z: 0 }, undefined, at);
      return Math.min(...out.map((v) => v.z));
    };
    // The lantern before the player, before nobody, and before the foe beside them.
    expect([left(-0.68, null), left(0.5, null), left(0.5, 3.2)]).toEqual([0, 1, 0]);
  });

  it('are gone as far as a tent or hut goes if it stands between, and only then', () => {
    const left = (eye: [number, number], who: [number, number]) => {
      const o = new Openings();
      o.big({ x: 0, z: 0, yaw: 0, size: 1 }, 0, [1.7, 1.8, 1.2]);
      const out = slots();
      const at = { x: who[0], y: 1.1, z: who[1] };
      o.update({ x: eye[0], y: 2, z: eye[1] }, 0, out, at);
      return Math.min(...out.map((v) => v.z));
    };
    // Behind it, in it, before it with the player's back to it, beside it, both before it.
    expect(left([0, 2.6], [0, -1.6])).toBe(0);
    expect(left([0, 0.5], [0, -3])).toBe(0);
    expect(left([0, 5.4], [0, 1.7])).toBe(1);
    expect(left([2.4, 2.6], [2.4, -1.6])).toBe(1);
    expect(left([0, -5], [0, -1.6])).toBe(1);
  });

  it('are gone before a turn beside a tent brings it between', () => {
    const o = new Openings();
    o.big({ x: 0, z: 0, yaw: 0, size: 1 }, 0, [1.7, 1.8, 1.2]);
    const out = slots();
    const who = { x: 0, y: 1.1, z: -1.9 };
    let last = 1;
    for (let i = 0; i <= 90; i++) {
      const a = Math.PI * Math.min(1, Math.max(0, (i - 15) / 50));
      o.update({ x: 3.8 * Math.sin(a), y: 2, z: who.z - 3.8 * Math.cos(a) }, i / 30, out, who);
      const left = Math.min(...out.map((v) => v.z));
      // Never at once, unless nobody sees it.
      expect(last - left).toBeLessThan(0.13);
      last = left;
    }
    expect(last).toBe(0);
  });

  it('are never left half gone, nor flicker, wherever someone stops', () => {
    for (let at = 2.4; at < 3.5; at += 0.05) {
      const o = new Openings();
      o.tree(0, 0, 0.45);
      const out = slots();
      walk(6, at, 3.2, o);
      const seen = new Set<number>();
      // Standing still, breathing a few centimetres to and fro.
      for (let i = 0; i < 90; i++) {
        o.update({ x: at + 0.06 * Math.sin(i * 0.7), y: 2.4, z: 0.5 }, 10 + i / 30, out);
        if (i > 20) seen.add(leftOf(o));
      }
      expect(seen.size).toBe(1);
      expect([0, 1]).toContain([...seen][0]);
    }
  });

  it('have room for all that can go at once, and no two pass for one', () => {
    const trees = grove();
    for (const t of trees) {
      const close = trees.filter((o) => Math.hypot(o.x - t.x, o.z - t.z) < TRUNK_REACH);
      expect(close.length).toBe(1);
    }
    const left = leaveTraces(trees, TRAIL_LINE);
    for (const a of left)
      for (const t of trees) expect(Math.hypot(a.x - t.x, a.z - t.z)).toBeGreaterThan(TRUNK_REACH);
    const near = (x: number, z: number) =>
      [...trees, ...left].filter((t) => Math.hypot(t.x - x, t.z - z) < 3.15).length;
    let most = 0;
    for (let x = -30; x < 30; x += 0.5)
      for (let z = -85; z < 30; z += 0.5) most = Math.max(most, near(x, z));
    expect(most).toBeLessThanOrEqual(OPENINGS);
  });
});

describe('look trial: the menu choice and the walk', () => {
  it('can be chosen from the menu, and still only where it is allowed', () => {
    chooseLookTrial(true);
    expect(lookTrial('', true)).toBe(true);
    expect(lookTrial('', false)).toBe(false);
    chooseLookTrial(false);
    expect(lookTrial('', true)).toBe(false);
    expect([plainNear('?fade=off'), plainNear('?look=trial'), plainNear('')]).toEqual([
      true,
      false,
      false,
    ]);
  });

  /** Walks for `ticks`, asking for the same thing every tick. */
  const walk = (from: { x: number; z: number }, yaw: number, ticks: number, posts: Post[]) => {
    const at = { ...from };
    let nearest = Infinity;
    for (let i = 0; i < ticks; i++) {
      const cmd = { moveX: 0, moveY: 1, yaw };
      steer(cmd, at, posts);
      expect(Math.hypot(cmd.moveX, cmd.moveY)).toBeLessThanOrEqual(1 + 1e-9);
      at.x += (cmd.moveX * Math.cos(yaw) - cmd.moveY * Math.sin(yaw)) * 0.15;
      at.z += (-cmd.moveX * Math.sin(yaw) - cmd.moveY * Math.cos(yaw)) * 0.15;
      for (const p of posts) nearest = Math.min(nearest, Math.hypot(p.x - at.x, p.z - at.z) - p.r);
    }
    return { at, nearest };
  };

  it('leaves the input alone in the open', () => {
    const cmd = { moveX: 0.3, moveY: 0.8, yaw: 0.7 };
    steer(cmd, { x: 0, z: 0 }, [{ x: 5, z: 5, r: 0.5, h: 1 }]);
    expect(cmd.moveX).toBeCloseTo(0.3);
    expect(cmd.moveY).toBeCloseTo(0.8);
  });

  it('keeps out of a tent from every side, and lets whoever slides along it go on', () => {
    const tent: Slab = { x: 0, z: 0, yaw: 0.5, w: 1.1, d: 1.6, h: 1 };
    const [sin, cos] = [Math.sin(tent.yaw), Math.cos(tent.yaw)];
    let held = 0;
    for (let a = 0; a < 6.28; a += 0.1)
      for (const aim of [-0.5, -0.25, 0, 0.25, 0.5]) {
        const at = { x: 4 * Math.sin(a), z: 4 * Math.cos(a) };
        for (let i = 0; i < 90; i++) {
          const cmd = { moveX: 0, moveY: 1, yaw: a + aim };
          steer(cmd, at, [], [tent]);
          const [s, c] = [Math.sin(cmd.yaw), Math.cos(cmd.yaw)];
          at.x += (cmd.moveX * c - cmd.moveY * s) * 0.12;
          at.z += (-cmd.moveX * s - cmd.moveY * c) * 0.12;
          const [u, v] = [at.x * cos - at.z * sin, at.x * sin + at.z * cos];
          const out = Math.hypot(
            Math.max(0, Math.abs(u) - tent.w),
            Math.max(0, Math.abs(v) - tent.d),
          );
          if (out < 0.6) held++;
          expect(out, `from ${a}, aim ${aim}`).toBeGreaterThan(0.2);
        }
        // Whoever aims well off its middle comes round it.
        if (Math.abs(aim) === 0.5) expect(Math.hypot(at.x, at.z)).toBeGreaterThan(3);
      }
    expect(held).toBeGreaterThan(500);
  });

  it('slides round a trunk instead of through it', () => {
    const { at, nearest } = walk({ x: 0.1, z: 0 }, 0, 80, [{ x: 0, z: -5, r: 0.5, h: 1 }]);
    expect(nearest).toBeGreaterThan(0.1);
    expect(at.z).toBeLessThan(-6);
  });

  it('keeps the player in the forest, whichever way they go', () => {
    for (let yaw = 0; yaw < 6.28; yaw += 0.4) {
      const { at } = walk({ x: 2, z: 0 }, yaw, 1500, []);
      expect(Math.abs(at.x)).toBeLessThan(36);
      expect(at.z).toBeGreaterThan(-80);
      expect(at.z).toBeLessThan(30);
    }
  });

  it('leaves traces of people by rule: off the trail, clear of the trees, apart and all kinds', () => {
    const trees = grove();
    const left = leaveTraces(trees, TRAIL_LINE);
    expect(left).toEqual(leaveTraces(trees, TRAIL_LINE));
    expect(new Set(left.map((o) => o.kind)).size).toBe(Object.keys(TRACES).length);
    left.forEach((a, i) => {
      expect(trailDistance(a.x, a.z)).toBeGreaterThan(2.3);
      for (const t of trees) expect(Math.hypot(t.x - a.x, t.z - a.z)).toBeGreaterThan(0.85);
      for (const b of left.slice(i + 1))
        expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(5.4);
    });
  });

  it('never lines the way with one thing over and over', () => {
    const left = leaveTraces(grove(), TRAIL_LINE);
    // Beside the trail, the next of a kind is far out of sight; lanterns are lights to walk by.
    const by = left.filter((o) => trailDistance(o.x, o.z) < 5 && o.kind !== 'lanternPost');
    for (const a of by)
      for (const b of by)
        if (a !== b && a.kind === b.kind)
          expect(Math.hypot(a.x - b.x, a.z - b.z), a.kind).toBeGreaterThan(30);
    const lamps = left.filter((o) => o.kind === 'lanternPost' && trailDistance(o.x, o.z) < 5);
    expect(lamps.length).toBeLessThan(2);
    // At the tower's foot, a few people's boots, and no two the same.
    expect(OWNERS.length).toBeGreaterThan(3);
    expect(OWNERS.length).toBeLessThan(7);
    expect(new Set(OWNERS.map(({ size, dye }) => `${size} ${dye}`)).size).toBe(OWNERS.length);
  });

  it('shows something to walk towards from anywhere, whichever way you look', () => {
    const trees = grove();
    const seen = lures(leaveTraces(trees, TRAIL_LINE));
    // Not the spots the rule itself looked from.
    const spots = views(400, trees, createRng('look-trial/test-views'));
    const share = (half: number) =>
      spots.filter((v) => drawn(v, v.h, seen, trees, half)).length / spots.length;
    expect(share(Math.PI)).toBe(1);
    expect(share(Math.PI / 4)).toBeGreaterThan(0.85);
    // What an upright phone shows at once, turned any which way.
    expect(share(HALF_VIEW)).toBeGreaterThan(0.5);
  });

  it('keeps something wrong in sight of most places, by day too', () => {
    const trees = grove();
    const odd = wrong(leaveTraces(trees, TRAIL_LINE), watchers(TRAIL_LINE, trees));
    const spots = views(400, trees, createRng('look-trial/test-views'));
    const share = (of: typeof odd) =>
      spots.filter((v) => drawn(v, v.h, of, trees, Math.PI)).length / spots.length;
    expect(share(odd)).toBeGreaterThan(0.85);
    // By day a watcher is hardly there, so the rest must do most of it.
    expect(share(wrong(leaveTraces(trees, TRAIL_LINE), []))).toBeGreaterThan(0.8);
  });

  it('has something wrong to pass every five seconds of the walk up the trail', () => {
    const odd = wrong(leaveTraces(grove(), TRAIL_LINE), []);
    let since = 0;
    TRAIL_LINE.forEach((p, i) => {
      const from = TRAIL_LINE[i - 1];
      if (!from || p.z > 0 || p.z < -62) return;
      since += Math.hypot(p.x - from.x, p.z - from.z);
      if (odd.some((o) => Math.hypot(o.x - p.x, o.z - p.z) < 5)) since = 0;
      // At a walk, 3.6 m a second.
      expect(since).toBeLessThan(18);
    });
  });

  it('stands feet and shadows on the ground as drawn, triangle by triangle', () => {
    const mesh = new Mesh(groundMesh(), new MeshBasicMaterial());
    mesh.updateMatrixWorld(true);
    const ray = new Raycaster();
    const rng = createRng('look-trial/test-ground');
    for (let i = 0; i < 40; i++) {
      const [x, z] = [rng.float(-20, 20), rng.float(-60, 20)];
      ray.set(new Vector3(x, 40, z), new Vector3(0, -1, 0));
      expect(drawnHeight(x, z)).toBeCloseTo(ray.intersectObject(mesh)[0]!.point.y, 4);
    }
    mesh.geometry.dispose();
  });

  it('beds every boulder and pebble: none shows an underside, however steep the ground', () => {
    const rng = createRng('look-trial/test-rocks');
    const at = new Vector3();
    for (const detail of [0, 1, 2] as const)
      for (let s = 0; s < 24; s++) {
        const make = s % 2 ? pebble : boulder;
        const p = make(`rock${s}`, detail).getAttribute('position');
        let [top, wide] = [0, 0];
        for (let i = 0; i < p.count; i++) {
          top = Math.max(top, p.getY(i));
          wide = Math.max(wide, Math.hypot(p.getX(i), p.getZ(i)));
        }
        expect(top).toBeGreaterThan(0.45);
        expect(wide).toBeLessThan(1.5);
        for (let k = 0; k < 20; k++) {
          const [x, z, size] = [
            rng.float(-30, 30),
            rng.float(-90, 30),
            rng.float(s % 2 ? 0.05 : 0.14, s % 2 ? 0.25 : 1.2),
          ];
          for (let i = 0; i < p.count; i++) {
            at.fromBufferAttribute(p, i);
            if (at.y > -ROCK_DEPTH + 0.03) continue;
            const foot = drawnHeight(x, z) + (at.y - ROCK_SINK) * size;
            expect(foot).toBeLessThan(drawnHeight(x + at.x * size, z + at.z * size));
          }
        }
      }
  });

  it('knows how far a plant is from anything people left, whichever way that is turned', () => {
    const all = new Footprints();
    all.add(footprint([new BoxGeometry(2, 1, 0.4)]), 5, -3, Math.PI / 2, 1.5);
    // Turned a quarter, it is 0.6 m wide and 3 m deep.
    expect(all.gap(5, -3)).toBe(0);
    expect(all.gap(5, -4.3)).toBeLessThan(0.05);
    expect(all.gap(6, -3)).toBeGreaterThan(0.5);
    expect(all.gap(6, -3)).toBeLessThan(0.9);
    expect(all.gap(5, -5.5)).toBeGreaterThan(0.75);
    expect(all.gap(20, 20)).toBe(2);
    // What hangs overhead takes no ground.
    const high = new BoxGeometry(2, 1, 2).translate(0, 5, 0);
    expect(footprint([high]).gap.length).toBe(0);
  });

  it('ties every rope to a branch of its tree, or hangs nothing', () => {
    const pine = conifer({
      seed: 'test',
      height: 17,
      girth: 0.4,
      clear: 2.6,
      spread: 3.4,
      tiers: 20,
      bark: ['#444', '#666'],
      colors: { dark: '#123', mid: '#234', light: '#345' },
    });
    expect(pine.perches.length).toBeGreaterThan(10);
    const tree = { x: 14, z: -30, yaw: 1.1, size: 1.1 };
    const at = tie(tree, pine.perches, 4.2, [0.8, 1.25], () => true)!;
    const top = groundHeight(at.x, at.z) + 4.2 * at.size;
    const near = pine.perches.map((p) => {
      const v = new Vector3(p.x, p.y, p.z)
        .multiplyScalar(tree.size)
        .applyAxisAngle(new Vector3(0, 1, 0), tree.yaw);
      return v.distanceTo(
        new Vector3(at.x - tree.x, top - groundHeight(tree.x, tree.z), at.z - tree.z),
      );
    });
    expect(Math.min(...near)).toBeLessThan(0.01);
    expect(tie(tree, pine.perches, 40, [0.8, 1.25], () => true)).toBeNull();
    expect(tie(tree, pine.perches, 4.2, [0.8, 1.25], () => false)).toBeNull();
  });

  it('keeps everything people made out of everything else, over its whole height', () => {
    // Every spot of a shape seen from above, thinned out: no shape is thinner than the gap asked.
    const spots = (f: Footprint) =>
      Array.from({ length: f.gap.length }, (_, k) => k)
        .filter((k) => f.gap[k] === 0)
        .map((k) => [f.x0 + 0.15 * (k % f.nx), f.z0 + 0.15 * Math.floor(k / f.nx)] as const);
    const kinds = Object.fromEntries(
      Object.entries(TRACES).map(([k, make]) => [k, footprint([make().shape], TALL)]),
    );
    const camp = tent();
    const FIXED: [Footprint, { x: number; z: number; yaw: number; size: number }][] = [
      [
        footprint([camp.wood!, camp.cloth!], TALL),
        { x: CAMPSITE.x + 0.9, z: CAMPSITE.z - 1.4, yaw: -0.75, size: 1.12 },
      ],
    ];
    const shapes = {
      over: footprint([hanging()], TALL),
      low: footprint([stickman(ROPES.low)], TALL),
      high: footprint([stickman(ROPES.high)], TALL),
      rag: footprint([rag(ROPES.rag)], TALL),
    };
    // Boughs all round a trunk at every height: more to choose from than any real tree has.
    const perches: Perch[] = Array.from({ length: 160 }, (_, i) => ({
      x: Math.cos(i * 2.4) * (0.6 + (i % 7) * 0.5),
      z: Math.sin(i * 2.4) * (0.6 + (i % 7) * 0.5),
      y: 3.5 + (i % 11) * 0.5,
    }));
    let hung = 0;
    for (let seed = 0; seed < 12; seed++) {
      const trees = grove(createRng(`look-trial/test-forest${seed}`));
      const standing = new Footprints();
      for (const [f, o] of FIXED) standing.add(f, o.x, o.z, o.yaw, o.size);
      const rng = createRng(`look-trial/test-left${seed}`);
      const left = leaveTraces(trees, TRAIL_LINE, rng, standing, kinds);
      const all = [...FIXED, ...left.map((o) => [kinds[o.kind]!, { ...o, size: 1 }] as const)];
      const things = Object.entries(
        hangings(
          trees,
          Array.from({ length: 8 }, () => perches),
          (x, z) => standing.gap(x, z),
        ),
      ).flatMap(([k, at]) => at.map((o) => [shapes[k as keyof typeof shapes], o] as const));
      hung += things.length;
      const every = [...all, ...things];
      every.forEach(([f, o], i) => {
        const others = new Footprints();
        every.forEach(([g, q], j) => {
          if (j > i && Math.hypot(q.x - o.x, q.z - o.z) < 14)
            others.add(g, q.x, q.z, q.yaw, q.size);
        });
        const [cos, sin] = [Math.cos(o.yaw) * o.size, Math.sin(o.yaw) * o.size];
        const least = Math.min(
          ...spots(f).map(([x, z]) => others.gap(o.x + x * cos + z * sin, o.z + z * cos - x * sin)),
        );
        expect(least, `${seed}: ${i} at ${o.x.toFixed(1)}, ${o.z.toFixed(1)}`).toBeGreaterThan(0.1);
      });
    }
    expect(hung).toBeGreaterThan(12 * 8);
  }, 60_000);

  it('keeps stones out from under the belly of a log, all along it', () => {
    const [length, r] = [1.9, 0.21];
    const standing = new Footprints();
    standing.add(footprint([log(length, r, 'log-test')], TALL), 3, -2, 0.7);
    const [cos, sin] = [Math.cos(0.7), Math.sin(0.7)];
    const stones = Array.from({ length: 3000 }, (_, i) => ({
      x: 3 + (((i * 0.7549) % 1) - 0.5) * 4,
      z: -2 + (((i * 0.5698) % 1) - 0.5) * 4,
      size: 0.05 + 0.15 * ((i * 0.31) % 1),
    }));
    const left = standing.clear(stones, 0.2);
    expect(left.length).toBeGreaterThan(1500);
    for (const { x, z, size } of left) {
      const [dx, dz] = [x - 3, z + 2];
      const across = Math.max(0, Math.abs(dx * sin + dz * cos) - r);
      const along = Math.max(0, Math.abs(dx * cos - dz * sin) - length / 2);
      expect(Math.hypot(across, along)).toBeGreaterThan(size);
    }
  });

  it('counts nothing as seen through a tree, too far off or out of the picture', () => {
    const lure = { x: 0, z: -20, reach: 24 };
    const eye = { x: 0, z: 0 };
    const tree = { kind: 0, x: 0.2, z: -10, yaw: 0, size: 1, tint: 0, r: 3.4 };
    expect(drawn(eye, 0, [lure], [])).toBe(true);
    expect(drawn(eye, 0, [lure], [tree])).toBe(false);
    expect(drawn(eye, 0, [{ ...lure, reach: 15 }], [])).toBe(false);
    expect(drawn(eye, 1, [lure], [])).toBe(false);
  });

  it('draws the same figure of branches from far off, for much less', () => {
    const box = (g: BufferGeometry) => {
      g.computeBoundingBox();
      return [...g.boundingBox!.min.toArray(), ...g.boundingBox!.max.toArray()];
    };
    const [effigy, cairn] = [TRACES.effigy(), TRACES.cairn()];
    for (const [near, far] of [
      [effigy.shape, effigy.far],
      [cairn.shape, cairn.far],
      [stickman(), stickman(undefined, true)],
      [hanging(), hanging(undefined, undefined, true)],
    ] as const) {
      const [a, b] = [box(near), box(far!)];
      a.forEach((v, i) => expect(Math.abs(v - b[i]!)).toBeLessThan(0.1));
      expect(far!.index!.count).toBeLessThan(0.45 * near.index!.count);
    }
  });

  it('draws wood grain across the broad side of the notice board, front and back', () => {
    const { shape } = TRACES.notices();
    const [at, uv, index] = [
      shape.getAttribute('position'),
      shape.getAttribute('uv'),
      shape.index!,
    ];
    const grain = { front: 0, back: 0 };
    for (let i = 0; i < index.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => index.getX(i + k));
      const p = [a!, b!, c!].map((k) => new Vector3().fromBufferAttribute(at, k));
      // The boards' faces, a metre and more long, that look straight out.
      const [x, y, z] = (['x', 'y', 'z'] as const).map((k) => {
        const all = p.map((q) => q[k]);
        return Math.max(...all) - Math.min(...all);
      });
      if (x! < 1 || y! < 0.1 || z! > 0.01) continue;
      const us = [a!, b!, c!].map((k) => uv.getX(k));
      expect(Math.max(...us) - Math.min(...us)).toBeGreaterThan(0.1);
      grain[p[0]!.z > 0.01 ? 'front' : 'back']++;
    }
    expect(grain).toEqual({ front: 8, back: 8 });
  });
});
