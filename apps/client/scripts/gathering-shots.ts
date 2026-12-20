/**
 * Capture the gathering screenshots (#34) into docs/screenshots/gathering/: each resource node
 * form in game with its prompt, a gather in progress, the missing-tool notice, and the prompt on a
 * phone (touch: "Tap" instead of the key). Single player with the test launch
 * `?kit=1&spawn=<node>`, which starts the player in front of the nearest node of that kind, so it
 * needs a build with debug handles or the test kit (`pnpm dev`, or the e2e build).
 * Captured at 1600×900 and deviceScaleFactor 2 (docs/design/visual-quality-bar.md).
 *
 * `pnpm --filter @fch/client gathering:shots -- [base URL]` (default http://localhost:5173).
 */
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, devices, type Page } from 'playwright';

const base = process.argv[2] ?? 'http://localhost:5173';
const out = join(dirname(fileURLToPath(import.meta.url)), '../../../docs/screenshots/gathering');
await mkdir(out, { recursive: true });
const only = process.env.SHOTS?.split(',');

const NODES = [
  'deadfall-pile',
  'fallen-hardwood',
  'loose-stones',
  'dry-reeds',
  'rusted-scrap',
  'bone-pile',
];

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const VIEW = { viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2 };

async function enter(page: Page, node: string, flashlight = true): Promise<void> {
  await page.goto(`${base}/?kit=1&spawn=resource-node.${node}&quality=high&dynres=0`);
  await page.getByTestId('age-confirm').click();
  await page.getByTestId('menu-single-player').click();
  await page.getByTestId('interact-prompt').waitFor({ timeout: 120_000 });
  if (flashlight) await torch(page);
  await page.waitForTimeout(3000);
}

/**
 * Switch the flashlight on, as a player would at night or in the deep zones: lock the pointer
 * (the game takes keys only then), hold F for a few ticks, then release the pointer.
 */
async function torch(page: Page): Promise<void> {
  const box = (await page.locator('canvas').first().boundingBox())!;
  const locked = page.evaluate(
    () =>
      document.pointerLockElement !== null ||
      new Promise<boolean>((resolve) =>
        document.addEventListener('pointerlockchange', () => resolve(true), { once: true }),
      ),
  );
  await page.mouse.click(box.x + box.width * 0.25, box.y + box.height * 0.25);
  await locked;
  await page.keyboard.down('KeyF');
  await page.waitForTimeout(400);
  await page.keyboard.up('KeyF');
  await page.evaluate(() => document.exitPointerLock());
}

async function shoot(page: Page, name: string): Promise<void> {
  await page.screenshot({
    path: join(out, `${name}.jpg`),
    type: 'jpeg',
    quality: 88,
    timeout: 240_000,
  });
  console.log(`wrote ${name}.jpg`);
}

for (const node of NODES) {
  if (only && !only.includes(node)) continue;
  const page = await browser.newPage(VIEW);
  await enter(page, node);
  await shoot(page, node);
  // The node itself at native resolution: a region of the same frame, not scaled up.
  await page.screenshot({
    path: join(out, `${node}-detail.jpg`),
    type: 'jpeg',
    quality: 90,
    clip: { x: 480, y: 400, width: 800, height: 380 },
    timeout: 240_000,
  });
  await page.close();
}

if (!only || only.includes('channel')) {
  const page = await browser.newPage(VIEW);
  await enter(page, 'loose-stones');
  await page.getByTestId('interact-prompt').click();
  await page.getByTestId('interact-progress').waitFor();
  await page.waitForTimeout(900);
  await shoot(page, 'channel');
  await page.close();
}

if (!only || only.includes('tool-required')) {
  const page = await browser.newPage(VIEW);
  await enter(page, 'fallen-hardwood');
  await page.getByTestId('interact-prompt').click();
  await page.getByTestId('interact-notice').waitFor();
  await shoot(page, 'tool-required');
  await page.close();
}

if (!only || only.includes('phone')) {
  const context = await browser.newContext({ ...devices['iPhone 13'] });
  const page = await context.newPage();
  await enter(page, 'deadfall-pile', false);
  await shoot(page, 'phone');
  await page.getByTestId('interact-prompt').tap();
  await page.getByTestId('interact-progress').waitFor();
  await page.waitForTimeout(700);
  await shoot(page, 'phone-channel');
  await context.close();
}

await browser.close();
