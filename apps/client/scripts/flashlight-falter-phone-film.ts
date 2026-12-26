/**
 * A phone recording of a failing flashlight (#380): the owner-view iPhone held sideways, with the
 * real touch HUD, playing Test starts → Failing flashlight in real time from the default follow
 * camera, walking into the trees, until a few seconds after the light dies. Unlike the look-dev
 * film (`flashlight-falter-clip.ts`) this is the game itself, so a software renderer's frame rate
 * shows in it; judge the falter's timing, not the smoothness. `REDUCED=1` records with reduced
 * motion on.
 *
 * Build and serve the end-to-end preview first (see `owner-view-shots.ts`), then
 * `pnpm --filter @fch/client exec tsx scripts/flashlight-falter-phone-film.ts <out.mp4> [base URL]`.
 * Needs ffmpeg on the PATH (or `FFMPEG`).
 */
import { execFileSync } from 'node:child_process';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { chromium, type Page } from 'playwright';

const IOS_WEBGL = new URL('../../../tests/e2e/support/ios-webgl.ts', import.meta.url).href;
const { IOS_FLOAT_FILTERING_SCRIPT } = (await import(IOS_WEBGL)) as {
  IOS_FLOAT_FILTERING_SCRIPT: string;
};
const args = process.argv.slice(2).filter((a) => a !== '--');
const reduced = process.env.REDUCED === '1';
const out = resolve(args[0] ?? `flashlight-falter-phone${reduced ? '-reduced' : ''}.mp4`);
const base = args[1] ?? 'http://localhost:5373';
const videoDir = join(dirname(out), `.phone-film${reduced ? '-reduced' : ''}`); // frames
await rm(videoDir, { recursive: true, force: true });
await mkdir(videoDir, { recursive: true });

const VIEWPORT = { width: 844, height: 390 };
const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const context = await browser.newContext({
  viewport: VIEWPORT,
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  userAgent:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1',
  reducedMotion: reduced ? 'reduce' : 'no-preference',
});
await context.addInitScript('window.__name = (f) => f; window.__FCH_FORCE_WARMUP__ = true;');
await context.addInitScript(IOS_FLOAT_FILTERING_SCRIPT);
const page = await context.newPage();
page.on('pageerror', (e) => console.error(e.message));
await page.goto(`${base}/?quality=medium&dynres=0`);
await page.getByTestId('age-confirm').click();
await page.getByTestId('display-name').fill('Ana');
await page.getByTestId('menu-test-starts').click();
await page.getByTestId('test-start-failing-flashlight').click();
await page.getByTestId('game-hud').waitFor({ timeout: 240_000 });
await page.getByTestId('loading-screen').waitFor({ state: 'hidden', timeout: 240_000 });
const startedAt = Date.now();

// Record what the page paints, at device pixels, each frame with its time (a CDP screencast).
const cdp = await context.newCDPSession(page);
const shots: { file: string; at: number }[] = [];
const writes: Promise<void>[] = [];
cdp.on('Page.screencastFrame', (f) => {
  const file = join(videoDir, `${String(shots.length).padStart(5, '0')}.jpg`);
  shots.push({ file, at: f.metadata.timestamp ?? Date.now() / 1000 });
  writes.push(writeFile(file, Buffer.from(f.data, 'base64')));
  void cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId });
});
await cdp.send('Page.startScreencast', {
  format: 'jpeg',
  quality: 92,
  maxWidth: VIEWPORT.width * 2,
  maxHeight: VIEWPORT.height * 2,
  everyNthFrame: 1,
});

const lightOn = (p: Page): Promise<boolean> =>
  p.evaluate(() => {
    const s = (
      window as unknown as {
        __FCH_SESSION__: {
          welcome?: { entityId: number };
          mirror: { get(id: number): { player?: { light?: { on: boolean } } } | undefined };
        };
      }
    ).__FCH_SESSION__;
    const id = s.welcome?.entityId;
    return id !== undefined && s.mirror.get(id)?.player?.light?.on === true;
  });

/** Hold the on-screen stick a little forward, as a careful walk (real touch events). */
const box = await page.getByTestId('touch-stick').boundingBox();
if (!box) throw new Error('no touch stick: the touch HUD is not showing');
const cx = box.x + box.width / 2;
const cy = box.y + box.height / 2;
const at = (x: number, y: number) => [{ x, y, id: 1, radiusX: 8, radiusY: 8, force: 1 }];
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(cx, cy) });
await cdp.send('Input.dispatchTouchEvent', {
  type: 'touchMove',
  touchPoints: at(cx, cy - box.height * 0.22),
});
// Walk until the light is out (75 s of charge at the start), then hold still in the dark.
while ((await lightOn(page)) && Date.now() - startedAt < 120_000) await page.waitForTimeout(500);
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
await page.waitForTimeout(4_000);
await cdp.send('Page.stopScreencast');
await Promise.all(writes);
await context.close();
await browser.close();
// Each frame lasts until the next one was painted (the last for a tenth of a second).
const list = shots
  .map((s, i) => {
    const next = shots[i + 1]?.at ?? s.at + 0.1;
    return `file '${s.file}'\nduration ${Math.max(0.001, next - s.at).toFixed(4)}`;
  })
  .join('\n');
const listFile = join(videoDir, 'frames.txt');
await writeFile(listFile, `${list}\nfile '${shots.at(-1)!.file}'\n`);
console.log(`${shots.length} frames over ${(shots.at(-1)!.at - shots[0]!.at).toFixed(1)} s`);
execFileSync(
  process.env.FFMPEG ?? 'ffmpeg',
  [
    '-y',
    '-f',
    'concat',
    '-safe',
    '0',
    '-i',
    listFile,
    '-r',
    '30',
    '-c:v',
    'libx264',
    '-pix_fmt',
    'yuv420p',
    '-crf',
    '22',
    '-preset',
    'slow',
    '-movflags',
    '+faststart',
    out,
  ],
  { stdio: 'inherit' },
);
await rm(videoDir, { recursive: true, force: true });
console.log(`wrote ${out}`);
