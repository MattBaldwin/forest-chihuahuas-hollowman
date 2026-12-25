import type { Page } from '@playwright/test';

/** A picture's brightness, row by row. */
export interface Luma {
  width: number;
  height: number;
  at: Uint8Array;
}

/** What the page shows now. */
export async function lumaOf(page: Page): Promise<Luma> {
  const png = (await page.screenshot()).toString('base64');
  const { width, height, text } = await page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const g = canvas.getContext('2d')!;
    g.drawImage(image, 0, 0);
    const px = g.getImageData(0, 0, image.width, image.height).data;
    let text = '';
    for (let i = 0; i < px.length; i += 4)
      text += String.fromCharCode(
        Math.round(px[i]! * 0.299 + px[i + 1]! * 0.587 + px[i + 2]! * 0.114),
      );
    return { width: image.width, height: image.height, text: btoa(text) };
  }, png);
  return { width, height, at: new Uint8Array(Buffer.from(text, 'base64')) };
}

const TILE = 48;
const REACH = 10;

/**
 * How strongly the finest detail repeats on a grid of 3 to 9 pixels, per tile that has detail
 * (#293): 1 is a perfect grid. A screen-door dither repeats in two directions at once; leaves,
 * bark and litter do not. It is the second-highest peak of the tile's autocorrelation that lies
 * across the highest, after everything but the finest detail is taken out.
 */
export function dotGrids({ width, height, at }: Luma): { x: number; y: number; grid: number }[] {
  const fine = new Float32Array(width * height);
  for (let y = 1; y < height - 1; y++)
    for (let x = 1; x < width - 1; x++) {
      const i = y * width + x;
      fine[i] = at[i]! - (at[i - 1]! + at[i + 1]! + at[i - width]! + at[i + width]!) / 4;
    }
  const out: { x: number; y: number; grid: number }[] = [];
  const t = new Float32Array(TILE * TILE);
  const span = 2 * REACH + 1;
  const c = new Float32Array((REACH + 1) * span);
  const corr = (dy: number, dx: number) =>
    dy < 0 ? c[-dy * span - dx + REACH]! : c[dy * span + dx + REACH]!;
  for (let y0 = 2; y0 + TILE < height - 2; y0 += TILE / 2)
    for (let x0 = 2; x0 + TILE < width - 2; x0 += TILE / 2) {
      let mean = 0;
      for (let i = 0; i < t.length; i++) {
        t[i] = fine[(y0 + Math.floor(i / TILE)) * width + x0 + (i % TILE)]!;
        mean += t[i]! / t.length;
      }
      let power = 0;
      for (let i = 0; i < t.length; i++) {
        t[i]! -= mean;
        power += t[i]! ** 2 / t.length;
      }
      // Flat, dark or out of focus: nothing to see.
      if (power < 16) continue;
      for (let dy = 0; dy <= REACH; dy++)
        for (let dx = -REACH; dx <= REACH; dx++) {
          let sum = 0;
          const [from, to] = [Math.max(0, -dx), Math.min(TILE, TILE - dx)];
          for (let y = 0; y < TILE - dy; y++)
            for (let x = from; x < to; x++) sum += t[y * TILE + x]! * t[(y + dy) * TILE + x + dx]!;
          c[dy * span + dx + REACH] = sum / ((TILE - dy) * (to - from) * power);
        }
      const peaks: { v: number; dy: number; dx: number }[] = [];
      for (let dy = 0; dy < REACH; dy++)
        for (let dx = 1 - REACH; dx < REACH; dx++) {
          if (dx * dx + dy * dy < 6 || (dy === 0 && dx < 0)) continue;
          const v = corr(dy, dx);
          let top = true;
          for (let j = -1; j <= 1 && top; j++)
            for (let i = -1; i <= 1; i++) if ((i || j) && corr(dy + j, dx + i) > v) top = false;
          if (top) peaks.push({ v, dy, dx });
        }
      peaks.sort((a, b) => b.v - a.v);
      let grid = 0;
      for (const [i, a] of peaks.slice(0, 8).entries())
        for (const b of peaks.slice(i + 1, 8)) {
          const across =
            Math.abs(a.dy * b.dx - a.dx * b.dy) / Math.hypot(a.dy, a.dx) / Math.hypot(b.dy, b.dx);
          if (across > 0.5) grid = Math.max(grid, b.v);
        }
      out.push({ x: x0, y: y0, grid });
    }
  return out.sort((a, b) => b.grid - a.grid);
}
