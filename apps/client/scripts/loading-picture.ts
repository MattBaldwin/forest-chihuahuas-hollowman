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
import { placeStars, SKY_EVEN, STAR_CLEARANCE, type StarField } from './loading-picture-stars';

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
// SUPERSAMPLE=2 for a quicker render where a 9× read-back runs past the shot's time limit.
const SUPERSAMPLE = Number(process.env.SUPERSAMPLE ?? 3);
/**
 * The raw pictures' pixel ratio, from the sizes logged beside them: the grade averages down by
 * this over 3 whatever SUPERSAMPLE says now (#388 round 3 graded a 9× raw picture with
 * SUPERSAMPLE=2: the upright picture came out 1755 wide, not 1170, and every place given in the
 * picture's pixels below, the shades, the hollow and the softened edges, landed in the wrong
 * spot; two shades meant for pale leaves darkened round blobs of empty sky).
 */
function rawScale(name: string): number {
  try {
    const sizes = JSON.parse(readFileSync(join(raw, `${name}-still-sizes.json`), 'utf8')) as {
      dpr?: number;
    };
    if (sizes.dpr && sizes.dpr % 3 === 0) return sizes.dpr / 3;
  } catch {
    // No log: the raw picture was taken with this SUPERSAMPLE.
  }
  return SUPERSAMPLE;
}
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
   * The stars, placed by the grade only where the sky is clear all round them
   * (`loading-picture-stars.ts`): none are rendered (`nostars`). `out`: boxes, as fractions of
   * the picture, left without any (between a tower's braces, in front of clouds).
   */
  stars?: StarField;
  /**
   * Places darkened in the grade, in pixels of the finished picture: an ellipse (`ellipse`:
   * x, y, rx, ry) or a polygon (`poly`), by `k` (0 to 1), with a soft edge `feather` px wide.
   * `colour` (an rgb triplet) instead brings the place toward that colour: a dark smudge lifted
   * to the cloud round it (#388 round 3).
   */
  shade?: (
    | { ellipse: [number, number, number, number]; k: number; feather: number; colour?: string }
    | { poly: [number, number][]; k: number; feather: number; colour?: string }
  )[];
  /**
   * A crown the moon should edge (#388), in pixels: the leaves' lit sides lifted toward the
   * moon's cool colour, and the brown cast taken out, softly from the box's edge in.
   */
  moonEdge?: {
    box: [number, number, number, number];
    k: number;
    /** Boxes inside it left alone (soft-edged): bark the lift turned to pale streaks (#388). */
    out?: [number, number, number, number][];
  };
  /**
   * A hollow left flat black (#388 review), in pixels: inside the ellipse (x, y, rx, ry), a faint
   * warm inner wall added, brightest on the side facing `toward` (a light's x), so it reads as
   * a hole with depth, not a patch.
   */
  hollow?: { ellipse: [number, number, number, number]; toward: number; k: number };
  /**
   * Places whose edges the averaging left soft (#388 review: the hollow's rim), in pixels of the
   * finished picture: an ellipse (x, y, rx, ry) in which each pixel moves away from the mean of
   * the `r` px round it by `k` times their difference (an unsharp mask), fading out over the
   * ellipse's outer third. A negative `k` softens instead: -1 is the mean itself (#388 round 2: a
   * light's edge left as a ruled line).
   */
  sharpen?: { ellipse: [number, number, number, number]; k: number; r: number }[];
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
    // No stars from the renderer (`nostars`): the grade places them. And the thin far trunk
    // behind the figure's head, which tangled with it (`cut`: x, z, radius, the shape's vertex
    // count).
    // The candles too, as sideways (#388 review: upright they were white dots).
    query:
      'nostars&still=window,candles,nogame,sunk&drop=6.9,-34.5;6.6,-42.4&clear=4,-22.2,-1.1,-46.7,2.5&cut=-9.39,-83.21,2,170&turn=-1.42,-37.2,-0.3',
    floor: 0.6,
    edge: 0.62,
    // Not quite black at the foot: the grass there still reads (#388).
    foot: 0.75,
    // None between the tower's braces, and none low down, where the sky between trunks is mist.
    stars: {
      size: 1,
      cell: 34,
      density: 0.45,
      out: [
        [0.35, 0.31, 0.56, 0.53],
        // The clouds left of the tower's roof (#388 review: about six stars stood in front of them).
        [0.14, 0.235, 0.36, 0.36],
        [0, 0.45, 1, 1],
      ],
      skyFloor: 120,
    },
    // A candle's light on its board ended at the board's edge in a ruled line, and the lamp-lit
    // ground in front of the hollow trunk in a flat band (#388 round 2): both edges softened.
    sharpen: [
      { ellipse: [722, 1353, 30, 8], k: -0.8, r: 4 },
      { ellipse: [835, 1395, 200, 9], k: -0.8, r: 4 },
    ],
    // The hollow, a flat black oval at the trunk's edge (#388 round 2): its far wall, lit from
    // the lamp at the right.
    hollow: { ellipse: [884, 1276, 15, 40], toward: 1100, k: 1.8 },
    shade: [
      // A dark smudge in the cloud left of the cabin (#388 round 3), brought to the cloud round it.
      // Round 3 covered only its middle; the rest stayed (the review). Now the whole lobe.
      { ellipse: [365, 835, 78, 58], k: 0.85, feather: 34, colour: '33 73 94' },
      // Two pale clusters of leaves that read as pasted on (#388 round 3), into the crown's dark.
      { ellipse: [840, 660, 62, 52], k: 0.42, feather: 22 },
      { ellipse: [890, 240, 42, 32], k: 0.42, feather: 16 },
    ],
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
    // them read as brown blocks from here. No hollow in the great trunk (`noholes`): three rounds
    // of grading left its modelled rim a ring stuck on and its hole flat (#388 round 3). None of the game's pickups: a crate and a heap of scrap
    // stood under the words.
    // Two things cut: the cabin, whose stepped gable end reads as a staircase from here (the
    // bushes behind close the gap), and the cairn, which stood over the words.
    query:
      'nostars&moonsky=0,0.3,1&still=window,candles,nogame,noholes&cut=-6,-70.3,4,679;1.15,-60.5,1.5,595',
    floor: 0.5,
    // Lighter: sideways the edges are most of the picture.
    edge: 0.4,
    // Light enough at the foot that the path to the tower reads.
    foot: 0.45,
    // The great crown over the hollow trunk.
    crown: { x: 0.86, y: 0.2, r: 0.2, lift: 0.24 },
    // Smaller stars; none between the tower's braces, in front of the clouds or in the mist low down.
    stars: {
      size: 0.7,
      cell: 40,
      density: 0.3,
      skyFloor: 88,
      out: [
        [0.335, 0.2, 0.44, 0.68],
        [0.28, 0.25, 0.37, 0.36],
        // The dark leaves of the crown over the hollow trunk, which read as sky (#388 round 2:
        // pale specks in the leaves).
        [0.8, 0, 0.93, 0.34],
        [0, 0.5, 1, 1],
      ],
    },
    // The ferns under the steps' marks,
    // and the split limb over the hollow trunk, which stood out of the crown as if pasted on:
    // into the crown's dark, most at its top, nothing at its base.
    shade: [
      // Deeper and lower than at first: the fronds' cut edges read as a comb (#388 round 2).
      // Wide and soft (#388 round 3: its edge cut the lamp's gold pool in half), most at the
      // words' middle, going to nothing well before the lamp.
      { ellipse: [1230, 1070, 300, 92], k: 0.62, feather: 150 },
      {
        poly: [
          [2000, 40],
          [2085, 40],
          [2068, 190],
          [2000, 190],
        ],
        // Lighter than at first (0.85): it left the trunk's top as a black smudge (#388 review).
        k: 0.45,
        feather: 28,
      },
      {
        poly: [
          [1995, 170],
          [2070, 170],
          [2055, 300],
          [1990, 300],
        ],
        k: 0.3,
        feather: 28,
      },
      // Pale blue scraps of leaf right of the trunk's fork (#388 review), into the crown's dark.
      { ellipse: [2046, 352, 34, 20], k: 0.75, feather: 10 },
    ],
    // The crown at the top right, edged by the moon like the one left of it.
    // Not on the trunk's upper bark: it lifted its grooves into pale streaks (#388 review).
    moonEdge: { box: [1700, 0, 2532, 520], k: 2.2, out: [[1850, 0, 2215, 380]] },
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
await page.evaluate(
  `window.STAR_CLEARANCE = ${STAR_CLEARANCE}; window.SKY_EVEN = ${SKY_EVEN}; window.placeStars = ${placeStars.toString()}`,
);
for (const p of PICTURES) {
  const png = readFileSync(join(raw, `${p.name}-still.png`)).toString('base64');
  const quality = await page.evaluate(GRADE, {
    png,
    floor: p.floor,
    edge: p.edge,
    foot: p.foot,
    crown: p.crown,
    max: MAX_BYTES,
    scale: rawScale(p.name),
    stars: p.stars ?? null,
    shade: p.shade ?? [],
    moonEdge: p.moonEdge ?? null,
    sharpen: p.sharpen ?? [],
    hollow: p.hollow ?? null,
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
  shade,
  moonEdge,
  sharpen,
  hollow,
  scale,
}: {
  png: string;
  floor: number;
  edge: number;
  foot: number;
  crown?: { x: number; y: number; r: number; lift: number };
  max: number;
  stars: StarField | null;
  shade: NonNullable<(typeof PICTURES)[number]['shade']>;
  moonEdge: NonNullable<(typeof PICTURES)[number]['moonEdge']> | null;
  sharpen: NonNullable<(typeof PICTURES)[number]['sharpen']>;
  hollow: NonNullable<(typeof PICTURES)[number]['hollow']> | null;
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
  for (const place of sharpen) sharper(place);
  if (crown) lighterCrown(crown);
  if (moonEdge) moonlit(moonEdge);
  for (const place of shade) darker(place);
  if (hollow) deeper(hollow);
  if (stars) drawStars(stars);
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

  /** The stars, where `placeStars` finds the sky clear all round. */
  function drawStars(field: StarField): void {
    const place = (window as unknown as { placeStars: typeof placeStars }).placeStars;
    for (const { x, y, r, alpha } of place(g.getImageData(0, 0, w, h).data, w, h, field)) {
      const glow = g.createRadialGradient(x, y, 0, x, y, r);
      glow.addColorStop(0, `rgb(232 238 246 / ${alpha})`);
      glow.addColorStop(1, 'rgb(232 238 246 / 0)');
      g.fillStyle = glow;
      g.beginPath();
      g.arc(x, y, r, 0, 2 * Math.PI);
      g.fill();
    }
  }

  /** A place's edges made crisper: an unsharp mask, fading out toward the ellipse's rim. */
  function sharper({ ellipse: [cx, cy, rx, ry], k, r }: (typeof sharpen)[number]): void {
    const [x0, y0] = [Math.max(0, Math.floor(cx - rx)), Math.max(0, Math.floor(cy - ry))];
    const [x1, y1] = [Math.min(w, Math.ceil(cx + rx)), Math.min(h, Math.ceil(cy + ry))];
    const [bw, bh] = [x1 - x0, y1 - y0];
    const box = g.getImageData(x0, y0, bw, bh);
    const d = box.data;
    const out = new Uint8ClampedArray(d);
    const sums = new Float64Array((bw + 1) * (bh + 1));
    for (let c = 0; c < 3; c++) {
      for (let y = 0; y < bh; y++)
        for (let x = 0; x < bw; x++)
          sums[(y + 1) * (bw + 1) + x + 1] =
            d[(y * bw + x) * 4 + c]! +
            sums[y * (bw + 1) + x + 1]! +
            sums[(y + 1) * (bw + 1) + x]! -
            sums[y * (bw + 1) + x]!;
      for (let y = 0; y < bh; y++)
        for (let x = 0; x < bw; x++) {
          const [ex, ey] = [(x0 + x - cx) / rx, (y0 + y - cy) / ry];
          const along = Math.hypot(ex, ey);
          if (along >= 1) continue;
          const weight = along < 2 / 3 ? 1 : (1 - along) * 3;
          const [a, b] = [Math.max(0, x - r), Math.max(0, y - r)];
          const [e, f] = [Math.min(bw, x + r + 1), Math.min(bh, y + r + 1)];
          const mean =
            (sums[f * (bw + 1) + e]! -
              sums[b * (bw + 1) + e]! -
              sums[f * (bw + 1) + a]! +
              sums[b * (bw + 1) + a]!) /
            ((e - a) * (f - b));
          const v = d[(y * bw + x) * 4 + c]!;
          out[(y * bw + x) * 4 + c] = v + k * weight * (v - mean);
        }
    }
    box.data.set(out);
    g.putImageData(box, x0, y0);
  }

  /** A place darkened, with a soft edge. */
  function darker(place: (typeof shade)[number]): void {
    g.save();
    g.filter = `blur(${place.feather}px)`;
    g.fillStyle = `rgb(${place.colour ?? '4 7 10'} / ${place.k})`;
    g.beginPath();
    if ('ellipse' in place) {
      const [x, y, rx, ry] = place.ellipse;
      g.ellipse(x, y, rx, ry, 0, 0, 2 * Math.PI);
    } else {
      place.poly.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
    }
    g.fill();
    g.restore();
  }

  /** Leaves edged by the moon: their lit sides lifted toward its cool colour, the brown cast out. */
  /**
   * A hollow given a faint warm inner wall, brightest on the far side from its light, which
   * catches it. Only on the hollow's own dark pixels, by how dark they are, so it follows the
   * hole's outline and leaves the rim alone.
   */
  function deeper({ ellipse: [cx, cy, rx, ry], toward, k }: NonNullable<typeof hollow>): void {
    // A hole in a trunk shows the inside of its far wall: the band just inside the rim, on the
    // side away from the light, catches some of that light in the bark's own colour; under the
    // top lip it is darkest. Round 1's warm glow in the middle read as a smudge with no source,
    // and none at all as a flat black sticker (#388 round 2).
    const pad = 1.4;
    const [x0, y0] = [Math.floor(cx - rx * pad), Math.floor(cy - ry * pad)];
    const [bw, bh] = [Math.ceil(rx * pad * 2), Math.ceil(ry * pad * 2)];
    const box = g.getImageData(x0, y0, bw, bh);
    const d = box.data;
    const at = (px: number, py: number) => Math.hypot((px - cx) / rx, (py - cy) / ry);
    // The bark round the hole: its lit pixels' mean.
    let [sr, sg, sb] = [0, 0, 0];
    let n = 0;
    for (let y = 0; y < bh; y++)
      for (let x = 0; x < bw; x++) {
        const r = at(x0 + x, y0 + y);
        const i = (y * bw + x) * 4;
        const luma = 0.2126 * d[i]! + 0.7152 * d[i + 1]! + 0.0722 * d[i + 2]!;
        if (r < 1.1 || r > pad || luma < 30) continue;
        sr += d[i]!;
        sg += d[i + 1]!;
        sb += d[i + 2]!;
        n++;
      }
    if (!n) return;
    const [br, bg2, bb] = [sr / n, sg / n, sb / n];
    // Light from one side falls on the inner wall facing it: the wall on the other side.
    const side = toward < cx ? 1 : -1;
    for (let y = 0; y < bh; y++)
      for (let x = 0; x < bw; x++) {
        const [px, py] = [x0 + x, y0 + y];
        const r = at(px, py);
        if (r >= 1) continue;
        // 1 at the rim, 0 two fifths of the way in, and on the far side from the light only.
        const wall = Math.max(0, 1 - (1 - r) / 0.4) * Math.max(0, ((px - cx) / rx) * side + 0.15);
        // The top lip overhangs: nothing lit under it.
        const lip = Math.min(1, Math.max(0, (py - (cy - ry * 0.55)) / (ry * 0.5)));
        const t = Math.min(1, k * 0.42 * wall * lip);
        // And in the middle, not flat: a little lighter low down, where the floor of the hole is.
        const floor = Math.max(0, (py - cy) / ry) * (1 - r) * 0.12 * k;
        const i = (y * bw + x) * 4;
        const mix = Math.min(1, t + floor * 0.5);
        d[i] = d[i]! + (br * 0.75 - d[i]!) * mix;
        d[i + 1] = d[i + 1]! + (bg2 * 0.75 - d[i + 1]!) * mix;
        d[i + 2] = d[i + 2]! + (bb * 0.75 - d[i + 2]!) * mix;
      }
    g.putImageData(box, x0, y0);
  }

  function moonlit({ box: [x0, y0, x1, y1], k, out = [] }: NonNullable<typeof moonEdge>) {
    const [bw, bh] = [x1 - x0, y1 - y0];
    const box = g.getImageData(x0, y0, bw, bh);
    const d = box.data;
    const luma = new Float32Array(bw * bh);
    for (let i = 0; i < bw * bh; i++)
      luma[i] = 0.2126 * d[i * 4]! + 0.7152 * d[i * 4 + 1]! + 0.0722 * d[i * 4 + 2]!;
    // The mean of the leaves round each pixel (a box 13 px across, by running sums).
    const r = 6;
    const sums = new Float64Array((bw + 1) * (bh + 1));
    for (let y = 0; y < bh; y++)
      for (let x = 0; x < bw; x++)
        sums[(y + 1) * (bw + 1) + x + 1] =
          luma[y * bw + x]! +
          sums[y * (bw + 1) + x + 1]! +
          sums[(y + 1) * (bw + 1) + x]! -
          sums[y * (bw + 1) + x]!;
    const mean = (x: number, y: number) => {
      const [a, b] = [Math.max(0, x - r), Math.max(0, y - r)];
      const [c, e] = [Math.min(bw, x + r + 1), Math.min(bh, y + r + 1)];
      const s =
        sums[e * (bw + 1) + c]! -
        sums[b * (bw + 1) + c]! -
        sums[e * (bw + 1) + a]! +
        sums[b * (bw + 1) + a]!;
      return s / ((c - a) * (e - b));
    };
    const fade = 60;
    for (let y = 0; y < bh; y++)
      for (let x = 0; x < bw; x++) {
        // Softly from the box's edge in (the picture's own edges excepted).
        const edge = Math.min(
          x0 > 0 ? x : fade,
          y0 > 0 ? y : fade,
          x1 < w ? bw - 1 - x : fade,
          y1 < h ? bh - 1 - y : fade,
        );
        // Left alone in each `out` box, softly over 30 px round it.
        let keep = 1;
        for (const [a0, b0, a1, b1] of out) {
          const [px, py] = [x0 + x, y0 + y];
          const dx = Math.max(a0 - px, 0, px - a1);
          const dy = Math.max(b0 - py, 0, py - b1);
          keep = Math.min(keep, Math.min(1, Math.hypot(dx, dy) / 30));
        }
        const wgt = Math.min(1, edge / fade) * keep;
        const i = (y * bw + x) * 4;
        const lit = Math.max(0, luma[y * bw + x]! - mean(x, y)) * k * wgt;
        d[i] = d[i]! * (1 - 0.18 * wgt) + lit * 0.55;
        d[i + 1] = d[i + 1]! * (1 - 0.04 * wgt) + lit * 0.8;
        d[i + 2] = d[i + 2]! * (1 + 0.12 * wgt) + lit;
      }
    g.putImageData(box, x0, y0);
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
