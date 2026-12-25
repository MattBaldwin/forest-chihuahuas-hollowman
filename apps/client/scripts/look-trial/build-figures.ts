/**
 * Packs the painted sculpts (#326) for the game: `npx tsx scripts/look-trial/build-figures.ts <folder> [name…]`,
 * where `<folder>` is where the scripts in `sculpt/` left their `<name>.json`. The textures they
 * baked are copied beside the packed models.
 */
import { copyFileSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Raw, writeBody } from './pack';

interface Baked {
  position: number[];
  normal: number[];
  uv: number[];
  index: number[];
  eye?: number[] | number[][];
  /** A figure with a skeleton: joint names, and four joints and weights per vertex. */
  joints?: string[];
  skin?: number[];
  weights?: number[];
  /** Name, vertices and triangles of each part, in the order of the vertices. */
  pieces: [string, number, number][];
}

const [folder, ...only] = process.argv.slice(2);
if (!folder) throw new Error('Which folder did the sculpts go to?');
const shadows = {
  'hollowed-standing': 1200,
  'hollowed-sitting': 1200,
  guardian: 700,
  player: 3500,
};
for (const [name, triangles] of Object.entries(shadows)) {
  const file = join(folder, `${name}.json`);
  if ((only.length && !only.includes(name)) || !existsSync(file)) continue;
  const baked = JSON.parse(readFileSync(file, 'utf8')) as Baked;
  const out = name === 'player' ? 'body' : name;
  const raw: Raw = {
    ...baked,
    joints: baked.skin ?? [],
    weights: baked.weights ?? [],
  };
  const thin: boolean[] = [];
  for (const [part, vertices] of baked.pieces)
    thin.push(...Array<boolean>(vertices).fill(/^(hair|roots|laces)/.test(part)));
  const eyes = (baked.eye ?? []) as number[] | number[][];
  writeBody(
    raw,
    baked.joints ?? [],
    out,
    triangles * 3,
    (i) => thin[i]!,
    typeof eyes[0] === 'number' ? [eyes as number[]] : (eyes as number[][]),
  );
  for (const kind of ['color', 'normal'])
    copyFileSync(
      join(folder, `${name}-${kind}.webp`),
      new URL(`../../src/scenes/look-trial/${out}-${kind}.webp`, import.meta.url),
    );
}
