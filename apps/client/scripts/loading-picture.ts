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

const here = new URL('.', import.meta.url).pathname;
const [checkout, flag, previewDir] = process.argv.slice(2);
if (!checkout || (flag && flag !== '--preview') || (flag && !previewDir))
  throw new Error('Usage: loading-picture.ts <look checkout> [--preview <dir>]');
const look = resolve(checkout, 'apps/client');
const outDir = resolve(here, '../src/ui/screens/scene-loading');
const MAX_BYTES = 150 * 1024;
const raw = join(look, 'loading-picture');

type View = { from: number[]; at: number[]; fov?: number };
/** Each picture: where the camera stands, and how the grade lays the dark. */
const PICTURES: {
  name: string;
  device: 'portrait' | 'landscape';
  camera: View;
  /** Fraction of the height from which the dark under the words begins. */
  floor: number;
}[] = [
  // Up the trail to the tower, its one lit window far off; crowns close the top, grass the foot.
  {
    name: 'portrait',
    device: 'portrait',
    camera: { from: [1.5, 1.4, -21], at: [0.2, 3.8, -60] },
    floor: 0.6,
  },
  // Between two big trunks, a row of them either side of the trail; the tower small between.
  {
    name: 'landscape',
    device: 'landscape',
    camera: { from: [1.2, 1.6, -23], at: [0.6, 4.2, -60], fov: 48 },
    floor: 0.5,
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
    },
  );
  mkdirSync(raw, { recursive: true });
  try {
    spawnSync('sleep', ['3']);
    for (const p of PICTURES)
      run(
        'npx',
        [
          'tsx',
          'scripts/look-trial/shot.ts',
          join(raw, `${p.name}.png`),
          p.device,
          'NIGHT',
          'look=trial',
          '3',
        ],
        {
          NOMAIN: '1',
          QUALITY: 'high',
          CAMS: JSON.stringify({ still: p.camera }),
        },
      );
  } finally {
    server.kill();
  }
}

mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage();
// tsx names the functions it compiles with a helper the page doesn't have.
await page.evaluate('window.__name = (f) => f');
for (const p of PICTURES) {
  const png = readFileSync(join(raw, `${p.name}-still.png`)).toString('base64');
  const quality = await page.evaluate(GRADE, { png, floor: p.floor, max: MAX_BYTES });
  const [q, url] = quality;
  const file = join(outDir, `forest-${p.name}.webp`);
  writeFileSync(file, Buffer.from(url.split(',')[1]!, 'base64'));
  console.log(file, `${Math.round(statSync(file).size / 1024)} KB at quality ${q}`);
  if (previewDir) await preview(p.name, p.device, file);
}
await browser.close();

/** Darker and quieter than a view in play, then WebP at the best quality under the limit. */
async function GRADE({ png, floor, max }: { png: string; floor: number; max: number }) {
  const image = new Image();
  image.src = `data:image/png;base64,${png}`;
  await image.decode();
  const { width: w, height: h } = image;
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [w, h];
  const g = canvas.getContext('2d')!;
  g.filter = 'brightness(0.85) saturate(0.85)';
  g.drawImage(image, 0, 0);
  g.filter = 'none';
  smallerStars(g, w, h);
  // Darker only towards the edges: an ellipse the shape of the picture, clear across the middle
  // band (tower, mist, trunks), so the picture still reads on a phone in daylight.
  g.save();
  g.translate(w / 2, h * 0.45);
  g.scale(w / 2, h / 2);
  const edge = g.createRadialGradient(0, 0, 0.55, 0, 0, 1.45);
  edge.addColorStop(0, 'rgb(4 7 10 / 0)');
  edge.addColorStop(1, 'rgb(4 7 10 / 0.62)');
  g.fillStyle = edge;
  g.fillRect(-1, -0.9, 2, 2);
  g.restore();
  // A calm dark place for the words, deepening to the foot, where it also swallows what lies
  // close to the lens.
  const under = g.createLinearGradient(0, h * floor, 0, h);
  under.addColorStop(0, 'rgb(4 7 10 / 0)');
  under.addColorStop(0.4, 'rgb(4 7 10 / 0.6)');
  under.addColorStop(1, 'rgb(4 7 10 / 0.9)');
  g.fillStyle = under;
  g.fillRect(0, h * floor, w, h * (1 - floor));
  for (let q = 0.86; ; q -= 0.04) {
    const url = canvas.toDataURL('image/webp', q);
    if ((url.length - 23) * 0.75 <= max || q < 0.3)
      return [Math.round(q * 100) / 100, url] as const;
  }

  /**
   * The renderer draws every star as the same round dot, about 10 px across at 3x. Each small,
   * pale, grey-white spot in the sky is painted over with the sky round it and drawn again as a
   * smaller point, of a brightness fixed by where it is (so the same picture comes out each time).
   */
  function smallerStars(c: CanvasRenderingContext2D, width: number, height: number): void {
    const data = c.getImageData(0, 0, width, height);
    const px = data.data;
    const sky = Math.floor(height * 0.7);
    const star = (i: number) => {
      const [r, gr, b] = [px[i * 4]!, px[i * 4 + 1]!, px[i * 4 + 2]!];
      return Math.min(r, gr, b) > 120 && Math.max(r, gr, b) - Math.min(r, gr, b) < 60;
    };
    const seen = new Uint8Array(width * sky);
    const points: { x: number; y: number }[] = [];
    for (let i = 0; i < width * sky; i++) {
      if (seen[i] || !star(i)) continue;
      const blob: number[] = [];
      const stack = [i];
      seen[i] = 1;
      while (stack.length && blob.length < 400) {
        const k = stack.pop()!;
        blob.push(k);
        const [x, y] = [k % width, Math.floor(k / width)];
        for (const [dx, dy] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ] as const) {
          const [nx, ny] = [x + dx, y + dy];
          if (nx < 0 || ny < 0 || nx >= width || ny >= sky) continue;
          const n = ny * width + nx;
          if (!seen[n] && star(n)) {
            seen[n] = 1;
            stack.push(n);
          }
        }
      }
      if (blob.length < 12 || blob.length > 160) continue; // not a star: a window, a sign
      const xs = blob.map((k) => k % width);
      const ys = blob.map((k) => Math.floor(k / width));
      const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      if (x1 - x0 > 16 || y1 - y0 > 16) continue; // round dots only
      // The sky round it, a ring just outside the dot and its soft edge.
      const [cx, cy, rad] = [(x0 + x1) / 2, (y0 + y1) / 2, Math.max(x1 - x0, y1 - y0) / 2 + 4];
      let [sr, sg, sb] = [0, 0, 0];
      let n = 0;
      for (let a = 0; a < 24; a++) {
        const rx = Math.round(cx + Math.cos((a / 24) * 2 * Math.PI) * rad);
        const ry = Math.round(cy + Math.sin((a / 24) * 2 * Math.PI) * rad);
        if (rx < 0 || ry < 0 || rx >= width || ry >= height) continue;
        const k = (ry * width + rx) * 4;
        sr += px[k]!;
        sg += px[k + 1]!;
        sb += px[k + 2]!;
        n++;
      }
      if (!n) continue;
      points.push({ x: cx, y: cy });
      c.fillStyle = `rgb(${[sr, sg, sb].map((v) => Math.round(v / n)).join(' ')})`;
      c.beginPath();
      c.arc(cx, cy, rad - 1, 0, 2 * Math.PI);
      c.fill();
    }
    for (const { x, y } of points) {
      // A hash of the place: uneven, and the same on every run.
      const h1 = Math.abs(Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1;
      const h2 = Math.abs(Math.sin(x * 39.3468 + y * 11.135) * 24634.6345) % 1;
      const glow = c.createRadialGradient(x, y, 0, x, y, 1.6 + h2 * 1.6);
      glow.addColorStop(0, `rgb(232 238 246 / ${0.3 + h1 * 0.6})`);
      glow.addColorStop(1, 'rgb(232 238 246 / 0)');
      c.fillStyle = glow;
      c.beginPath();
      c.arc(x, y, 1.6 + h2 * 1.6, 0, 2 * Math.PI);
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
