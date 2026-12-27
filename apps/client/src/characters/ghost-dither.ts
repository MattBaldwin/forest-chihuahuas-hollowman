/**
 * A look trial for a faded (downed) body (#339): `?ghost=dither`, honoured only where the other
 * test switches are (dev and end-to-end builds, and `VITE_TEST_KIT=on` review builds). Off by
 * default; without it the fade is unchanged.
 *
 * Today's fade draws the body see-through: every material switches to blending, which is a second
 * program per material, and parts sort and fade unevenly. The trial keeps the materials solid and
 * cuts the body away pixel by pixel instead: a fragment is drawn when its faded alpha is above a
 * fixed threshold for its pixel. The threshold pattern is interleaved gradient noise in screen
 * space: fine (one pixel), with no grid to read as pixels, and stable (no time term, so it never
 * crawls while the body holds still).
 */
export function ghostDither(
  search: string = globalThis.location?.search ?? '',
  // Read here rather than through `../debug`: the character view loads this, and the frame-heap
  // fixture runs it under plain Node, which has no `import.meta.env`.
  allowed: boolean = import.meta.env?.DEV === true ||
    import.meta.env?.VITE_DEBUG_HANDLES === 'true' ||
    import.meta.env?.VITE_TEST_KIT === 'on',
): boolean {
  return allowed && new URLSearchParams(search).get('ghost') === 'dither';
}

/** The threshold for a pixel, in [0, 1). */
export const DITHER_PARS = /* glsl */ `
float fchDither( vec2 p ) {
  return fract( 52.9829189 * fract( dot( p, vec2( 0.06711056, 0.00583715 ) ) ) );
}`;

/** Cut the fragment away when its faded alpha is under its pixel's threshold. */
export const DITHER_CUT = /* glsl */ `
if ( diffuseColor.a <= fchDither( gl_FragCoord.xy ) ) discard;
diffuseColor.a = 1.0;`;
