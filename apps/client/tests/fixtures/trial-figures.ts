import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Texture } from 'three';
import { readBody } from '../../src/scenes/look-trial/body';

const figure = (name: string) => ({
  shape: readBody(
    new Uint8Array(readFileSync(resolve(__dirname, `../../src/scenes/look-trial/${name}.bin`)))
      .buffer,
  ).geometry,
  paint: { color: new Texture(), relief: new Texture() },
});

/** Everyone who stands about in the look trial, as shipped, without their pictures. */
export const trialFigures = () => ({
  standing: figure('hollowed-standing'),
  sitting: figure('hollowed-sitting'),
  guardian: figure('guardian'),
});
