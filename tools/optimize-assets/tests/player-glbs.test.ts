import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { Document } from '@gltf-transform/core';
import { PIECES } from '../src/compose-players';
import { BODY_SHAPES } from '../src/body-shapes';
import { garment, lowest, radiusAt, sliceAt } from '../src/garment-fit';
import { createIO } from '../src/optimize';
import { HEAD_MOUNT, invertAffine } from '../src/player-bodies';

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
  }
});
