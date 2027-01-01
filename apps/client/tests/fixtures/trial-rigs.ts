import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Texture } from 'three';
import type { LoadedPlayerRigs } from '../../src/characters/rig-loader';
import { type Body, readBody } from '../../src/scenes/look-trial/body';
import { coldLight, hollowedRig } from '../../src/scenes/look-trial/hollowed-rig';
import { paintedMaterial } from '../../src/scenes/look-trial/painted';
import { TrialPlayer } from '../../src/scenes/look-trial/player';

const sculpt = (name: string): Body =>
  readBody(
    new Uint8Array(readFileSync(resolve(__dirname, `../../src/scenes/look-trial/${name}.bin`)))
      .buffer,
  );
const paint = () => ({ color: new Texture(), relief: new Texture() });

/** The player and the Hollowed as the look trial draws them, without their pictures. */
export function trialRigs(bodies: LoadedPlayerRigs) {
  const Dressed = TrialPlayer as unknown as new (body: unknown, paint: unknown) => TrialPlayer;
  const hollowed = hollowedRig(
    bodies.FEMININE,
    sculpt('hollowed-standing'),
    paintedMaterial(paint()),
    coldLight(),
  );
  return {
    rigs: new Dressed(sculpt('body'), paint()).dress(bodies),
    theirs: { MASCULINE: hollowed, FEMININE: hollowed },
  };
}
