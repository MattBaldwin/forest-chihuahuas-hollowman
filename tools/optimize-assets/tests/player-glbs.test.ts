import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Document } from '@gltf-transform/core';
import { PIECES } from '../src/compose-players';
import { BODY_SHAPES } from '../src/body-shapes';
import { type Garment, garment, lowest, radiusAt, sliceAt } from '../src/garment-fit';
import { createIO } from '../src/optimize';
import { SHOE, SHOE_SHAPES } from '../src/shoes';
import { HEAD_MOUNT, invertAffine, type Vec3 } from '../src/player-bodies';

const models = fileURLToPath(
  new URL('../../../apps/client/public/assets/core/models/', import.meta.url),
);

/** The shipped (optimized) player bodies, as the client loads them. */
describe('shipped player bodies', () => {
  for (const file of ['player-male.glb', 'player-female.glb']) {
    it(`${file}: every piece hangs on the head mount with its own slot material`, async () => {
      const doc = await (await createIO()).read(models + file);
      const nodes = doc.getRoot().listNodes();
      const mount = nodes.find((n) => n.getName() === HEAD_MOUNT)!;
      expect(mount).toBeDefined();
      for (const { name, slot } of PIECES) {
        const node = nodes.find((n) => n.getName() === name);
        expect(node?.getParentNode(), name).toBe(mount);
        // Optimizing merges identical materials: each slot must survive as its own.
        const materials = node!
          .getMesh()!
          .listPrimitives()
          .map((p) => p.getMaterial()?.getName());
        // Scalp hair is one opaque piece (a mass and sculpted locks: one material, one shader),
        // beards a base and strand shells (issue #151); the close crop and stubble are a single
        // layer.
        const second = { Hair: undefined, FacialHair: 'FacialHairShell', Stubble: undefined }[slot];
        expect(materials, name).toEqual(second ? [slot, second] : [slot]);
        if (slot === 'Hair' && name !== 'Hair_BUZZ') {
          // The mass's edge cut (second UV set) and the locks' shading (vertex colour).
          const prim = node!.getMesh()!.listPrimitives()[0]!;
          expect(prim.getAttribute('TEXCOORD_1'), name).toBeTruthy();
          expect(prim.getAttribute('COLOR_0'), name).toBeTruthy();
        }
      }
      const stubble = doc
        .getRoot()
        .listMaterials()
        .find((m) => m.getName() === 'Stubble')!;
      expect(stubble.getAlphaMode()).toBe('BLEND');
      expect(stubble.getAlpha()).toBeLessThan(1);
    });
  }

  for (const file of ['player-male.glb', 'player-female.glb']) {
    it(`${file}: the head is one fitted skin with painted lips, textured eyes and soft brows`, async () => {
      const doc = await (await createIO()).read(models + file);
      const nodes = doc.getRoot().listNodes();
      // The women's scalp is joined into the head itself: no separate scalp mesh, no seam.
      expect(nodes.some((n) => n.getName() === 'Scalp')).toBe(false);
      const head = nodes.find((n) => n.getName().endsWith('_Head') && n.getMesh())!;
      const prims = head.getMesh()!.listPrimitives();
      const by = (name: string) => prims.filter((p) => p.getMaterial()?.getName() === name);
      expect(by('Skin')).toHaveLength(1);
      // Painted skin (lips, flush, lash line) as vertex colours on the face.
      expect(by('Skin')[0]!.getAttribute('COLOR_0')).toBeTruthy();
      // Two eyeballs, mapped for eye.png; two brow cards with hair-flow UVs and a shell layer.
      expect(by('Eye')).toHaveLength(2);
      expect(by('Eyebrows')).toHaveLength(2);
      for (const p of by('Eye')) expect(p.getAttribute('TEXCOORD_0')).toBeTruthy();
      for (const p of by('Eyebrows')) {
        expect(p.getAttribute('TEXCOORD_0')).toBeTruthy();
        expect(p.getAttribute('TEXCOORD_1')).toBeTruthy();
      }
    });
  }

  /** Triangles in a node's mesh. */
  const triangles = (doc: Document, name: string) =>
    doc
      .getRoot()
      .listNodes()
      .find((n) => n.getName() === name)!
      .getMesh()!
      .listPrimitives()
      .reduce((sum, p) => sum + p.getIndices()!.getCount() / 3, 0);

  for (const file of ['player-male.glb', 'player-female.glb']) {
    it(`${file}: the heaviest look stays within the 14k-triangle LOD0 budget`, async () => {
      const doc = await (await createIO()).read(models + file);
      const body = doc
        .getRoot()
        .listNodes()
        .filter((n) => n.getSkin() && n.getMesh())
        .reduce(
          (sum, n) =>
            sum +
            n
              .getMesh()!
              .listPrimitives()
              .reduce((s, p) => s + p.getIndices()!.getCount() / 3, 0),
          0,
        );
      const hair = Math.max(
        ...PIECES.filter((p) => p.slot === 'Hair').map((p) => triangles(doc, p.name)),
      );
      const facial = Math.max(
        ...PIECES.filter((p) => p.slot !== 'Hair').map((p) => triangles(doc, p.name)),
      );
      const scalp = doc
        .getRoot()
        .listNodes()
        .some((n) => n.getName() === 'Scalp')
        ? triangles(doc, 'Scalp')
        : 0;
      // Smoothed, not a low-poly block (owner bar), and within the per-character budget.
      expect(body).toBeGreaterThan(7000);
      // Scalp hair within its own budget (issue #151 review).
      expect(hair).toBeLessThanOrEqual(3_200);
      expect(body + hair + facial + scalp).toBeLessThanOrEqual(14_000);
    });
  }

  for (const [name, shape] of Object.entries(BODY_SHAPES)) {
    it(`${name}.glb: the trousers end inside the shirt, all the way round (#260)`, async () => {
      const doc = await (await createIO()).read(`${models}${name}.glb`);
      const [top, bottom] = [
        garment(doc, 'Top', invertAffine),
        garment(doc, 'Bottom', invertAffine),
      ];
      const hem = lowest(top);
      const shirt = sliceAt(top, hem + 0.02);
      const waist = sliceAt(bottom, hem + 0.01);
      expect(Math.max(...bottom.points.map((p) => p[1]))).toBeGreaterThan(hem + 0.015);
      for (let a = 0; a < 360; a += 10) {
        const [x, z] = [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)];
        const inner = radiusAt(waist, shape.depthAxis, x, z);
        const outer = radiusAt(shirt, shape.depthAxis, x, z);
        expect(outer - inner, `${a} degrees`).toBeGreaterThan(0.004);
      }
    });

    it(`${name}.glb: no stray triangle on the trousers is shaded facing the sky (#260)`, async () => {
      const doc = await (await createIO()).read(`${models}${name}.glb`);
      const g = garment(doc, 'Bottom', invertAffine);
      const crown = Math.max(...g.points.map((p) => p[1]));
      const ledges = g.points.filter((p, i) => p[1] < crown * 0.7 && g.up[i]! > 0.8);
      expect(ledges).toEqual([]);
    });

    it(`${name}.glb: the boots have a sole, a toe, laces and no bare ankle (#262)`, async () => {
      const doc = await (await createIO()).read(`${models}${name}.glb`);
      const last = SHOE_SHAPES[name as keyof typeof SHOE_SHAPES];
      const feet = doc
        .getRoot()
        .listNodes()
        .find((n) => n.getSkin() && n.getName().endsWith('_Feet'))!;
      const materials = feet
        .getMesh()!
        .listPrimitives()
        .map((p) => p.getMaterial()!.getName());
      expect(materials.sort()).toEqual(['ShoeLaces', 'ShoeTrim', 'Shoes']);

      const [upper, trim, laces, legs] = ['Shoes', 'ShoeTrim', 'ShoeLaces', 'Bottom'].map((m) =>
        garment(doc, m, invertAffine),
      ) as [Garment, Garment, Garment, Garment];
      const span = (ps: readonly Vec3[], a: 0 | 1 | 2) =>
        Math.max(...ps.map((p) => p[a])) - Math.min(...ps.map((p) => p[a]));
      const left = trim.points.filter((p) => p[0] > 0);
      const above = (p: Vec3) => p[1] - last.ground;
      const along = (p: Vec3) => (p[2] - last.heel) / (last.toe - last.heel);
      // A flat sole under the whole foot, on the ground, standing out past the upper.
      const sole = left.filter((p) => above(p) < SHOE.heelSole + 0.005);
      expect(span(sole, 2)).toBeCloseTo(last.toe - last.heel, 2);
      expect(lowest(trim)).toBeCloseTo(last.ground, 2);
      expect(span(sole, 0)).toBeGreaterThan(
        span(
          upper.points.filter((p) => p[0] > 0),
          0,
        ),
      );
      // Narrower at the heel than at the ball: a foot, not a slab.
      const width = (from: number, to: number) =>
        span(
          sole.filter((p) => along(p) > from && along(p) < to),
          0,
        );
      expect(width(0.05, 0.35) / width(0.6, 0.9)).toBeLessThan(0.8);
      // Rounded at the toes, not a box: the last 5% is under two thirds of the ball's width.
      expect(width(0.95, 1.01) / width(0.6, 0.9)).toBeLessThan(0.67);
      // Cut away under the arch, in front of a heel block that stands on the ground.
      const under = (from: number, to: number) =>
        Math.min(...left.filter((p) => along(p) > from && along(p) < to).map(above));
      expect(under(0, 0.2)).toBeLessThan(0.002);
      expect(under(0.22, 0.3)).toBeGreaterThan(0.012);
      expect(under(0.5, 0.75)).toBeLessThan(0.003);
      // The toes lift a little.
      expect(under(0.99, 1.01)).toBeGreaterThan(0.008);
      // A cap over the toes, and laces on top of the foot.
      expect(left.some((p) => along(p) > 0.85 && above(p) > 0.05)).toBe(true);
      expect(laces.points.length).toBeGreaterThan(20);
      expect(laces.points.every((p) => above(p) > 0.06 && along(p) < 0.7)).toBe(true);
      // They lie flat: none stands more than 4 mm clear of the boot under it.
      const leftLaces = laces.points.filter((p) => p[0] > 0);
      const leatherAt = (x: number, z: number): number => {
        let top = -Infinity;
        for (let t = 0; t < upper.indices.length; t += 3) {
          const [a, b, c] = [0, 1, 2].map((k) => upper.points[upper.indices[t + k]!]!) as Vec3[];
          const [bx, bz, cx, cz] = [b![0] - a![0], b![2] - a![2], c![0] - a![0], c![2] - a![2]];
          const d = bx * cz - cx * bz;
          const u = ((x - a![0]) * cz - cx * (z - a![2])) / d;
          const v = (bx * (z - a![2]) - (x - a![0]) * bz) / d;
          if (u < 0 || v < 0 || u + v > 1) continue;
          top = Math.max(top, a![1] + u * (b![1] - a![1]) + v * (c![1] - a![1]));
        }
        return top;
      };
      const proud = leftLaces.map((p) => p[1] - leatherAt(p[0], p[2]));
      expect(Math.max(...proud)).toBeLessThan(0.004);
      // A low, broad heel.
      const heelTop = Math.max(...sole.filter((p) => along(p) < 0.02).map(above));
      expect(width(0, 0.2) / heelTop).toBeGreaterThan(1.8);
      // Leather darker than denim (#4a5260), rubber darker than the leather.
      const [leather, rubber] = [upper, trim].map((g) => {
        const [r, green, b] = g.prim.getMaterial()!.getBaseColorFactor();
        return 0.2126 * r + 0.7152 * green + 0.0722 * b;
      }) as [number, number];
      expect(leather).toBeLessThan(0.084 / 2);
      expect(rubber).toBeLessThan(leather / 2);
      // The hem hangs below the collar.
      expect(lowest(legs) - last.ground).toBeLessThan(SHOE.collarSide - 0.02);
    });
  }
});
