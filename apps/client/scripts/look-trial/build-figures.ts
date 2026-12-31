/**
 * Packs the painted sculpts (#326) for the game: `npx tsx scripts/look-trial/build-figures.ts <folder> [name…]`,
 * where `<folder>` is where the scripts in `sculpt/` left their `<name>.json`. The textures they
 * baked go beside the packed models as KTX2, which stays compressed on the graphics card.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { encodePng } from '../../../../tools/optimize-assets/src/item-sources';
import {
  decodeRaw,
  optimizeTexture,
  setMaxTextureSize,
} from '../../../../tools/optimize-assets/src/optimize';
import { withoutCovered } from './covered';
import { withPlainGaps } from './gaps';
import { type Raw, writeBody } from './pack';
import { onTheHips } from './waist';

export interface Baked {
  position: number[];
  normal: number[];
  uv: number[];
  index: number[];
  eye?: number[] | number[][];
  /** A figure with a skeleton: joint names, and four joints and weights per vertex. */
  joints?: string[];
  skin?: number[];
  weights?: number[];
  /** From `rig.py`: the parent of each joint and where it sits. */
  rest?: number[][];
  /** Name, vertices and triangles of each part, in the order of the vertices. */
  pieces: [string, number, number][];
}

const [folder, ...only] = process.argv.slice(2);
if (!folder) throw new Error('Which folder did the sculpts go to?');
/**
 * Triangles in the copies for a distance and for shadows, and the parts a distance leaves out:
 * thinner than a pixel there, they only glitter. The paint under them already says hair.
 */
const COPIES: Record<string, { far: number; shadow: number; least?: number; drop: RegExp }> = {
  'hollowed-standing': { far: 2900, shadow: 1200, drop: /^(hair|laces|sinew)/ },
  'hollowed-sitting': { far: 2900, shadow: 1200, drop: /^(hair|laces|sinew)/ },
  gloves: { far: 1700, least: 700, shadow: 300, drop: /^laces/ },
  guardian: { far: 3800, shadow: 700, drop: /^laces/ },
  // (Ten of them stand round a fire, and Low has 300,000 triangles for all there is.)
  player: { far: 11500, least: 5000, shadow: 3500, drop: /^laces/ },
};
for (const [name, triangles] of Object.entries(COPIES)) {
  const file = join(folder, `${name}.json`);
  if ((only.length && !only.includes(name)) || !existsSync(file)) continue;
  const sculpt = withoutCovered(JSON.parse(readFileSync(file, 'utf8')) as Baked);
  const baked = name === 'player' ? onTheHips(sculpt) : sculpt;
  const out = name === 'player' ? 'body' : name;
  const raw: Raw = {
    ...baked,
    joints: baked.skin ?? [],
    weights: baked.weights ?? [],
  };
  const parts = baked.pieces.flatMap(([part, vertices]) => Array<string>(vertices).fill(part));
  const eyes = (baked.eye ?? []) as number[] | number[][];
  const drawn = writeBody(
    raw,
    baked.joints ?? [],
    out,
    triangles,
    (i) => (name === 'player' ? /^laces/ : /^(hair|roots|laces)/).test(parts[i]!),
    (i) => triangles.drop.test(parts[i]!),
    typeof eyes[0] === 'number' ? [eyes as number[]] : (eyes as number[][]),
    baked.rest,
    baked.pieces.map(([part, vertices]) => [part.replace(/-low$/, ''), vertices] as const),
  );
  for (const kind of ['color', 'normal']) {
    // The Hollowed's relief is wrinkles, and the guardian is 32 cm tall: half the size draws the same.
    // The gloves get as many texels to the centimetre as the hands they cover.
    const half = kind === 'normal' ? /^hollowed/ : /^(guardian|gloves)/;
    const size = half.test(name) ? 512 : name === 'gloves' ? 256 : 2048;
    const picture = await decodeRaw(readFileSync(join(folder, `${name}-${kind}.png`)));
    setMaxTextureSize(size);
    writeFileSync(
      new URL(`../../src/scenes/look-trial/${out}-${kind}.ktx2`, import.meta.url),
      // Both as the fine kind of block (the name says so): the coarse kind smears painted edges.
      await optimizeTexture(encodePng(withPlainGaps(picture, baked.uv, drawn)), 'paint-normal.png'),
    );
  }
}
