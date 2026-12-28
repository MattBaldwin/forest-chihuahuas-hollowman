import { GroundCoverType, TreeSpeciesType } from '@fch/content';
import { createCarpet, TerrainQueries } from '@fch/worldgen';
import { type BufferGeometry, Color, type InstancedMesh, type Material } from 'three';
import { describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import { OccluderFade } from '../src/engine/look/occluder-fade';
import { createVegetationView, treeWithered } from '../src/scenes/flora/vegetation-view';
import { buildCanopyShade } from '../src/scenes/forest/canopy-shade';
import { buildForestTree } from '../src/scenes/forest/tree-models';
import { buildUndergrowth, isUndergrowth } from '../src/scenes/forest/undergrowth-models';
import { worldForSeed, zones } from '../src/world';

/** #259: the living forest's models, their culling and the shade under them. */
const species = gameContent().all(TreeSpeciesType);
const cover = gameContent().all(GroundCoverType);
const world = worldForSeed('test-scene');
const queries = new TerrainQueries(world);

function check(g: BufferGeometry, name: string) {
  const { position, normal } = g.attributes;
  for (const a of [position!, normal!])
    for (const v of a.array) if (!Number.isFinite(v)) throw new Error(`${name}: not finite`);
  expect(g.groups).toHaveLength(2);
}

describe('forest tree models', () => {
  it.each(species.map((s) => [String(s.id), s] as const))('%s fits its content', (id, s) => {
    for (const withered of [false, true]) {
      const near = buildForestTree(s, 0, withered);
      const mid = buildForestTree(s, 1, withered);
      check(near, id);
      check(mid, id);
      const [a, b] = [near.index!.count / 3, mid.index!.count / 3];
      expect(a, `${id} near`).toBeLessThan(6000);
      expect(b, `${id} mid`).toBeLessThan(900);
      expect(b).toBeLessThan(a);
      near.computeBoundingBox();
      expect(near.boundingBox!.min.y).toBeLessThanOrEqual(0);
      expect(near.boundingBox!.max.y).toBeGreaterThan(0.75);
      expect(near.boundingBox!.max.y).toBeLessThan(1.3);
      // A limb passes through every perch.
      const p = near.attributes.position!;
      for (const perch of s.perches) {
        let best = Infinity;
        for (let i = 0; i < p.count; i++)
          best = Math.min(
            best,
            Math.hypot(p.getX(i) - perch.at[0], p.getY(i) - perch.at[1], p.getZ(i) - perch.at[2]),
          );
        // Vertices are on the limb's surface, a trunk's radius from its middle at most.
        expect(best, `${id} perch`).toBeLessThan(0.1 + s.trunkRadius / s.height[0]);
      }
    }
  });

  it('builds every undergrowth plant', () => {
    const plants = cover.filter((c) => isUndergrowth(c.form));
    expect(plants.length).toBeGreaterThan(5);
    for (const c of plants) {
      const g = buildUndergrowth(c);
      check(g, String(c.id));
      expect(g.index!.count / 3, String(c.id)).toBeLessThan(600);
    }
  });

  it('withers no tree at the camp and every tree in the dead rings', () => {
    let some = 0;
    for (let i = 0; i < 200; i++) {
      expect(treeWithered(1, i * 7.3, i * -3.1)).toBe(false);
      expect(treeWithered(0, i * 7.3, i * -3.1)).toBe(true);
      if (treeWithered(0.4, i * 7.3, i * -3.1)) some++;
    }
    expect(some).toBeGreaterThan(40);
    expect(some).toBeLessThan(160);
  });
});

describe('vegetation view culling', () => {
  const view = createVegetationView({
    trees: world.trees,
    cover: world.cover,
    species,
    groundCover: cover,
    drawDistance: 180,
    carpet: createCarpet(queries, zones(), cover),
    carpetDistance: 24,
    heightAt: (x, z) => queries.heightAt(x, z),
  });
  const count = (name: string) =>
    view.root.children
      .filter((m) => m.name === name)
      .reduce((a, m) => a + (m as InstancedMesh).count, 0);

  it("keeps the shade under trees on the figures' contact-shadow program (Low allows 40)", () => {
    const feet = view.root.children.find((m) => m.name === 'tree-feet') as InstancedMesh;
    const shade = feet.material as Material;
    const key = shade.customProgramCacheKey();
    new OccluderFade().applyTo(view.root);
    expect(shade.customProgramCacheKey()).toBe(key);
  });

  it('draws only what the camera faces, and refills when it turns', () => {
    const at = { x: 60, z: 10 };
    view.update(at, true);
    const all = count('trees-near') + count('trees-mid') + count('trees-far');
    const carpetAll = count('carpet');
    view.update({ ...at, dirX: 1, dirZ: 0, half: 0.35 }, true);
    const seen = count('trees-near') + count('trees-mid') + count('trees-far');
    expect(seen).toBeGreaterThan(all * 0.1);
    expect(seen).toBeLessThan(all * 0.4);
    expect(count('carpet')).toBeLessThan(carpetAll * 0.8);
    // Every visible tree ahead is kept: nothing inside the field of view is culled.
    let ahead = 0;
    for (let i = 0; i < world.trees.x.length; i++) {
      const dx = world.trees.x[i]! - at.x;
      const dz = world.trees.z[i]! - at.z;
      if (dx * dx + dz * dz < 180 * 180 && Math.abs(Math.atan2(dz, dx)) < 0.35) ahead++;
    }
    expect(seen).toBeGreaterThanOrEqual(ahead);
    // Turning without moving refills the lists.
    view.update({ ...at, dirX: -1, dirZ: 0, half: 0.35 });
    const matrix = view.root.children.find(
      (m) => m.name === 'trees-far' && (m as InstancedMesh).count > 0,
    ) as InstancedMesh;
    expect(matrix.instanceMatrix.array[12]).toBeLessThan(at.x + 7);
  });

  it('casts shadows from trees all round, whichever way the camera looks', () => {
    const at = { x: 60, z: 10 };
    view.update({ ...at, dirX: 1, dirZ: 0, half: 0.35 }, true);
    const a = count('trees-shadow');
    view.update({ ...at, dirX: -1, dirZ: 0, half: 0.35 }, true);
    expect(a).toBeGreaterThan(5);
    expect(count('trees-shadow')).toBe(a);
  });
});

describe('canopy shade', () => {
  it('is dark in every thicket, open at the camp, and light under withered trees', () => {
    const lush = buildCanopyShade(world, queries, species, () => false);
    const dead = buildCanopyShade(world, queries, species, () => true);
    expect(lush.at(0, 0)).toBeLessThan(0.1);
    for (const t of world.thickets) expect(lush.at(t.x, t.z)).toBeGreaterThan(0.9);
    let a = 0;
    let b = 0;
    for (let i = 0; i < 400; i++) {
      const x = 60 + (i % 20) * 4;
      const z = -40 + Math.floor(i / 20) * 4;
      a += lush.at(x, z);
      b += dead.at(x, z);
    }
    expect(b).toBeLessThan(a * 0.6);
    lush.texture.dispose();
    dead.texture.dispose();
  });
});

describe('the heart of a leafy crown (#259)', () => {
  const hardwoods = species.filter((t) => t.leafShape);
  it.each(hardwoods.map((t) => [t.id, t] as const))('%s shows no wood grain', (_, t) => {
    const g = buildForestTree(t, 0);
    const [uv, color, index] = [g.attributes.uv!, g.attributes.color!, g.index!];
    let green = 0;
    const solid = g.groups[0]!;
    for (let i = solid.start; i < solid.start + solid.count; i += 3) {
      const [a, b, c] = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      // Up in the crown, only the heart is a green solid; wood is brown and moss is at the foot.
      if (g.attributes.position!.getY(a) < t.crown.base) continue;
      if (![a, b, c].every((v) => color.getY(v) > color.getX(v) * 1.5)) continue;
      green++;
      // The bark scan stretched over it looked like a fan of green streaks.
      expect([uv.getX(b) - uv.getX(a), uv.getY(c) - uv.getY(a)]).toEqual([0, 0]);
    }
    expect(green).toBeGreaterThan(20);
  });
});

it('mushrooms are never paler than their own colours, which burnt out in the beam (#259)', () => {
  const def = cover.find((c) => c.form === 'MUSHROOM')!;
  const color = buildUndergrowth(def).attributes.color!;
  const palest = new Color(def.colorAlt);
  for (let i = 0; i < color.count; i++) expect(color.getX(i)).toBeLessThanOrEqual(palest.r);
});
