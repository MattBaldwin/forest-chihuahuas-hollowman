/**
 * Turntable screenshots for owner review of issue #136: every hairstyle and every facial hair
 * style on both body frames, each as a strip of the same four fixed angles (front, three-quarter,
 * side, back), plus the skin-tone lineup by the fire and in the moonlight. Writes
 * docs/screenshots/body-frames/.
 *
 * Start the dev server first (`pnpm dev`), then run
 * `pnpm --filter @fch/client body-frame-shots` (optionally with a base URL).
 */
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BODY_FRAMES, type BodyFrame, FACIAL_HAIR_STYLES, HAIR_STYLES } from '@fch/protocol';
import { chromium, type Page } from 'playwright';

const base = process.argv[2] ?? 'http://localhost:5173';
const out = join(dirname(fileURLToPath(import.meta.url)), '../../../docs/screenshots/body-frames');
await mkdir(out, { recursive: true });
const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

/** The character's head and shoulders on the builder stand (the panel covers the right). */
const CLIP = { x: 255, y: 115, width: 180, height: 150 };
/** The turntable angles every row is shot at (radians; the turntable starts, at 0, back on). */
const ANGLES = [
  { label: 'Front', yaw: Math.PI },
  { label: 'Three-quarter', yaw: (5 * Math.PI) / 4 },
  { label: 'Side', yaw: (3 * Math.PI) / 2 },
  { label: 'Back', yaw: 0 },
] as const;

type Row = { label: string; shots: string[] };

const holdYaw = (page: Page, yaw: number | null) =>
  page.evaluate((y) => {
    (window as { __FCH_BUILDER__?: { holdYaw(y: number | null): void } }).__FCH_BUILDER__!.holdYaw(
      y,
    );
  }, yaw);

async function strip(page: Page): Promise<string[]> {
  const shots: string[] = [];
  for (const { yaw } of ANGLES) {
    await holdYaw(page, yaw);
    await page.waitForTimeout(400);
    shots.push(
      (await page.screenshot({ clip: CLIP, type: 'jpeg', quality: 85 })).toString('base64'),
    );
  }
  return shots;
}

const frameLabel = (frame: BodyFrame) => (frame === 'MASCULINE' ? 'Male' : 'Female');

/** Lay base64 JPEGs out in a grid on a blank page and save it. */
async function sheet(rows: Row[], file: string): Promise<void> {
  const page = await browser.newPage({ viewport: { width: 4 * 270 + 170, height: 300 } });
  const header =
    '<div style="display:flex"><b style="width:150px"></b>' +
    ANGLES.map((a) => `<b style="width:270px;text-align:center">${a.label}</b>`).join('') +
    '</div>';
  const html =
    header +
    rows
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
const select = async (id: string, value: string) => {
  await page.getByTestId(id).selectOption(value);
  await page.waitForTimeout(500);
};
const facialRows: Row[] = [];
for (const frame of BODY_FRAMES) {
  await page.getByTestId(`builder-bodyFrame-${frame}`).click();
  await select('builder-facialHair-style', 'NONE');
  const rows: Row[] = [];
  for (const style of HAIR_STYLES) {
    await select('builder-hair-style', style);
    rows.push({ label: `${frameLabel(frame)} · ${style}`, shots: await strip(page) });
    console.log(`${frame} hair ${style}`);
  }
  await sheet(rows, `hair-${frameLabel(frame).toLowerCase()}.jpg`);
  await select('builder-hair-style', 'SHORT');
  for (const style of FACIAL_HAIR_STYLES) {
    await select('builder-facialHair-style', style);
    facialRows.push({ label: `${frameLabel(frame)} · ${style}`, shots: await strip(page) });
    console.log(`${frame} facial hair ${style}`);
  }
}
await sheet(facialRows, 'facial-hair.jpg');
await holdYaw(page, null);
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
