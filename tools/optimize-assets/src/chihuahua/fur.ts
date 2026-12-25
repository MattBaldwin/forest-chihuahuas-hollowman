/**
 * A short, dense coat as a tileable detail map (the packing in `character-textures.ts`): a few
 * thousand overlapping hairs, each a lit ridge that tapers to its tip. They lie on the diagonal,
 * so the triplanar projection runs them back and down on every side of the body.
 */
import { rng } from '../character-textures';
import type { DecodedImage } from '../optimize';

export function furDetail(size = 256): DecodedImage {
  const random = rng(6301);
  const height = new Float32Array(size * size);
  const shade = new Float32Array(size * size).fill(0.5);
  const hairs = Math.round((size * size) / 30);
  for (let h = 0; h < hairs; h++) {
    const [x0, y0] = [random() * size, random() * size];
    // Locks lean together: the angle drifts slowly over the tile.
    const drift =
      Math.sin((x0 / size) * Math.PI * 4) * 0.22 + Math.cos((y0 / size) * Math.PI * 6) * 0.18;
    const angle = Math.PI / 4 + drift + (random() - 0.5) * 0.35;
    const length = size * (0.09 + random() * 0.07);
    const width = size * (0.0036 + random() * 0.0024);
    const top = h / hairs;
    const tone = 0.5 + (random() - 0.5) * 0.26;
    const [c, s] = [Math.cos(angle), Math.sin(angle)];
    for (let t = 0; t < length; t++) {
      const w = width * (1 - (t / length) ** 2) + 0.4;
      for (let o = -Math.ceil(w); o <= Math.ceil(w); o++) {
        const e = 1 - (o / (w + 0.5)) ** 2;
        if (e <= 0) continue;
        const px = ((Math.round(x0 + c * t - s * o) % size) + size) % size;
        const py = ((Math.round(y0 + s * t + c * o) % size) + size) % size;
        const i = py * size + px;
        const v = top * 0.6 + e * 0.4;
        if (v <= height[i]!) continue;
        height[i] = v;
        shade[i] = tone * (0.72 + 0.34 * e) + 0.06 * (t / length);
      }
    }
  }
  const data = new Uint8Array(size * size * 4);
  const at = (x: number, y: number) => height[((y + size) % size) * size + ((x + size) % size)]!;
  let mean = 0;
  for (const v of shade) mean += v / shade.length;
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 1.6;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 1.6;
      const l = Math.hypot(dx, dy, 1);
      const i = y * size + x;
      data[i * 4] = Math.round((0.5 - (0.5 * dx) / l) * 255);
      data[i * 4 + 1] = Math.round((0.5 + (0.5 * dy) / l) * 255);
      data[i * 4 + 2] = Math.round((0.62 + (0.5 - shade[i]!) * 0.5) * 255);
      data[i * 4 + 3] = Math.round(Math.min(1, Math.max(0, (shade[i]! / mean) * 0.5)) * 255);
    }
  return { data, width: size, height: size };
}
