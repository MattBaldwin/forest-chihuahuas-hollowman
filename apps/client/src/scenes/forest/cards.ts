import { Color } from 'three';

/**
 * Cells of the baked foliage atlases (`scripts/forest-cards/`). Each atlas is 1024²; KTX2 images
 * keep their first row at v = 0, so a card's base (the bottom of its cell) is the larger v.
 */
export type ForestAtlas = 'canopy' | 'needles' | 'undergrowth';

export interface ForestCell {
  readonly atlas: ForestAtlas;
  /** Texels: left, top, width, height. */
  readonly rect: readonly [number, number, number, number];
}

const quad = (atlas: ForestAtlas, i: number): ForestCell => ({
  atlas,
  rect: [(i % 2) * 512, Math.floor(i / 2) * 512, 512, 512],
});
const tall = (i: number): ForestCell => ({
  atlas: 'undergrowth',
  rect: [(i % 4) * 256, Math.floor(i / 4) * 512, 256, 512],
});

export const CELL = {
  MAPLE: quad('canopy', 0),
  OAK: quad('canopy', 1),
  OVATE: quad('canopy', 2),
  /** Bare twigs, in both tree atlases so a tree model needs only one. */
  TWIGS: quad('canopy', 3),
  SPRUCE: quad('needles', 0),
  HEMLOCK: quad('needles', 1),
  PINE: quad('needles', 2),
  NEEDLE_TWIGS: quad('needles', 3),
  FERN: tall(0),
  FERN_B: tall(1),
  GRASS: tall(2),
  GRASS_DEAD: tall(3),
  SERRATED: tall(4),
  HEART: tall(5),
  FERN_DEAD: tall(6),
  SAPLING: tall(7),
} as const satisfies Record<string, ForestCell>;

/** Texels kept clear at a cell's edge, so mipmaps do not pull in its neighbour. */
const INSET = 3;

/** [u at the left, v at the base, u at the right, v at the tip]. */
export function cellUv(cell: ForestCell): [number, number, number, number] {
  const [x, y, w, h] = cell.rect;
  return [(x + INSET) / 1024, (y + h - INSET) / 1024, (x + w - INSET) / 1024, (y + INSET) / 1024];
}

/** Mean colour of the baked green art (linear), which a content colour is a tint against. */
const ART_MEAN = new Color('#46652a');

/** The vertex tint that makes the baked art average out at a content colour. */
export function foliageTint(hex: string): Color {
  const c = new Color(hex);
  return new Color(c.r / ART_MEAN.r, c.g / ART_MEAN.g, c.b / ART_MEAN.b);
}
