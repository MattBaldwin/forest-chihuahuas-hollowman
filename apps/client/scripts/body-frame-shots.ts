/**
 * Turntable screenshots for owner review of issue #136: every hairstyle on both body frames,
 * each as a strip of four turntable angles, plus the skin-tone lineup by the fire and in the
 * moonlight. Writes docs/screenshots/body-frames/.
 *
 * Start the dev server first (`pnpm dev`), then run
 * `pnpm --filter @fch/client body-frame-shots` (optionally with a base URL).
 */
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BODY_FRAMES, HAIR_STYLES } from '@fch/protocol';
import { chromium, type Page } from 'playwright';

const base = process.argv[2] ?? 'http://localhost:5173';
const out = join(dirname(fileURLToPath(import.meta.url)), '../../../docs/screenshots/body-frames');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

/** The character's head and shoulders on the builder stand (the panel covers the right). */
const CLIP = { x: 255, y: 115, width: 180, height: 150 };
/** About a quarter turn of the turntable (0.45 rad/s). */
const QUARTER_TURN_MS = 3500;

async function strip(page: Page): Promise<string[]> {
  const shots: string[] = [];
  for (let i = 0; i < 4; i++) {
    if (i > 0) await page.waitForTimeout(QUARTER_TURN_MS);
    shots.push(
      (await page.screenshot({ clip: CLIP, type: 'jpeg', quality: 85 })).toString('base64'),
    );
  }
  return shots;
}

/** Lay base64 JPEGs out in a grid on a blank page and save it. */
async function sheet(rows: { label: string; shots: string[] }[], file: string): Promise<void> {
  const page = await browser.newPage({ viewport: { width: 4 * 270 + 170, height: 300 } });
  const html = rows
    .map(
      (r) =>
        `<div style="display:flex;align-items:center"><b style="width:150px">${r.label}</b>` +
        r.shots.map((s) => `<img width="270" src="data:image/jpeg;base64,${s}">`).join('') +
        '</div>',
    )
    .join('');
  await page.setContent(
    `<body style="margin:8px;background:#090c10;color:#e4e8ea;font:15px sans-serif">${html}</body>`,
  );
  await page.screenshot({ path: join(out, file), type: 'jpeg', quality: 85, fullPage: true });
  await page.close();
}

const page = await browser.newPage({
  viewport: { width: 1100, height: 650 },
  deviceScaleFactor: 2,
});
await page.goto(base);
await page.getByTestId('menu-character').click();
await page.getByTestId('builder').waitFor();
await page.waitForTimeout(4000);
for (const frame of BODY_FRAMES) {
  await page.getByTestId(`builder-bodyFrame-${frame}`).click();
  const rows: { label: string; shots: string[] }[] = [];
  for (const style of HAIR_STYLES) {
    await page.getByTestId('builder-hair-style').selectOption(style);
    await page.waitForTimeout(500);
    rows.push({
      label: `${frame === 'MASCULINE' ? 'Male' : 'Female'} · ${style}`,
      shots: await strip(page),
    });
    console.log(`${frame} ${style}`);
  }
  await sheet(rows, `hair-${frame === 'MASCULINE' ? 'male' : 'female'}.jpg`);
}
await page.close();

for (const light of ['fire', 'moon'] as const) {
  const lookdev = await browser.newPage({ viewport: { width: 1600, height: 900 } });
  await lookdev.goto(`${base}/lookdev?skins=${light}&panel=0&stats=0`);
  await lookdev.waitForFunction(
    () => (globalThis as { __lookdev?: { ready: boolean } }).__lookdev?.ready,
    null,
    { timeout: 120_000 },
  );
  await lookdev.waitForTimeout(3000);
  await lookdev.screenshot({ path: join(out, `skin-${light}.jpg`), type: 'jpeg', quality: 88 });
  console.log(`skin ${light}`);
  await lookdev.close();
}
await browser.close();
