import { setScript, T } from './uniforms';

/**
 * The trial's light and air for a body outside it: day or night as there, but no haze, mist or dark
 * places of its own. The game's own fog lies over it instead.
 */
export function openAir(daylight: number): void {
  setScript(daylight);
  T.ltAir.value.set(1e6, 0, 0, 0);
  for (const place of T.ltPlaces.value) place.w = 0;
}
