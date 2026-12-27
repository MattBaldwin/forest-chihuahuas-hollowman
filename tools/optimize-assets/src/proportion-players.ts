/**
 * pnpm assets:proportion-players: give the composed bodies adult proportions (issue #257) and
 * fit their garments (`garment-fit.ts`, issue #260) and shoes (`shoes.ts`, issue #262).
 *
 *   assets-src/.sources/composed/player-{male,female}.glb  →  assets-src/core/models/
 *
 * `assets:compose-players` runs this at its end. It is also a step of its own because composing
 * takes minutes (heads and hair) and this takes a second: change `body-shapes.ts`, run this, then
 * `pnpm assets:optimize --only core/models/player-`.
 */
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BODY_SHAPES } from './body-shapes';
import { followShirt, garment, type Garment, settleLedges, tuckWaist } from './garment-fit';
import { createIO } from './optimize';
import { invertAffine } from './player-bodies';
import { proportionBody } from './proportion-bodies';
import { fitShoes, lengthenTrousers, SHOE_SHAPES } from './shoes';

const root = fileURLToPath(new URL('../../../assets-src/', import.meta.url));
/** Where `compose-players.ts` leaves the bodies before they are proportioned. */
export const COMPOSED = join(root, '.sources/composed');

export async function proportionPlayers(log = console.log): Promise<void> {
  const io = await createIO();
  for (const [name, shape] of Object.entries(BODY_SHAPES)) {
    const doc = await io.read(join(COMPOSED, `${name}.glb`));
    proportionBody(doc, shape);
    const [top, bottom] = ['Top', 'Bottom'].map((m) => garment(doc, m, invertAffine)) as [
      Garment,
      Garment,
    ];
    const tucked = tuckWaist(bottom, top, shape.depthAxis);
    followShirt(bottom, top);
    const ledges = settleLedges(bottom) + settleLedges(top);
    const shoe = SHOE_SHAPES[name as keyof typeof SHOE_SHAPES];
    const cuffs = lengthenTrousers(doc, shoe, invertAffine);
    const shoes = fitShoes(doc, shoe, invertAffine);
    const out = join(root, `core/models/${name}.glb`);
    await mkdir(dirname(out), { recursive: true });
    await io.write(out, doc);
    log(
      `core/models/${name}.glb proportioned (${tucked} waist vertices tucked, ${ledges} ledges, ` +
        `shoes ${shoes} triangles, cuffs ${cuffs})`,
    );
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  await proportionPlayers();
}
