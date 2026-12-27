/**
 * The pictures behind "Into the forest…" (#353): two stills of the forest at night, one framed
 * for an upright phone and one for a sideways phone, rendered by our own renderer.
 *
 *   pnpm --filter @fch/client exec tsx scripts/loading-picture.ts <look checkout> [--preview <dir>]
 *
 * `<look checkout>` is a checkout of the look trial (#315, PR #322; these were made from
 * 5f914098). Its client is built for end-to-end use and served on port 5373, and its own
 * `scripts/look-trial/shot.ts` takes each picture from a placed camera at NIGHT, High quality,
 * pixel ratio 3, with no HUD. Here each one is then graded (darker and quieter than a view in
 * play, darkest where the words sit) and encoded as WebP of at most 150 KB, in a browser canvas,
 * so no image tool is needed. `--preview <dir>` also saves each picture with the words on it.
 */
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { findStars } from './loading-picture-stars';

const here = new URL('.', import.meta.url).pathname;
const [checkout, flag, previewDir] = process.argv.slice(2);
if (!checkout || (flag && flag !== '--preview') || (flag && !previewDir))
  throw new Error('Usage: loading-picture.ts <look checkout> [--preview <dir>]');
const look = resolve(checkout, 'apps/client');
const outDir = resolve(here, '../src/ui/screens/scene-loading');
const MAX_BYTES = 150 * 1024;
/**
 * The stills are rendered this many times the phone's own size and averaged down before the grade
 * (#388): a fine needle or the window's edge then lands on a pixel as the share of it it covers,
 * instead of in stair steps. It costs the game nothing: the picture it loads is the same size.
 * The look's quality presets cap the pixel ratio at 2, so the shot lifts that cap (`maxdpr`) and
 * pins the render scale at 1 (`dynres=0`); each shot logs the size actually drawn
 * (`<name>-still-sizes.json` beside the raw pictures).
 */
const SUPERSAMPLE = 3;
const raw = join(look, 'loading-picture');

type View = { from: number[]; at: number[]; fov?: number };
/** Each picture: where the camera stands, and how the grade lays the dark. */
const PICTURES: {
  name: string;
  device: 'portrait' | 'landscape';
  camera: View;
  /** More of the look trial's query, for this still alone. */
  query?: string;
  /** Fraction of the height from which the dark under the words begins. */
  floor: number;
  /** How dark the corners go, and the foot (0 to 1). */
  edge: number;
  foot: number;
  /**
   * A crown the night leaves too dark (#388), as fractions of the picture: lifted softly toward
   * the moonlit sky's colour, and any lone pale speck in it (a gap, a leaf turned to the moon)
   * filled from the leaves round it.
   */
  crown?: { x: number; y: number; r: number; lift: number };
  /**
   * The stars as drawn again in the grade: `size` times the usual, and none inside `out` (boxes,
   * as fractions of the picture: between a tower's braces) or cut by the picture's edge.
   */
  stars?: { size: number; out: [number, number, number, number][] };
}[] = [
  // Up the trail to the tower, its one lit window far off; crowns close the top, grass the foot.
  // From the trail's own edge: fallen leaves are scattered off the trail, and pale ones close to
  // the lens read as smudges.
  {
    name: 'portrait',
    device: 'portrait',
    // 1.6 m right of where it stood: from there a broadleaf crown no longer hangs on a fir trunk (#388).
    camera: { from: [4.0, 1.4, -22.2], at: [2.2, 3.8, -60] },
    // The look checkout's still-only switches (`look-checkout.patch`): the lit window framed, with
    // one glazing bar and no deck post across it; none of the game's pickups (a crate, scrap);
    // two things left out: the row of boots in the grass at the right, which read as chairs
    // without legs, and the notice board, which stood in front of the hollow trunk; and no
    // flower spike against the figure of sticks.
    query: 'still=window,nogame&drop=6.9,-34.5;6.6,-42.4&clear=4,-22.2,-1.1,-46.7,2.5',
    floor: 0.6,
    edge: 0.62,
    // Not quite black at the foot: the grass there still reads (#388).
    foot: 0.75,
    // No star between the tower's braces.
    stars: { size: 1, out: [[0.35, 0.31, 0.56, 0.53]] },
  },
  // From the trail at eye height: the lamp-lit grass, the whole hollow trunk, the path up to the
  // tower, and the tower whole with sky above its roof, the figure in its lit window. A lens wide
  // enough for all that takes in the moon at the top left, stretched into a pale egg brighter than
  // the window; so in this still alone the moon is painted behind the camera (`moonsky`, the sky
  // only: the moonlight and the shadows are the game's own).
  {
    name: 'landscape',
    device: 'landscape',
    camera: { from: [1.6, 1.9, -45], at: [8.197, 9.805, -77.438], fov: 56 },
    // As upright, and along the trail the candles alone, each with its glow: the boots beside
    // them read as brown blocks from here. None of the game's pickups: a crate and a heap of scrap
    // stood under the words.
    query: 'moonsky=0,0.3,1&still=window,candles,nogame',
    floor: 0.5,
    // Lighter: sideways the edges are most of the picture.
    edge: 0.4,
    // Light enough at the foot that the path to the tower reads.
    foot: 0.45,
    // The great crown over the hollow trunk.
    crown: { x: 0.86, y: 0.2, r: 0.2, lift: 0.24 },
    // Smaller stars, and none between the tower's braces.
    stars: { size: 0.7, out: [[0.335, 0.2, 0.44, 0.68]] },
  },
];

const run = (cmd: string, args: string[], env: Record<string, string> = {}) => {
  const r = spawnSync(cmd, args, { cwd: look, stdio: 'inherit', env: { ...process.env, ...env } });
  if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')} failed`);
};

// NORENDER=1 grades the pictures already in `<look checkout>/apps/client/loading-picture/` again.
if (!process.env.NORENDER) render();
function render(): void {
  run('npx', ['vite', 'build', '--outDir', 'dist-e2e', '--emptyOutDir', '--logLevel', 'warn'], {
    VITE_DEBUG_HANDLES: 'true',
    VITE_SERVER_URL: 'ws://localhost:2667',
  });
  const server = spawn(
    'npx',
    ['vite', 'preview', '--outDir', 'dist-e2e', '--port', '5373', '--strictPort'],
    {
      cwd: look,
      stdio: 'ignore',
      // Its own process group, so the server npx starts goes with it.
      detached: true,
    },
  );
  mkdirSync(raw, { recursive: true });
  try {
    spawnSync('sleep', ['3']);
    // ONLY=<name> renders that picture alone, keeping the other's raw picture.
    for (const p of PICTURES.filter((q) => !process.env.ONLY || q.name === process.env.ONLY))
      run(
        'npx',
        [
          'tsx',
          'scripts/look-trial/shot.ts',
          join(raw, `${p.name}.png`),
          p.device,
          'NIGHT',
          ['look=trial', p.query, `maxdpr=${3 * SUPERSAMPLE}`].filter(Boolean).join('&'),
          String(3 * SUPERSAMPLE),
        ],
        {
          NOMAIN: '1',
          QUALITY: 'high',
          CAMS: JSON.stringify({ still: p.camera }),
          // How long the shot waits after moving the camera, where the look checkout's shot.ts
          // reads it: its own 700 ms sometimes catches the frame from before the move.
          SETTLE: '9000',
          SIZES: '1',
        },
      );
  } finally {
    process.kill(-server.pid!);
  }
}

mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
// tsx names the functions it compiles with a helper the page doesn't have.
await page.evaluate('window.__name = (f) => f');
await page.evaluate(`window.findStars = ${findStars.toString()}`);
for (const p of PICTURES) {
  const png = readFileSync(join(raw, `${p.name}-still.png`)).toString('base64');
  const quality = await page.evaluate(GRADE, {
    png,
    floor: p.floor,
    edge: p.edge,
    foot: p.foot,
    crown: p.crown,
    max: MAX_BYTES,
    scale: SUPERSAMPLE,
    // NOSTARS=1 leaves the stars as rendered, to compare with.
    stars: process.env.NOSTARS ? null : (p.stars ?? { size: 1, out: [] }),
  });
  const [q, url] = quality;
  const file = join(outDir, `forest-${p.name}.webp`);
  writeFileSync(file, Buffer.from(url.split(',')[1]!, 'base64'));
  console.log(file, `${Math.round(statSync(file).size / 1024)} KB at quality ${q}`);
  if (previewDir) await preview(p.name, p.device, file);
}
await browser.close();

/** Darker and quieter than a view in play, then WebP at the best quality under the limit. */
async function GRADE({
  png,
  floor,
  edge: corners,
  foot,
  crown,
  max,
  stars,
  scale,
}: {
  png: string;
  floor: number;
  edge: number;
  foot: number;
  crown?: { x: number; y: number; r: number; lift: number };
  max: number;
  stars: { size: number; out: [number, number, number, number][] } | null;
  scale: number;
}) {
  const image = new Image();
  image.src = `data:image/png;base64,${png}`;
  await image.decode();
  // Each output pixel is the plain average of the `scale`×`scale` it covers: a box filter, which
  // for a whole-number step is the true area average, with no ringing.
  const big = document.createElement('canvas');
  [big.width, big.height] = [image.width, image.height];
  const bg = big.getContext('2d')!;
  bg.drawImage(image, 0, 0);
  const from = bg.getImageData(0, 0, big.width, big.height).data;
  const [w, h] = [Math.floor(image.width / scale), Math.floor(image.height / scale)];
  const small = new ImageData(w, h);
  const n = scale * scale;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let k = 0; k < 4; k++) {
        let sum = 0;
        for (let dy = 0; dy < scale; dy++)
          for (let dx = 0; dx < scale; dx++)
            sum += from[((y * scale + dy) * big.width + x * scale + dx) * 4 + k]!;
        small.data[(y * w + x) * 4 + k] = Math.round(sum / n);
      }
  const still = document.createElement('canvas');
  [still.width, still.height] = [w, h];
  still.getContext('2d')!.putImageData(small, 0, 0);
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [w, h];
  const g = canvas.getContext('2d')!;
  g.filter = 'brightness(0.85) saturate(0.85)';
  g.drawImage(still, 0, 0);
  g.filter = 'none';
  if (stars) smallerStars(g, w, h, stars);
  if (crown) lighterCrown(crown);
  // Darker only towards the edges: an ellipse the shape of the picture, clear across the middle
  // band (tower, mist, trunks), so the picture still reads on a phone in daylight.
  g.save();
  g.translate(w / 2, h * 0.45);
  g.scale(w / 2, h / 2);
  const edge = g.createRadialGradient(0, 0, 0.55, 0, 0, 1.45);
  edge.addColorStop(0, 'rgb(4 7 10 / 0)');
  edge.addColorStop(1, `rgb(4 7 10 / ${corners})`);
  g.fillStyle = edge;
  g.fillRect(-1, -0.9, 2, 2);
  g.restore();
  // A calm dark place for the words, deepening to the foot, where it also swallows what lies
  // close to the lens.
  const under = g.createLinearGradient(0, h * floor, 0, h);
  under.addColorStop(0, 'rgb(4 7 10 / 0)');
  under.addColorStop(0.4, `rgb(4 7 10 / ${foot * (2 / 3)})`);
  under.addColorStop(1, `rgb(4 7 10 / ${foot})`);
  g.fillStyle = under;
  g.fillRect(0, h * floor, w, h * (1 - floor));
  for (let q = 0.86; ; q -= 0.04) {
    const url = canvas.toDataURL('image/webp', q);
    if ((url.length - 23) * 0.75 <= max || q < 0.3)
      return [Math.round(q * 100) / 100, url] as const;
  }

  function lighterCrown({ x, y, r, lift }: { x: number; y: number; r: number; lift: number }) {
    const [cx, cy, R] = [x * w, y * h, r * w];
    const [x0, y0] = [Math.max(0, Math.floor(cx - R)), Math.max(0, Math.floor(cy - R))];
    const [x1, y1] = [Math.min(w, Math.ceil(cx + R)), Math.min(h, Math.ceil(cy + R))];
    const box = g.getImageData(x0, y0, x1 - x0, y1 - y0);
    const d = box.data;
    const bw = x1 - x0;
    const luma = (i: number) => 0.2126 * d[i]! + 0.7152 * d[i + 1]! + 0.0722 * d[i + 2]!;
    // A speck: much paler than the ring of leaves 6 px round it. Filled with that ring's mean.
    const ring = 6;
    const fills: [number, number, number, number][] = [];
    for (let py = ring; py < y1 - y0 - ring; py++)
      for (let px = ring; px < bw - ring; px++) {
        if (Math.hypot(px + x0 - cx, py + y0 - cy) > R) continue;
        const i = (py * bw + px) * 4;
        const sum = [0, 0, 0];
        let n = 0;
        let pale = 0;
        for (let k = 0; k < 16; k++) {
          const a = (k / 16) * 2 * Math.PI;
          const j =
            (Math.round(py + Math.sin(a) * ring) * bw + Math.round(px + Math.cos(a) * ring)) * 4;
          for (let c = 0; c < 3; c++) sum[c]! += d[j + c]!;
          pale = Math.max(pale, luma(j));
          n++;
        }
        const mean = (0.2126 * sum[0]! + 0.7152 * sum[1]! + 0.0722 * sum[2]!) / n;
        if (luma(i) > mean * 1.8 + 12 && luma(i) > pale * 1.15)
          fills.push([i, sum[0]! / n, sum[1]! / n, sum[2]! / n]);
      }
    for (const [i, r0, g0, b0] of fills) [d[i], d[i + 1], d[i + 2]] = [r0, g0, b0];
    g.putImageData(box, x0, y0);
    // Then lifted, softly from the middle of the crown out.
    const glow = g.createRadialGradient(cx, cy, 0, cx, cy, R);
    glow.addColorStop(0, `rgb(70 100 120 / ${lift})`);
    glow.addColorStop(1, 'rgb(70 100 120 / 0)');
    g.save();
    g.globalCompositeOperation = 'screen';
    g.fillStyle = glow;
    g.fillRect(cx - R, cy - R, 2 * R, 2 * R);
    g.restore();
  }

  /** Each star (`loading-picture-stars.ts`) painted over with its sky and drawn again smaller. */
  function smallerStars(
    c: CanvasRenderingContext2D,
    width: number,
    height: number,
    { size, out }: { size: number; out: [number, number, number, number][] },
  ): void {
    const find = (window as unknown as { findStars: typeof findStars }).findStars;
    const stars = find(c.getImageData(0, 0, width, height).data, width, height);
    for (const { x, y, radius, sky } of stars) {
      c.fillStyle = `rgb(${sky.map(Math.round).join(' ')})`;
      c.beginPath();
      c.arc(x, y, radius, 0, 2 * Math.PI);
      c.fill();
    }
    for (const { x, y, radius } of stars) {
      // Painted out and not drawn again: between a tower's braces, or cut by the edge.
      if (
        out.some(
          ([x0, y0, x1, y1]) =>
            x > x0 * width && x < x1 * width && y > y0 * height && y < y1 * height,
        )
      )
        continue;
      if (Math.min(x, y, width - x, height - y) < radius + 3) continue;
      // A hash of the place: uneven, and the same on every run.
      const h1 = Math.abs(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
      const h2 = Math.abs(Math.sin(x * 39.3468 + y * 11.135) * 24634.6345) % 1;
      // Most small, a few larger: sizes from the square of the hash.
      const r = size * (1.3 + h2 * h2 * 2.2);
      const glow = c.createRadialGradient(x, y, 0, x, y, r);
      glow.addColorStop(0, `rgb(232 238 246 / ${0.3 + h1 * 0.6})`);
      glow.addColorStop(1, 'rgb(232 238 246 / 0)');
      c.fillStyle = glow;
      c.beginPath();
      c.arc(x, y, r, 0, 2 * Math.PI);
      c.fill();
    }
  }
}

/** The picture as the loading screen will show it, words included, at the phone's own size. */
async function preview(name: string, device: string, file: string): Promise<void> {
  const viewport =
    device === 'portrait' ? { width: 390, height: 844 } : { width: 844, height: 390 };
  const shot = await browser.newPage({ viewport, deviceScaleFactor: 3 });
  const picture = readFileSync(file).toString('base64');
  const font = resolve(
    here,
    '../node_modules/@fontsource/im-fell-english/files/im-fell-english-latin-400-normal.woff2',
  );
  await shot.setContent(`<style>
    @font-face { font-family: Fell; src: url(data:font/woff2;base64,${readFileSync(font).toString('base64')}); }
    html, body { margin: 0; height: 100%; background: #05080c; }
    body { display: grid; grid-template-rows: 2fr 1fr; background: url(data:image/webp;base64,${picture}) center / cover; }
    p { grid-row: 2; align-self: center; justify-self: center; margin: 0; font: 2rem/1.1 Fell, Georgia, serif;
        color: #e6dccb; text-shadow: 0 0 28px rgb(0 0 0 / 85%), 0 0 60px rgb(0 0 0 / 60%); }
  </style><p>Into the forest…</p>`);
  await shot.evaluate(() => document.fonts.ready);
  mkdirSync(previewDir!, { recursive: true });
  await shot.screenshot({ path: join(previewDir!, `${name}.jpg`), quality: 90, type: 'jpeg' });
  await shot.close();
}
