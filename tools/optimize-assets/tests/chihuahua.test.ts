import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Document, Primitive } from '@gltf-transform/core';
import { beforeAll, describe, expect, it } from 'vitest';
import { CLIPS } from '../src/chihuahua/clips';
import type { Vec3 } from '../src/chihuahua/field';
import { add, FEET, mul, solve, STAND, turn, type Pose, type Quat } from '../src/chihuahua/rig';
import { body, joint, SKELETON } from '../src/chihuahua/sculpt';
import { createIO } from '../src/optimize';

/** Where each foot's ball ends up when the solved rotations are played on the skeleton. */
function balls(pose: Pose): Vec3[] {
  const f = solve(pose);
  const at = new Map<string, { q: Quat; p: Vec3 }>();
  for (const b of SKELETON) {
    const q = f.rotations.get(b.name)!;
    if (!b.parent) at.set(b.name, { q, p: f.root });
    else {
      const up = at.get(b.parent)!;
      const local = b.name === 'Hips' ? f.hips : add(b.at, joint(b.parent), -1);
      at.set(b.name, { q: mul(up.q, q), p: add(up.p, turn(up.q, local)) });
    }
  }
  return FEET.map((foot) => {
    const bone = `${foot[0] === 'F' ? 'Paw' : 'Hock'}.${foot[1]}`;
    const { q, p } = at.get(bone)!;
    return add(p, turn(q, add(STAND[foot], joint(bone), -1)));
  });
}

describe('the chihuahua sculpt', () => {
  it('is a real chihuahua’s size: 20 to 25 cm at the withers', () => {
    let top = 0;
    for (let y = 0.15; y < 0.3; y += 0.0005) if (body(0, y, 0.03) < 0) top = y;
    expect(top).toBeGreaterThan(0.2);
    expect(top).toBeLessThan(0.25);
  });

  it.each(['Walk', 'Trot', 'Run', 'Sprint'])(
    '%s: planted feet stay on the ground, at its speed',
    (name) => {
      const clip = CLIPS.find((c) => c.name === name)!;
      const dt = clip.seconds / 240;
      let planted = 0;
      for (let i = 0; i < 240; i++) {
        const [a, b] = [clip.at(i * dt), clip.at((i + 1) * dt)];
        const [pa, pb] = [balls(a), balls(b)];
        FEET.forEach((foot, k) => {
          expect(pa[k]![1]).toBeGreaterThan(-0.002);
          const [ga, gb] = [a.feet![foot]!.at, b.feet![foot]!.at];
          // Down in both frames, and not on the wrap into the next stride.
          if (ga[1] !== 0 || gb[1] !== 0) return;
          planted++;
          expect((pa[k]![2] - pb[k]![2]) / dt / clip.speed!).toBeCloseTo(1, 1);
        });
      }
      expect(planted).toBeGreaterThan(30);
    },
  );

  it('loops close: the first and last frames match', () => {
    for (const clip of CLIPS.filter((c) => c.loop)) {
      const [a, b] = [solve(clip.at(0)), solve(clip.at(clip.seconds))];
      for (const [bone, q] of a.rotations) {
        const r = b.rotations.get(bone)!;
        const same = Math.abs(q.reduce((s, v, i) => s + v * r[i]!, 0));
        expect(same, `${clip.name} ${bone}`).toBeGreaterThan(0.9999);
      }
    }
  });
});

describe('chihuahua.glb', () => {
  let doc: Document;
  let prims: Primitive[];
  beforeAll(async () => {
    const path = '../../../apps/client/public/assets/core/models/chihuahua.glb';
    const io = await createIO();
    doc = await io.readBinary(await readFile(fileURLToPath(new URL(path, import.meta.url))));
    prims = doc
      .getRoot()
      .listMeshes()
      .flatMap((m) => m.listPrimitives());
  });

  it('is three draws within the art direction’s 3–5k triangles', () => {
    expect(prims.map((p) => p.getMaterial()!.getName()).sort()).toEqual(['Coat', 'Eyes', 'Trim']);
    const triangles = prims.reduce((n, p) => n + p.getIndices()!.getCount() / 3, 0);
    expect(triangles).toBeGreaterThan(3000);
    expect(triangles).toBeLessThanOrEqual(5010);
  });

  it('carries every clip', () => {
    const names = doc
      .getRoot()
      .listAnimations()
      .map((a) => a.getName());
    expect(names.sort()).toEqual(CLIPS.map((c) => c.name).sort());
  });
});
