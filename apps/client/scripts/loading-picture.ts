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
const raw = join(look, 'loading-picture');

type View = { from: number[]; at: number[]; fov?: number };
/** Each picture: where the camera stands, and how the grade lays the dark. */
const PICTURES: {
  name: string;
  device: 'portrait' | 'landscape';
  camera: View;
  /** Fraction of the height from which the dark under the words begins. */
  floor: number;
  /** How dark the corners go, and the foot (0 to 1). */
  edge: number;
  foot: number;
}[] = [
  // Up the trail to the tower, its one lit window far off; crowns close the top, grass the foot.
  // From the trail's own edge: fallen leaves are scattered off the trail, and pale ones close to
  // the lens read as smudges.
  {
    name: 'portrait',
    device: 'portrait',
    camera: { from: [2.4, 1.4, -22.2], at: [0.6, 3.8, -60] },
    floor: 0.6,
    edge: 0.62,
    foot: 0.9,
  },
  // Up the trail to the tower, whole with air above its roof, the figure in its lit window seen
  // head and shoulders over the rail; the lamp, the hollow trunk and the tent on the right. Turned
  // right of the tower so the moon is out of the frame (a wide lens stretches it into a pale egg
  // brighter than the window), and from 5 m up so the tower hardly leans.
  {
    name: 'landscape',
    device: 'landscape',
    camera: { from: [1.313, 5, -42.014], at: [4.483, 10.837, -74.964], fov: 50 },
    floor: 0.5,
    // Lighter: sideways the edges are most of the picture.
    edge: 0.4,
    // Light enough at the foot that the path to the tower reads.
    foot: 0.45,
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
          // How long the shot waits after moving the camera, where the look checkout's shot.ts
          // reads it: its own 700 ms sometimes catches the frame from before the move.
          SETTLE: '9000',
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
    max: MAX_BYTES,
    // NOSTARS=1 leaves the stars as rendered, to compare with.
    stars: !process.env.NOSTARS,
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
  max,
  stars,
}: {
  png: string;
  floor: number;
  edge: number;
  foot: number;
  max: number;
  stars: boolean;
}) {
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
  if (stars) smallerStars(g, w, h);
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

  /** Each star (`loading-picture-stars.ts`) painted over with its sky and drawn again smaller. */
  function smallerStars(c: CanvasRenderingContext2D, width: number, height: number): void {
    const find = (window as unknown as { findStars: typeof findStars }).findStars;
    const stars = find(c.getImageData(0, 0, width, height).data, width, height);
    for (const { x, y, radius, sky } of stars) {
      c.fillStyle = `rgb(${sky.map(Math.round).join(' ')})`;
      c.beginPath();
      c.arc(x, y, radius, 0, 2 * Math.PI);
      c.fill();
    }
    for (const { x, y } of stars) {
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
