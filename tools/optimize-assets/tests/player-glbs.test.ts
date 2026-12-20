import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PIECES } from '../src/compose-players';
import { createIO } from '../src/optimize';
import { HEAD_MOUNT } from '../src/player-bodies';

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
        expect(materials, name).toEqual([slot]);
      }
      const stubble = doc
        .getRoot()
        .listMaterials()
        .find((m) => m.getName() === 'Stubble')!;
      expect(stubble.getAlphaMode()).toBe('BLEND');
      expect(stubble.getAlpha()).toBeLessThan(1);
    });
  }
});
