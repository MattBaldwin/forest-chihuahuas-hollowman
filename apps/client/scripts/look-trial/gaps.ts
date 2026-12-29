/** How far round each part its texture goes on, in texels: enough for the first three smaller copies. */
const MARGIN = 8;
/** Side of the plain cells that fill the rest, in texels: eight blocks of the compressed kind. */
const CELL = 32;

export interface Picture {
  data: Uint8Array;
  width: number;
  height: number;
}

/** Which texels the triangles use: every one they touch, and `MARGIN` round it. */
export function used(uv: readonly number[], index: readonly number[], size: number): Uint8Array {
  const on = new Uint8Array(size * size);
  const texel = (v: number) => Math.min(size - 1, Math.max(0, Math.floor(v)));
  for (let t = 0; t < index.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => index[t + k]! * 2) as [number, number, number];
    // Held to the picture, as `writeBody` packs them.
    const x = [a, b, c].map((i) => Math.min(1, Math.max(0, uv[i]!)) * size);
    const y = [a, b, c].map((i) => Math.min(1, Math.max(0, uv[i + 1]!)) * size);
    // Row by row: from the leftmost to the rightmost point of the triangle inside that row.
    for (let row = Math.floor(Math.min(...y)); row <= Math.floor(Math.max(...y)); row++) {
      let [from, to] = [Infinity, -Infinity];
      for (let k = 0; k < 3; k++) {
        const n = (k + 1) % 3;
        const [x0, y0, x1, y1] = [x[k]!, y[k]!, x[n]!, y[n]!];
        if (Math.max(y0, y1) < row || Math.min(y0, y1) > row + 1) continue;
        for (const line of [row, row + 1]) {
          const at = y1 === y0 ? 0 : Math.min(1, Math.max(0, (line - y0) / (y1 - y0)));
          for (const p of y1 === y0 ? [x0, x1] : [x0 + (x1 - x0) * at]) {
            from = Math.min(from, p);
            to = Math.max(to, p);
          }
        }
      }
      if (from <= to)
        on.fill(1, texel(row) * size + texel(from), texel(row) * size + texel(to) + 1);
    }
  }
  return grown(grown(on, size, 1), size, size);
}

/** Set along one direction as far as `MARGIN` from what is on. */
function grown(on: Uint8Array, size: number, step: number): Uint8Array {
  const out = new Uint8Array(on);
  const across = step === 1 ? size : 1;
  for (let line = 0; line < size; line++) {
    for (const way of [1, -1]) {
      let left = 0;
      for (let k = 0; k < size; k++) {
        const i = line * across + (way > 0 ? k : size - 1 - k) * step;
        if (on[i]) left = MARGIN;
        else if (left-- > 0) out[i] = 1;
      }
    }
  }
  return out;
}

/**
 * About half of a figure's texture lies between its parts. Baked, those gaps are streaks of
 * whatever is nearest, which cost as much to download as what is seen. Here they become plain cells
 * in the mean colour of what is used in or near them, so the smallest copies keep their colours.
 */
export function withPlainGaps(from: Picture, uv: readonly number[], index: readonly number[]) {
  const { width: size, height } = from;
  if (size !== height || size % CELL)
    throw new Error(`${size} x ${height}: not a figure's texture`);
  const on = used(uv, index, size);
  const n = size / CELL;
  const mean: (number[] | undefined)[] = [];
  for (let cell = 0; cell < n * n; cell++) {
    const sum = [0, 0, 0, 0];
    let count = 0;
    for (let k = 0; k < CELL * CELL; k++) {
      const i =
        (Math.floor(cell / n) * CELL + Math.floor(k / CELL)) * size +
        (cell % n) * CELL +
        (k % CELL);
      if (!on[i]) continue;
      count++;
      for (let c = 0; c < 4; c++) sum[c]! += from.data[i * 4 + c]!;
    }
    mean.push(count ? sum.map((v) => Math.round(v / count)) : undefined);
  }
  const plain = mean.map((own, cell) => {
    if (own) return own;
    let [best, near] = [[0, 0, 0, 255], Infinity];
    for (const [other, colour] of mean.entries()) {
      const d = Math.hypot((other % n) - (cell % n), Math.floor(other / n) - Math.floor(cell / n));
      if (colour && d < near) [best, near] = [colour, d];
    }
    return best;
  });
  const data = new Uint8Array(from.data);
  for (let i = 0; i < size * size; i++)
    if (!on[i])
      data.set(plain[Math.floor(i / size / CELL) * n + Math.floor((i % size) / CELL)]!, i * 4);
  return { data, width: size, height };
}
