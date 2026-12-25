import type { GroundCoverDef } from '@fch/content';
import { createRng } from '@fch/shared';
import { type BufferGeometry, Color, Vector3 } from 'three';
import { CELL, type ForestCell, foliageTint } from './cards';
import { FoliageBuilder } from './foliage-builder';

export type UndergrowthSpec = Pick<
  GroundCoverDef,
  'id' | 'form' | 'color' | 'colorAlt' | 'alive' | 'leaf'
>;

const TAU = Math.PI * 2;
const FORMS: ReadonlySet<GroundCoverDef['form']> = new Set([
  'FERN',
  'GRASS',
  'HERB',
  'SAPLING',
  'MUSHROOM',
]);

/** Whether a form is drawn with the forest's baked cards (the rest are `prop-geometry.ts`). */
export function isUndergrowth(form: GroundCoverDef['form']): boolean {
  return FORMS.has(form);
}

/** Ground cover made of cards, one unit across (or tall, for upright plants). */
export function buildUndergrowth(c: UndergrowthSpec): BufferGeometry {
  const b = new FoliageBuilder();
  const rng = createRng(`undergrowth-model/${c.id}`);
  // Living art is green and takes a tint; dead art keeps its own bleached colours.
  const main = c.alive ? foliageTint(c.color) : new Color(1, 0.96, 0.9);
  const alt = c.alive ? foliageTint(c.colorAlt ?? c.color) : new Color(0.8, 0.77, 0.72);
  const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
  // Light plants as part of the ground they grow from, darkest at the root.
  const normal = (p: Vector3) => v(p.x * 0.9, 0.75, p.z * 0.9);
  const color = (height: number) => {
    const base = main.clone().lerp(alt, rng.next()).multiplyScalar(rng.float(0.85, 1.15));
    return (p: Vector3) =>
      base.clone().multiplyScalar(0.34 + 0.66 * Math.min(1, Math.max(0, p.y) / height));
  };

  switch (c.form) {
    case 'FERN': {
      // A shuttlecock: fronds rise from one crown, arch over and hang.
      const fronds = 13;
      for (let i = 0; i < fronds; i++) {
        const th = (i / fronds) * TAU + rng.float(-0.25, 0.25);
        const len = rng.float(0.4, 0.56) * (i % 2 ? 0.86 : 1);
        const lift = (i % 2 ? 0.5 : 0.34) * (c.alive ? 1 : 0.45);
        const dir = v(Math.cos(th), 0, Math.sin(th));
        b.leafCard({
          cell: c.alive ? (i % 3 ? CELL.FERN : CELL.FERN_B) : CELL.FERN_DEAD,
          base: v(0, -0.01, 0),
          tip: dir.clone().multiplyScalar(len),
          across: v(-dir.z, rng.float(-0.18, 0.18), dir.x).normalize(),
          width: len * 0.36,
          rows: 5,
          bend: (t) => v(0, Math.sin(Math.pow(t, 0.72) * Math.PI) * lift * 0.82, 0),
          color: color(0.3),
          normal,
        });
      }
      break;
    }
    case 'GRASS': {
      // Blades splay out from the root, so a tussock opens like a fan instead of a cone.
      for (let i = 0; i < 9; i++) {
        const th = (i / 9) * TAU + rng.float(-0.3, 0.3);
        const out = v(Math.cos(th), 0, Math.sin(th));
        const off = out
          .clone()
          .multiplyScalar(rng.float(0, 0.16))
          .add(v(0, -0.04, 0));
        const lean = out
          .clone()
          .multiplyScalar(i % 2 ? rng.float(0.3, 0.6) : rng.float(0, 0.15))
          .add(v(0, rng.float(0.6, 1.45), 0));
        const a = th + Math.PI / 2 + rng.float(-0.6, 0.6);
        b.leafCard({
          cell: c.alive ? CELL.GRASS : CELL.GRASS_DEAD,
          base: off,
          tip: off.clone().add(lean),
          across: v(Math.cos(a), 0, Math.sin(a)),
          width: rng.float(0.26, 0.42),
          color: color(0.45),
          normal,
        });
      }
      break;
    }
    case 'HERB': {
      const tall = c.leaf === 'SERRATED';
      const cell: ForestCell = tall ? CELL.SERRATED : CELL.HEART;
      const stems = tall ? 7 : 6;
      for (let i = 0; i < stems; i++) {
        const th = (i / stems) * TAU + rng.float(-0.4, 0.4);
        const root = v(Math.cos(th) * 0.12, -0.02, Math.sin(th) * 0.12);
        const top = tall
          ? v(
              Math.cos(th) * 0.42 * (i % 3),
              rng.float(0.5, 1),
              Math.sin(th) * 0.42 * (i % 3),
            ).multiply(v(0.55, 1, 0.55))
          : v(Math.cos(th) * 0.55, rng.float(0.22, 0.42), Math.sin(th) * 0.55);
        {
          const a = th + Math.PI / 2 + (tall ? rng.float(-0.9, 0.9) : 0);
          b.leafCard({
            cell,
            base: root,
            tip: top,
            across: v(Math.cos(a), 0, Math.sin(a)),
            width: tall ? rng.float(0.24, 0.36) : 0.5,
            rows: tall ? 2 : 3,
            ...(tall ? {} : { bend: (t: number) => v(0, Math.sin(t * Math.PI) * 0.12, 0) }),
            color: color(tall ? 0.8 : 0.3),
            normal,
          });
        }
      }
      break;
    }
    case 'SAPLING': {
      // A tint on the bark scan, as on the grown trees.
      const bark = new Color(0.6, 0.56, 0.48);
      b.tube(
        [v(0, -0.02, 0), v(0.02, 0.45, 0.01), v(-0.01, 0.92, 0.02)],
        [0.012, 0.009, 0.003],
        4,
        bark,
      );
      for (let i = 0; i < 11; i++) {
        const t = 0.3 + (0.66 * i) / 10;
        const th = i * 2.4 + rng.float(-0.3, 0.3);
        const len = 0.36 * (1.15 - t * 0.6);
        const from = v(0, t * 0.92, 0);
        const dir = v(Math.cos(th), rng.float(0.1, 0.7), Math.sin(th)).normalize();
        b.leafCard({
          cell: CELL.SAPLING,
          base: from,
          tip: from.clone().addScaledVector(dir, len),
          // Leaves hang at all angles; laid level they read as stacked plates.
          across: v(-Math.sin(th), rng.float(-1.3, 1.3), Math.cos(th)).normalize(),
          width: len * 0.8,
          rows: 3,
          bend: (k) => v(0, -k * k * len * 0.25, 0),
          color: color(0.55),
          normal: (p) => v(p.x, 0.25, p.z),
        });
      }
      break;
    }
    case 'MUSHROOM': {
      // Never paler than the content's own colours: brighter stems burnt out in the flashlight.
      const cap = new Color(c.color).multiplyScalar(1.25);
      const pale = new Color(c.colorAlt ?? c.color);
      const stem = (t: number) => pale.clone().multiplyScalar(0.3 + 0.35 * t);
      for (let i = 0; i < 6; i++) {
        const th = rng.float(0, TAU);
        const d = i === 0 ? 0 : rng.float(0.16, 0.4);
        const h = rng.float(0.35, 0.8) * (1 - d * 0.8);
        const r = rng.float(0.13, 0.22);
        const foot = v(Math.cos(th) * d, -0.05, Math.sin(th) * d);
        const top = v(Math.cos(th) * d * 1.25, h, Math.sin(th) * d * 1.25);
        b.tube([foot, top], [0.045, 0.035], 5, stem);
        // The cap: a dome whose underside turns back in to the stem.
        b.tube(
          [
            top.clone().add(v(0, -r * 0.3, 0)),
            top.clone().add(v(0, -r * 0.22, 0)),
            top.clone().add(v(0, r * 0.14, 0)),
            top.clone().add(v(0, r * 0.36, 0)),
          ],
          [r * 0.3, r, r * 0.78, r * 0.24],
          8,
          (t) => cap.clone().multiplyScalar(0.6 + 0.5 * t),
        );
      }
      break;
    }
    default:
      throw new Error(`${c.id}: ${c.form} is not an undergrowth form`);
  }
  return b.build();
}

/** Whether a plant is tall or broad enough to be worth drawing past the full carpet's reach. */
export function showsFar(form: GroundCoverDef['form']): boolean {
  return form !== 'MUSHROOM' && FORMS.has(form);
}

/**
 * The same plants for the middle distance: a few crossed cards each, standing for a small patch.
 * They carry the undergrowth on past the full carpet, which would cost far too much out there.
 */
export function buildFarUndergrowth(c: UndergrowthSpec): BufferGeometry {
  const b = new FoliageBuilder();
  const tint = c.alive ? foliageTint(c.color) : new Color(1, 0.96, 0.9);
  const v = (x: number, y: number, z: number) => new Vector3(x, y, z);
  const cell: ForestCell = {
    FERN: c.alive ? CELL.FERN : CELL.FERN_DEAD,
    GRASS: c.alive ? CELL.GRASS : CELL.GRASS_DEAD,
    HERB: c.leaf === 'SERRATED' ? CELL.SERRATED : CELL.HEART,
    SAPLING: CELL.SAPLING,
  }[c.form as 'FERN'];
  const tall = c.form === 'SAPLING' ? 0.95 : c.form === 'FERN' ? 0.5 : 0.75;
  // Sprays of different heights fanning out from one root: upright crossed cards of one height
  // read as little green boxes.
  const spread = c.form === 'SAPLING' ? 0.12 : 0.42;
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + 0.3;
    const high = tall * [1, 0.62, 0.84, 0.5][i]!;
    const lean = v(Math.cos(a + 1.5) * spread, high, Math.sin(a + 1.5) * spread);
    b.leafCard({
      cell,
      base: v(0, -0.03, 0),
      tip: lean,
      across: v(Math.cos(a), 0, Math.sin(a)),
      width: c.form === 'SAPLING' ? 0.6 : 0.62,
      color: (p) => tint.clone().multiplyScalar(0.45 + 0.55 * Math.min(1, Math.max(0, p.y) / tall)),
      normal: (p) => v(p.x * 0.5, 0.85, p.z * 0.5),
    });
  }
  return b.build();
}
