/**
 * Capture chat and ping screenshots (#87) into docs/screenshots/comms/: a real two-player game,
 * Ana on a desktop (1600×900 at deviceScaleFactor 2, so 3200×1800) and Bo on an iPhone 13
 * (Playwright's `iPhone 13 landscape`: touch, coarse pointer, its own pixel ratio). They chat in
 * the lobby, start a Short game, and wait for its first night on the real clock (about 6.5 min);
 * then Bo places one ping of each type with the touch flow (ping button, type, tap the ground)
 * and both views are captured, with the chat open.
 *
 * Needs the game server and a client build pointing at it, e.g. the end-to-end pair:
 *   PORT=2667 ALLOWED_ORIGINS=http://localhost:5273 node apps/server/dist/main.js
 *   VITE_SERVER_URL=http://localhost:2667 vite build --outDir dist-e2e && vite preview --outDir dist-e2e --port 5273
 * then `pnpm --filter @fch/client comms:shots -- http://localhost:5273`.
 */
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, devices, type Browser, type BrowserContextOptions, type Page } from 'playwright';

const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:5273';
const out = join(dirname(fileURLToPath(import.meta.url)), '../../../docs/screenshots/comms');
await mkdir(out, { recursive: true });

const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const DESKTOP: BrowserContextOptions = {
  viewport: { width: 1600, height: 900 },
  deviceScaleFactor: 2,
};
const PHONE: BrowserContextOptions = devices['iPhone 13 landscape']!;
/** The sky eases between phases over 8 s of sim time; wait past it. */
const SETTLE_MS = 10_000;

async function player(browser: Browser, name: string, ctx: BrowserContextOptions, path = '/') {
  const page = await (await browser.newContext(ctx)).newPage();
  page.on('pageerror', (e) => console.error(`${name}: ${e.stack ?? e.message}`));
  await page.goto(`${base}${path}?quality=medium&dynres=0`);
  await page.getByTestId('age-confirm').click(); // the 18+ content warning (#93)
  await page.getByTestId('display-name').fill(name);
  return page;
}

async function shoot(page: Page, name: string): Promise<void> {
  // A 3200×1800 frame on the CPU rasterizer can take well over Playwright's default 30 s.
  await page.screenshot({ path: join(out, `${name}.png`), timeout: 300_000 });
  console.log(`wrote ${name}.png`);
}

async function say(page: Page, text: string): Promise<void> {
  await page.getByTestId('chat-input').fill(text);
  await page.getByTestId('chat-input').press('Enter');
}

/** A finger on the centre of an element (a raw touch, as a player taps). */
async function touch(page: Page, testId: string): Promise<void> {
  const box = (await page.getByTestId(testId).boundingBox())!;
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
}

/** Bo's touch flow: the ping button, a type, then a tap on the ground at (x, y) CSS px. */
async function tapPing(page: Page, type: string, x: number, y: number): Promise<void> {
  await touch(page, 'open-ping');
  await page.getByTestId('ping-picker').waitFor();
  await touch(page, `ping-type-${type}`);
  await page.getByTestId('ping-tap-catcher').waitFor();
  await page.touchscreen.tap(x, y);
  await page.getByTestId('ping-tap-catcher').waitFor({ state: 'detached' });
}

const desktop = await chromium.launch({ args });
const phone = await chromium.launch({ args });
const ana = await player(desktop, 'Ana', DESKTOP);
await ana.getByTestId('menu-host').click();
const code = (await ana.getByTestId('lobby-code').textContent())!.trim();
await ana.getByTestId('setting-session-length').selectOption('SHORT');
const bo = await player(phone, 'Bo', PHONE, `/join/${code}`);
await bo.getByTestId('join-submit').click();
await ana.getByTestId('lobby-player').nth(1).waitFor();
await bo.getByTestId('lobby-player').nth(1).waitFor();

// The lobby: a short exchange, seen from both.
await say(ana, 'Fire’s lit. Everyone stay close tonight.');
await say(bo, 'On my way, grabbing wood first');
await say(ana, 'Ping anything that moves out there.');
await ana.getByTestId('chat-line').nth(2).waitFor();
await bo.getByTestId('chat-line').nth(2).waitFor();
await shoot(ana, 'lobby-chat-desktop');
await shoot(bo, 'lobby-chat-iphone13');

await bo.getByTestId('lobby-ready').click();
await ana.getByTestId('lobby-start').click();
for (const p of [ana, bo]) await p.getByTestId('game-hud').waitFor({ timeout: 180_000 });

// Short: a 5 min day and 1.5 min dusk before the first night.
console.log('waiting for night…');
for (const p of [ana, bo]) {
  await p.waitForFunction(
    () => document.querySelector('[data-testid="phase"]')?.getAttribute('data-phase') === 'NIGHT',
    null,
    { timeout: 10 * 60_000, polling: 1000 },
  );
}
await ana.waitForTimeout(SETTLE_MS);

// Bo marks danger off to the right, loot near on the left, and where to go straight ahead.
const { width, height } = PHONE.viewport!;
// Danger last: it has the shortest lifetime, and the 3200×1800 frame is slow to render.
await tapPing(bo, 'ping-type.loot', width * 0.3, height * 0.72);
await bo.waitForTimeout(1600); // past the ping rate limit's refill
await tapPing(bo, 'ping-type.go-here', width * 0.52, height * 0.5);
await bo.waitForTimeout(1600);
await tapPing(bo, 'ping-type.danger', width * 0.78, height * 0.56);
await bo.waitForTimeout(1600); // past the markers' entrance pulse

await shoot(ana, 'night-pings-desktop');
await shoot(bo, 'night-pings-iphone13');

// The in-game chat, open on both, over the night with the markers.
await ana.keyboard.press('Enter'); // in game, Enter opens the chat
await say(ana, 'Bo, what is that by the trees?');
await ana.keyboard.press('Enter');
await ana.getByTestId('chat-input').fill('Coming to the waypoint');
await touch(bo, 'open-chat');
await bo.getByTestId('chat-input').fill('Loot by the stump');
await shoot(ana, 'night-chat-desktop');
await shoot(bo, 'night-chat-iphone13');

// The pickers: desktop (G, numbered keys) and touch (big targets), and touch placement.
await ana.getByTestId('chat-input').press('Escape');
await ana.keyboard.press('KeyG');
await ana.getByTestId('ping-picker').waitFor();
await shoot(ana, 'night-picker-desktop');
await bo.getByTestId('chat-input').press('Escape');
await touch(bo, 'open-ping');
await bo.getByTestId('ping-picker').waitFor();
await shoot(bo, 'night-picker-iphone13');
await touch(bo, 'ping-type-ping-type.danger');
await bo.getByTestId('ping-tap-catcher').waitFor();
await shoot(bo, 'night-placing-iphone13');

await desktop.close();
await phone.close();
