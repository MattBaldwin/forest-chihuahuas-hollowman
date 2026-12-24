/**
 * Runs in the bake page (`bake.ts`): draws the atlases with canvas 2D. Self-contained, because
 * Playwright serialises the function into the page.
 */
export async function bakeInPage({
  scans,
  surfaces,
}: {
  scans: Record<string, [string, string]>;
  surfaces: Record<string, string>;
}): Promise<Record<string, { color: string; alpha: string | null }>> {
  const SIZE = 1024;
  type Ctx = CanvasRenderingContext2D;
  type Rect = [number, number, number, number];

  // mulberry32: the same leaves on every bake.
  let state = 0x5eed259;
  const rnd = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const between = (a: number, b: number) => a + (b - a) * rnd();

  const canvas = (w: number, h: number): [HTMLCanvasElement, Ctx] => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return [c, c.getContext('2d', { willReadFrequently: true })!];
  };
  const load = (url: string) =>
    new Promise<HTMLImageElement>((ok, fail) => {
      const img = new Image();
      img.onload = () => ok(img);
      img.onerror = () => fail(new Error('scan failed to decode'));
      img.src = url;
    });

  /** The scans with their alpha maps applied. */
  const cut: Record<string, HTMLCanvasElement> = {};
  for (const [name, [diff, alpha]] of Object.entries(scans)) {
    const [c, g] = canvas(1024, 1024);
    g.drawImage(await load(diff), 0, 0, 1024, 1024);
    const [, ag] = canvas(1024, 1024);
    ag.drawImage(await load(alpha), 0, 0, 1024, 1024);
    const px = g.getImageData(0, 0, 1024, 1024);
    const al = ag.getImageData(0, 0, 1024, 1024);
    for (let i = 0; i < px.data.length; i += 4) px.data[i + 3] = al.data[i]!;
    g.putImageData(px, 0, 0);
    cut[name] = c;
  }

  /**
   * One plant part from a scan, upright with its base at the origin and `h` tall. Only the largest
   * connected shape in the rectangle is kept (the scans' alpha maps have UV-bleed scraps around
   * each part).
   */
  const parts = new Map<string, HTMLCanvasElement>();
  const part = (scan: string, [x0, y0, x1, y1]: Rect): HTMLCanvasElement => {
    const key = `${scan}:${x0}:${y0}:${x1}:${y1}`;
    const had = parts.get(key);
    if (had) return had;
    const w = x1 - x0;
    const h = y1 - y0;
    const [c, g] = canvas(w, h);
    g.drawImage(cut[scan]!, x0, y0, w, h, 0, 0, w, h);
    const px = g.getImageData(0, 0, w, h);
    const label = new Int32Array(w * h);
    let best = 0;
    let bestCount = 0;
    let next = 0;
    for (let s = 0; s < w * h; s++) {
      if (label[s] || px.data[s * 4 + 3]! < 100) continue;
      next++;
      let count = 0;
      const stack = [s];
      label[s] = next;
      while (stack.length) {
        const p = stack.pop()!;
        count++;
        const x = p % w;
        for (const q of [p - w, p + w, x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1]) {
          if (q < 0 || q >= w * h || label[q] || px.data[q * 4 + 3]! < 100) continue;
          label[q] = next;
          stack.push(q);
        }
      }
      if (count > bestCount) {
        bestCount = count;
        best = next;
      }
    }
    for (let p = 0; p < w * h; p++) if (label[p] !== best) px.data[p * 4 + 3] = 0;
    g.putImageData(px, 0, 0);
    parts.set(key, c);
    return c;
  };

  /** Draw a part with its base at (x, y), `h` tall, turned by `angle`, squashed across by `sx`. */
  const put = (
    g: Ctx,
    img: HTMLCanvasElement,
    x: number,
    y: number,
    h: number,
    angle: number,
    sx = 1,
    filter = 'none',
  ) => {
    const k = h / img.height;
    g.save();
    g.translate(x, y);
    g.rotate(angle);
    g.scale(k * sx, k);
    g.filter = filter;
    g.drawImage(img, -img.width / 2, -img.height);
    g.restore();
  };

  type Pt = [number, number];
  /** Leaf outlines, one unit long, stem at the origin, pointing up (−y). Right half; mirrored. */
  const outlines: Record<string, Pt[]> = {
    // Sugar maple: five pointed lobes.
    maple: [
      [0, 0],
      [0.12, -0.06],
      [0.3, -0.02],
      [0.27, -0.14],
      [0.5, -0.24],
      [0.42, -0.32],
      [0.56, -0.5],
      [0.4, -0.5],
      [0.36, -0.58],
      [0.2, -0.46],
      [0.22, -0.66],
      [0.28, -0.76],
      [0.14, -0.78],
      [0, -1],
    ],
    // Red oak: bristle-tipped lobes with deep sinuses.
    oak: [
      [0, 0],
      [0.06, -0.12],
      [0.22, -0.16],
      [0.12, -0.26],
      [0.12, -0.32],
      [0.36, -0.38],
      [0.32, -0.46],
      [0.14, -0.48],
      [0.14, -0.55],
      [0.36, -0.66],
      [0.28, -0.72],
      [0.12, -0.7],
      [0.12, -0.78],
      [0.2, -0.88],
      [0.08, -0.88],
      [0, -1],
    ],
    // Beech and birch: a toothed oval.
    ovate: [
      [0, 0],
      [0.12, -0.08],
      [0.22, -0.2],
      [0.24, -0.22],
      [0.29, -0.34],
      [0.31, -0.35],
      [0.31, -0.48],
      [0.33, -0.5],
      [0.28, -0.62],
      [0.29, -0.65],
      [0.2, -0.78],
      [0.2, -0.81],
      [0.09, -0.92],
      [0, -1],
    ],
  };
  const hsl = (h: number, s: number, l: number) => `hsl(${h} ${s}% ${l}%)`;

  interface Greens {
    h: number;
    s: number;
    l: number;
  }
  /** One leaf: outline, a gradient across the midrib, veins. `lit` 0 (deep inside) to 1 (outside). */
  const leaf = (
    g: Ctx,
    kind: string,
    x: number,
    y: number,
    len: number,
    angle: number,
    c: Greens,
    lit: number,
  ) => {
    const pts = outlines[kind]!;
    const tone = c.l * (0.42 + 0.62 * lit) * between(0.78, 1.2);
    const hue = c.h + between(-12, 14);
    const sat = c.s * between(0.85, 1.1);
    g.save();
    g.translate(x, y);
    g.rotate(angle);
    // Leaves face every way: foreshorten them.
    g.scale(len * between(0.55, 1.05), len * between(0.72, 1));
    g.beginPath();
    g.moveTo(0, 0);
    for (const [px, py] of pts) g.lineTo(px, py);
    for (const [px, py] of [...pts].reverse()) g.lineTo(-px, py);
    g.closePath();
    const grad = g.createLinearGradient(-0.5, 0, 0.5, 0);
    grad.addColorStop(0, hsl(hue, sat, tone * 0.86));
    grad.addColorStop(0.49, hsl(hue, sat, tone * 0.98));
    grad.addColorStop(0.51, hsl(hue - 2, sat, tone * 1.12));
    grad.addColorStop(1, hsl(hue - 4, sat, tone * 1.2));
    g.fillStyle = grad;
    g.fill();
    g.clip();
    g.strokeStyle = hsl(hue - 8, sat * 0.75, Math.min(70, tone * 1.5));
    g.globalAlpha = 0.55;
    g.lineWidth = 0.028;
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(0, -0.95);
    g.stroke();
    g.lineWidth = 0.014;
    g.beginPath();
    for (let i = 1; i <= 5; i++) {
      const v = -i * 0.15;
      g.moveTo(0, v);
      g.lineTo(0.42, v - 0.24);
      g.moveTo(0, v);
      g.lineTo(-0.42, v - 0.24);
    }
    g.stroke();
    g.restore();
  };

  const twig = (g: Ctx, from: Pt, to: Pt, w: number, color: string, sag = 0) => {
    g.strokeStyle = color;
    g.lineCap = 'round';
    const n = 8;
    let last = from;
    for (let i = 1; i <= n; i++) {
      const t = i / n;
      const p: Pt = [
        from[0] + (to[0] - from[0]) * t,
        from[1] + (to[1] - from[1]) * t + Math.sin(t * Math.PI) * sag,
      ];
      g.lineWidth = Math.max(1.2, w * (1 - t * 0.75));
      g.beginPath();
      g.moveTo(...last);
      g.lineTo(...p);
      g.stroke();
      last = p;
    }
  };

  /**
   * A leaf cluster filling a 512 px cell: the end of a branch, twigs fanning from the bottom
   * centre, leaves in four layers from the shaded inside to the lit outside, with gaps so sky and
   * light come through. The outline is ragged: no card ever reads as a disc.
   */
  const cluster = (kind: string, c: Greens, len: number, count: number) => (g: Ctx) => {
    const ends: Pt[] = [];
    const stems: [Pt, Pt][] = [];
    for (let i = 0; i < 9; i++) {
      const a = -Math.PI / 2 + ((i - 4) / 4) * 1.15 + between(-0.12, 0.12);
      const r = between(300, 420) * (1 - Math.abs(i - 4) * 0.045);
      const end: Pt = [256 + Math.cos(a) * r * 0.62, 500 + Math.sin(a) * r];
      stems.push([[256, 505], end]);
      for (let k = 0; k < 4; k++) {
        const t = between(0.35, 1);
        const b: Pt = [256 + (end[0] - 256) * t, 505 + (end[1] - 505) * t];
        ends.push(b);
        const a2 = a + between(-1.1, 1.1);
        const r2 = between(40, 95);
        const e2: Pt = [b[0] + Math.cos(a2) * r2, b[1] + Math.sin(a2) * r2];
        stems.push([b, e2]);
        ends.push(e2);
      }
    }
    for (let layer = 0; layer < 4; layer++) {
      const lit = layer / 3;
      // Under most of the leaves, and only from where the leaves begin: the bare fan at the base of
      // every cluster made each one look like a broom head up close.
      if (layer === 1)
        for (const [i, [a, b]] of stems.entries()) {
          const t = i % 5 === 0 ? 0.42 : 0;
          const from: Pt = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
          twig(g, from, b, 3.4, hsl(62, 22, 13), between(-8, 8));
        }
      for (let i = 0; i < count / 4; i++) {
        const at = ends[Math.floor(rnd() * ends.length)]!;
        const spread = 46 - layer * 5;
        const x = at[0] + between(-spread, spread);
        const y = at[1] + between(-spread, spread) - layer * 4;
        const l = len * between(0.8, 1.15);
        if (x < l * 0.95 || x > 512 - l * 0.95 || y < l * 1.0 || y > 508) continue;
        // Mostly hanging outwards from the branch's base.
        const away = Math.atan2(x - 256, 505 - y);
        leaf(g, kind, x, y, l, away * 0.8 + between(-0.9, 0.9), c, lit);
      }
    }
  };

  const FIR: Rect[] = [
    [317, 402, 662, 800],
    [655, 455, 984, 853],
    [665, 30, 970, 380],
    [200, 40, 445, 322],
  ];
  const PINE: Rect = [30, 34, 226, 456];

  /** A conifer bough: a stem up the cell with overlapping needle twigs along both sides. */
  const bough =
    (o: { pairs: number; reach: number; angle: number; tone: number; hue: number }) => (g: Ctx) => {
      const f = (l: number) => `hue-rotate(${o.hue}deg) brightness(${(o.tone * l).toFixed(2)})`;
      twig(g, [256, 508], [256, 60], 9, hsl(26, 22, 18));
      for (const layer of [0, 1]) {
        for (let i = 0; i < o.pairs; i++) {
          const t = i / (o.pairs - 1);
          const y = 480 - t * 380;
          const len = o.reach * (1 - t * 0.55) * between(0.88, 1.1);
          for (const s of [-1, 1]) {
            const img = part('fir', FIR[Math.floor(rnd() * FIR.length)]!);
            const a = s * (o.angle + between(-0.13, 0.13)) * (1 - t * 0.35);
            put(
              g,
              img,
              256,
              y + layer * 14,
              len * (layer ? 0.86 : 1),
              a,
              between(0.75, 1),
              f(layer ? 1.18 : 0.72),
            );
          }
        }
      }
      put(g, part('fir', FIR[0]!), 256, 170, 158, 0, 1, f(1.2));
    };

  /** White pine: long soft needles in tufts, bunched at the end of the shoot. */
  const pineTuft = (g: Ctx) => {
    const img = part('pine', PINE);
    twig(g, [256, 508], [256, 230], 9, hsl(26, 22, 20));
    for (const [n, l, y] of [
      [9, 0.8, 330],
      [8, 1.05, 290],
      [6, 1.3, 260],
    ] as const)
      for (let i = 0; i < n; i++) {
        const a = ((i + 0.5) / n - 0.5) * 3.1 + between(-0.15, 0.15);
        put(
          g,
          img,
          256 + between(-10, 10),
          y + between(-22, 22),
          between(185, 240),
          a,
          between(0.8, 1.15),
          `brightness(${l}) hue-rotate(14deg) saturate(1.15)`,
        );
      }
  };

  /** A bare, much-forked branch end (withered trees): drawn thick enough to survive mipmaps. */
  const bareTwigs = (g: Ctx) => {
    const grow = (x: number, y: number, a: number, len: number, w: number, depth: number) => {
      let px = x;
      let py = y;
      let dir = a;
      const n = 5;
      for (let i = 0; i < n; i++) {
        dir += between(-0.2, 0.2);
        const nx = px + Math.cos(dir) * (len / n);
        const ny = py + Math.sin(dir) * (len / n);
        g.strokeStyle = hsl(30, 7, between(38, 52));
        g.lineWidth = Math.max(2.4, w * (1 - (i / n) * 0.45));
        g.lineCap = 'round';
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(nx, ny);
        g.stroke();
        px = nx;
        py = ny;
        if (depth > 0 && i > 0) {
          const side = i % 2 ? 1 : -1;
          grow(
            px,
            py,
            dir + side * between(0.45, 0.85),
            len * between(0.42, 0.6),
            w * 0.6,
            depth - 1,
          );
        }
      }
      if (depth > 0) grow(px, py, dir + between(-0.3, 0.3), len * 0.5, w * 0.55, depth - 1);
    };
    grow(256, 508, -Math.PI / 2, 250, 13, 3);
  };

  // --- undergrowth: 256 × 512 cells
  const frond =
    (r: Rect, filter = 'none') =>
    (g: Ctx) => {
      const img = part('fern', r);
      g.save();
      g.filter = filter;
      // Fill the cell's width: the scan's fronds are narrow.
      g.drawImage(img, 8, 6, 240, 502);
      g.restore();
    };
  const GRASS: Rect[] = [
    [200, 765, 520, 910],
    [250, 898, 515, 1022],
    [590, 772, 830, 880],
    [585, 900, 790, 1022],
  ];
  const grass = (filter: string) => (g: Ctx) => {
    for (let i = 0; i < 9; i++) {
      const img = part('grass', GRASS[i % GRASS.length]!);
      const k = between(0.55, 0.8);
      const h = between(230, 400) * (i < 5 ? 1 : 0.75);
      g.save();
      g.translate(128 + between(-26, 26), 512);
      g.scale(k, h / img.height);
      g.filter = `${filter} brightness(${(0.75 + i * 0.05).toFixed(2)})`;
      g.drawImage(img, -img.width / 2, -img.height);
      g.restore();
    }
  };
  /** A herb: opposite pairs of scanned leaves up a stem, smaller towards the top. */
  const herb = (scan: string, leaves: Rect[], tone: string) => (g: Ctx) => {
    twig(g, [128, 510], [128, 70], 7, hsl(75, 30, 26));
    for (let i = 0; i < 7; i++) {
      const t = i / 6;
      const y = 455 - t * 370;
      const len = 128 * (1 - t * 0.45);
      for (const s of [-1, 1])
        put(
          g,
          part(scan, leaves[(i + (s > 0 ? 1 : 0)) % leaves.length]!),
          128,
          y,
          len,
          s * (1.25 - t * 0.55) + between(-0.12, 0.12),
          between(0.72, 1),
          `${tone} brightness(${(0.7 + t * 0.45).toFixed(2)})`,
        );
    }
    put(g, part(scan, leaves[0]!), 128, 92, 82, 0, 0.9, `${tone} brightness(1.2)`);
  };
  const NETTLE: Rect[] = [
    [376, 636, 600, 932],
    [505, 385, 660, 575],
  ];
  const CORDATE: Rect[] = [
    [28, 320, 320, 625],
    [325, 125, 525, 360],
    [485, 610, 775, 905],
  ];

  const atlas = (cells: [Rect, (g: Ctx) => void, number, number][]) => {
    const [c, g] = canvas(SIZE, SIZE);
    for (const [[x, y, w, h], draw, cw, ch] of cells) {
      const [cell, cg] = canvas(cw, ch);
      draw(cg);
      g.drawImage(cell, x, y, w, h);
    }
    // Colour bled outwards: ever wider blurs of the art, drawn under it.
    const [color, bg] = canvas(SIZE, SIZE);
    bg.fillStyle = '#26301a';
    bg.fillRect(0, 0, SIZE, SIZE);
    for (const [[x, y, w, h]] of cells) {
      bg.save();
      bg.beginPath();
      bg.rect(x, y, w, h);
      bg.clip();
      for (const blur of [48, 24, 12, 6, 3, 1.5])
        for (let k = 0; k < 5; k++) {
          bg.filter = `blur(${blur}px)`;
          bg.drawImage(c, x, y, w, h, x, y, w, h);
        }
      bg.filter = 'none';
      bg.drawImage(c, x, y, w, h, x, y, w, h);
      bg.restore();
    }
    const px = g.getImageData(0, 0, SIZE, SIZE);
    for (let i = 0; i < px.data.length; i += 4) {
      const a = px.data[i + 3]!;
      px.data[i] = px.data[i + 1] = px.data[i + 2] = a;
      px.data[i + 3] = 255;
    }
    const [al, ag] = canvas(SIZE, SIZE);
    ag.putImageData(px, 0, 0);
    return { color: color.toDataURL('image/png'), alpha: al.toDataURL('image/png') };
  };

  /**
   * Even out a tiling scan's broad light and dark patches, keeping its detail: they repeat with
   * every tile, and seen at a low angle they lined up as bands across the ground.
   */
  const evenOut = (g: CanvasRenderingContext2D) => {
    const image = g.getImageData(0, 0, SIZE, SIZE);
    const px = image.data;
    const CELLS = 16;
    const step = SIZE / CELLS;
    const cells = Array.from({ length: CELLS * CELLS }, () => [0, 0, 0]);
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) {
        const cell = cells[Math.floor(y / step) * CELLS + Math.floor(x / step)]!;
        for (let k = 0; k < 3; k++) cell[k]! += px[(y * SIZE + x) * 4 + k]! / (step * step);
      }
    const mean = [0, 1, 2].map((k) => cells.reduce((s, c) => s + c[k]!, 0) / cells.length);
    const wrap = (i: number) => (i + CELLS) % CELLS;
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) {
        const [u, v] = [(x + 0.5) / step - 0.5, (y + 0.5) / step - 0.5];
        const [i, j] = [Math.floor(u), Math.floor(v)];
        const [fu, fv] = [u - i, v - j];
        for (let k = 0; k < 3; k++) {
          const at = (a: number, b: number) => cells[wrap(b) * CELLS + wrap(a)]![k]!;
          const local =
            (at(i, j) * (1 - fu) + at(i + 1, j) * fu) * (1 - fv) +
            (at(i, j + 1) * (1 - fu) + at(i + 1, j + 1) * fu) * fv;
          const o = (y * SIZE + x) * 4 + k;
          px[o] = Math.min(255, (px[o]! * mean[k]!) / Math.max(1, local));
        }
      }
    g.putImageData(image, 0, 0);
  };

  /** A tiling scan regraded to the art direction's floor and bark colours. No alpha. */
  const surface = async (scan: string, filter: string, floor = false) => {
    const [c, g] = canvas(SIZE, SIZE);
    g.filter = filter;
    g.drawImage(await load(surfaces[scan]!), 0, 0, SIZE, SIZE);
    if (floor) evenOut(g);
    return { color: c.toDataURL('image/png'), alpha: null };
  };

  const quad = (i: number): Rect => [(i % 2) * 512, Math.floor(i / 2) * 512, 512, 512];
  const tall = (i: number): Rect => [(i % 4) * 256, Math.floor(i / 4) * 512, 256, 512];
  return {
    'forest-canopy': atlas([
      [quad(0), cluster('maple', { h: 94, s: 40, l: 29 }, 46, 620), 512, 512],
      [quad(1), cluster('oak', { h: 90, s: 36, l: 26 }, 52, 600), 512, 512],
      [quad(2), cluster('ovate', { h: 88, s: 42, l: 30 }, 38, 900), 512, 512],
      [quad(3), bareTwigs, 512, 512],
    ]),
    'forest-needles': atlas([
      [quad(0), bough({ pairs: 11, reach: 205, angle: 1.0, tone: 1.1, hue: 12 }), 512, 512],
      [quad(1), bough({ pairs: 14, reach: 185, angle: 1.2, tone: 1.25, hue: 6 }), 512, 512],
      [quad(2), pineTuft, 512, 512],
      [quad(3), bareTwigs, 512, 512],
    ]),
    'forest-undergrowth': atlas([
      [tall(0), frond([85, 105, 240, 985], 'brightness(1.25)'), 256, 512],
      [tall(1), frond([322, 20, 466, 790], 'brightness(1.15)'), 256, 512],
      [tall(2), grass('saturate(1.1)'), 256, 512],
      [tall(3), grass('sepia(0.75) saturate(0.6) brightness(1.25)'), 256, 512],
      [tall(4), herb('nettle', NETTLE, 'saturate(1.1)'), 256, 512],
      [
        tall(5),
        herb('cordate', CORDATE, 'saturate(0.85) hue-rotate(12deg) brightness(0.8)'),
        256,
        512,
      ],
      [tall(6), frond([85, 105, 240, 985], 'sepia(0.85) saturate(0.7) brightness(0.95)'), 256, 512],
      [tall(7), (g) => cluster('maple', { h: 88, s: 44, l: 32 }, 78, 170)(g), 512, 512],
    ]),
    // Moss and small leaves: greener and deeper than the scan, whose litter is autumn orange.
    'forest-floor-moss': await surface(
      'moss',
      'hue-rotate(22deg) saturate(0.8) brightness(0.62)',
      true,
    ),
    'forest-floor-litter': await surface('litter', 'saturate(1.05) brightness(1.15)', true),
    'forest-floor-ash': await surface('ash', 'saturate(0.45) brightness(1.15)'),
    'forest-bark': await surface('bark', 'saturate(0.9) brightness(0.95)'),
  };
}
