/**
 * Finds the renderer's stars in a still (#353), so the grade can draw them smaller: every star is
 * the same round dot, about 10 px across at 3×.
 *
 * A dot is taken for a star only when all of this holds; if in doubt it is left alone:
 * - it is pale and not warm (blue at least red), so no lamp or lit window;
 * - it is small and round;
 * - every sample of a ring just outside it is sky: blue over red, dark, and all close to each
 *   other, so no dot on a trunk's edge, a branch or the ground.
 *
 * Self-contained (no imports, nothing from outside the function): the grade runs it in the
 * browser from its source.
 */
export interface Star {
  x: number;
  y: number;
  /** Radius that covers the dot and its soft edge. */
  radius: number;
  /** The sky round it, the colour to paint the dot over with. */
  sky: [number, number, number];
}

export function findStars(px: ArrayLike<number>, width: number, height: number): Star[] {
  const at = (i: number) => [px[i * 4]!, px[i * 4 + 1]!, px[i * 4 + 2]!] as const;
  const pale = (i: number) => {
    const [r, g, b] = at(i);
    return Math.min(r, g, b) > 120 && b >= r && Math.max(r, g, b) - Math.min(r, g, b) < 40;
  };
  const seen = new Uint8Array(width * height);
  const stars: Star[] = [];
  for (let i = 0; i < width * height; i++) {
    if (seen[i] || !pale(i)) continue;
    const blob: number[] = [];
    const stack = [i];
    seen[i] = 1;
    while (stack.length) {
      const k = stack.pop()!;
      blob.push(k);
      const x = k % width;
      const y = (k - x) / width;
      const near = [
        [x + 1, y],
        [x - 1, y],
        [x, y + 1],
        [x, y - 1],
      ];
      for (const [nx, ny] of near) {
        if (nx! < 0 || ny! < 0 || nx! >= width || ny! >= height) continue;
        const n = ny! * width + nx!;
        if (!seen[n] && pale(n)) {
          seen[n] = 1;
          stack.push(n);
        }
      }
    }
    if (blob.length < 12 || blob.length > 160) continue;
    let [x0, x1, y0, y1] = [width, 0, height, 0];
    for (const k of blob) {
      const x = k % width;
      const y = (k - x) / width;
      [x0, x1, y0, y1] = [Math.min(x0, x), Math.max(x1, x), Math.min(y0, y), Math.max(y1, y)];
    }
    const [w, h] = [x1 - x0 + 1, y1 - y0 + 1];
    // Round: no longer one way than the other, and filling most of its box.
    if (w > 16 || h > 16 || Math.max(w, h) > 1.6 * Math.min(w, h)) continue;
    if (blob.length < 0.55 * w * h) continue;
    const [cx, cy] = [(x0 + x1) / 2, (y0 + y1) / 2];
    const radius = Math.max(w, h) / 2 + 3;
    const ring: (readonly [number, number, number])[] = [];
    for (const rad of [radius + 1, radius + 3]) {
      for (let a = 0; a < 24; a++) {
        const rx = Math.round(cx + Math.cos((a / 24) * 2 * Math.PI) * rad);
        const ry = Math.round(cy + Math.sin((a / 24) * 2 * Math.PI) * rad);
        if (rx < 0 || ry < 0 || rx >= width || ry >= height) break;
        ring.push(at(ry * width + rx));
      }
    }
    if (ring.length < 48) continue;
    const sky = ring.every(([r, g, b]) => b > r + 8 && b >= g - 4 && r + g + b < 360);
    if (!sky) continue;
    const spread = [0, 1, 2].map(
      (c) => Math.max(...ring.map((s) => s[c]!)) - Math.min(...ring.map((s) => s[c]!)),
    );
    if (Math.max(...spread) > 24) continue;
    const mean = [0, 1, 2].map((c) => ring.reduce((sum, s) => sum + s[c]!, 0) / ring.length);
    stars.push({ x: cx, y: cy, radius, sky: mean as [number, number, number] });
  }
  return stars;
}
