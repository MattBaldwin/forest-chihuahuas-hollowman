/**
 * Capture the Hollowman in chat (#230) into docs/screenshots/hollowman-chat/: a real two-player
 * game, Ana on a desktop (1600×900 at deviceScaleFactor 2) and Bo on an iPhone 13 (landscape).
 * The lobby with "The Hollowman listens", then the in-game chat open on both as he goes from an
 * ordinary-looking player to the flicker of his slipping stage, then to his reveal.
 *
 * Needs a game server running the rehearsal arc on fallback lines (free, no API calls), and a
 * client build pointing at it:
 *   PORT=2667 ALLOWED_ORIGINS=http://localhost:5273 HOLLOWMAN_ARC=infiltrator-arc.rehearsal \
 *     HOLLOWMAN_VOICE=fallback node apps/server/dist/main.js
 *   VITE_SERVER_URL=http://localhost:2667 vite build --outDir dist-e2e && vite preview --outDir dist-e2e --port 5273
 * then `pnpm --filter @fch/client hollowman:shots -- http://localhost:5273`.
 */
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, devices, type Browser, type BrowserContextOptions, type Page } from 'playwright';

const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:5273';
const out = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../docs/screenshots/hollowman-chat',
);
await mkdir(out, { recursive: true });

const args = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
const DESKTOP: BrowserContextOptions = {
  viewport: { width: 1600, height: 900 },
  deviceScaleFactor: 2,
};
const PHONE: BrowserContextOptions = devices['iPhone 13 landscape']!;

async function player(browser: Browser, name: string, ctx: BrowserContextOptions, path = '/') {
  const page = await (await browser.newContext(ctx)).newPage();
  page.on('pageerror', (e) => console.error(`${name}: ${e.stack ?? e.message}`));
  await page.goto(`${base}${path}?quality=medium&dynres=0`);
  await page.getByTestId('age-confirm').click();
  await page.getByTestId('display-name').fill(name);
  return page;
}

async function shoot(page: Page, name: string): Promise<void> {
  await page.screenshot({ path: join(out, `${name}.png`), timeout: 300_000 });
  console.log(`wrote ${name}.png`);
}

/** In game: open the chat, type, send (it closes again). */
async function say(page: Page, text: string): Promise<void> {
  await page.keyboard.press('Enter');
  await page.getByTestId('chat-input').fill(text);
  await page.getByTestId('chat-input').press('Enter');
  await page.waitForTimeout(2200); // past the chat rate limit, and his reply
}

/** The look of each line Ana's chat shows from someone not in the game. */
function hisLines(page: Page) {
  return page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('[data-testid="chat-line"]'))
      .filter((li) => !['Ana', 'Bo'].includes(li.children[0]?.textContent ?? ''))
      .map((li) => `${li.getAttribute('data-name-effect') ?? 'NONE'}|${li.textContent ?? ''}`),
  );
}

async function openChat(page: Page, touch: boolean): Promise<void> {
  if (touch) {
    const box = (await page.getByTestId('open-chat').boundingBox())!;
    await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height / 2);
  } else {
    await page.keyboard.press('Enter');
  }
  await page.getByTestId('chat-input').waitFor();
  await page.evaluate(() => {
    for (const log of document.querySelectorAll('[data-testid="chat-log"]'))
      log.scrollTop = log.scrollHeight;
  });
}

const desktop = await chromium.launch({ args });
const phone = await chromium.launch({ args });
const ana = await player(desktop, 'Ana', DESKTOP);
await ana.getByTestId('menu-host').click();
const code = (await ana.getByTestId('lobby-code').textContent())!.trim();
const bo = await player(phone, 'Bo', PHONE, `/join/${code}`);
await bo.getByTestId('join-submit').click();
await ana.getByTestId('lobby-player').nth(1).waitFor();
await shoot(ana, 'lobby-toggle-desktop');
// The lobby scrolls on a phone in landscape: bring the toggle and its whole notice into view.
await bo.getByTestId('hollowman-notice').evaluate((n) => n.scrollIntoView({ block: 'center' }));
const notice = (await bo.getByTestId('hollowman-notice').boundingBox())!;
if (notice.y < 0 || notice.y + notice.height > PHONE.viewport!.height)
  throw new Error('the Hollowman notice is not fully in view');
await shoot(bo, 'lobby-toggle-iphone13');

await bo.getByTestId('lobby-ready').click();
await ana.getByTestId('lobby-start').click();
for (const p of [ana, bo]) await p.getByTestId('game-hud').waitFor({ timeout: 180_000 });

const script = [
  'who are you? didnt see you join',
  'grabbing wood by the creek',
  'fire is getting low',
  'how did you know that',
  'the dogs are growling at the trees',
  'this is getting creepy',
  'stay in the light everyone',
  'what do you want',
  'nobody go out alone',
  'keep the fire going',
];
let i = 0;
/** Ana keeps talking (he answers players) until Bo's chat shows what the shot needs. */
// The in-game log only shows recent lines while the chat is closed, so collect what it shows.
const seen = new Set<string>();
async function effects(): Promise<string[]> {
  for (const line of await hisLines(ana)) seen.add(line);
  return [...seen].map((l) => l.split('|')[0]!);
}
async function until(want: (effects: string[]) => boolean): Promise<void> {
  const deadline = Date.now() + 300_000;
  while (!want(await effects())) {
    if (Date.now() > deadline) throw new Error('the Hollowman never got there');
    await say(ana, script[i++ % script.length]!);
    await ana.waitForTimeout(3000);
  }
}

await until((e) => e.filter((x) => x === 'NONE').length >= 3);
await openChat(ana, false);
await openChat(bo, true);
await shoot(ana, 'disguised-desktop');
await shoot(bo, 'disguised-iphone13');
await ana.getByTestId('chat-input').press('Escape');
await bo.getByTestId('chat-input').press('Escape');

await until((e) => e.includes('FLICKER'));
await openChat(ana, false);
await openChat(bo, true);
await shoot(ana, 'slipping-desktop');
await shoot(bo, 'slipping-iphone13');
await ana.getByTestId('chat-input').press('Escape');
await bo.getByTestId('chat-input').press('Escape');

await until((e) => e.filter((x) => x === 'REVEALED').length >= 2);
await openChat(ana, false);
await openChat(bo, true);
await shoot(ana, 'revealed-desktop');
await shoot(bo, 'revealed-iphone13');

await desktop.close();
await phone.close();
