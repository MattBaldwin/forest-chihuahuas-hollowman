import { CanvasTexture, LinearSRGBColorSpace, RepeatWrapping, SRGBColorSpace } from 'three';

/*
 * Textures painted in code for procedural item models (#194): printed labels, end grain, woven
 * patterns. Drawn with seeded noise only, so they are the same every run.
 */

/** A square texture painted by `draw` on a 2D canvas. `color` maps are sRGB; data maps linear. */
export function paintedTexture(
  size: number,
  draw: (ctx: CanvasRenderingContext2D, size: number) => void,
  options: { color?: boolean; repeat?: readonly [number, number] } = {},
): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  draw(canvas.getContext('2d') as CanvasRenderingContext2D, size);
  const t = new CanvasTexture(canvas);
  t.colorSpace = options.color === false ? LinearSRGBColorSpace : SRGBColorSpace;
  t.wrapS = RepeatWrapping;
  t.wrapT = RepeatWrapping;
  t.anisotropy = 8;
  if (options.repeat) t.repeat.set(options.repeat[0], options.repeat[1]);
  return t;
}
