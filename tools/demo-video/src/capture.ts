/**
 * Offline frame capture for the demo video (#132). Every frame is produced on a fixed 1/30 s
 * step and saved as an image; nothing is recorded in real time, so the video is smooth no
 * matter how slowly this machine renders (cloud containers render WebGL on the CPU).
 *
 * - Look-dev segments: the in-page demo director (`/lookdev?demo=1`) advances the scene one
 *   frame per `__demo.goto(frame)`.
 * - Builder and lobby segments: the real app, with Playwright's fake clock installed, so its
 *   render loop and timers advance exactly 1/30 s per frame.
 */
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import type { Browser, BrowserContext, Page } from 'playwright';
import {
  BUILDER,
  DEMO_FPS,
  LOBBY,
  type LobbyActor,
  SEGMENTS,
} from '../../../apps/client/src/lookdev/demo/timeline';
import { envelope } from '../../../apps/client/src/lookdev/demo/tracks';

const FRAME_MS = 1000 / DEMO_FPS;
/** JPEG quality of captured frames (they are re-encoded to H.264 afterwards). */
const JPEG_QUALITY = 93;

export const frameName = (frame: number) => `${String(frame).padStart(5, '0')}.jpg`;

export interface Viewport {
  width: number;
  height: number;
  /** CSS-to-device pixel ratio: the UI segments render a smaller layout scaled up. */
  deviceScaleFactor?: number;
}

/** Frame indices [first, last) of a time window. */
export function frameRange(start: number, end: number): number[] {
  const out: number[] = [];
  for (let f = Math.round(start * DEMO_FPS); f < Math.round(end * DEMO_FPS); f++) out.push(f);
  return out;
}

function progress(label: string, done: number, total: number, started: number) {
  if (done % 30 !== 0 && done !== total) return;
  const s = (Date.now() - started) / 1000;
  const eta = done > 0 ? ((total - done) * s) / done : 0;
  console.log(
    `  ${label}: ${done}/${total} frames, ${s.toFixed(0)} s (about ${eta.toFixed(0)} s left)`,
  );
}

/**
 * Capture `frames` (in increasing order) from the look-dev demo director. Frames already on
 * disk are skipped, so an interrupted capture resumes where it stopped.
 */
export async function captureLookdev(
  browser: Browser,
  base: string,
  dir: string,
  frames: readonly number[],
  viewport: Viewport,
  opts: { vertical?: boolean; name?: (frame: number) => string } = {},
): Promise<void> {
  await mkdir(dir, { recursive: true });
  const name = opts.name ?? frameName;
  const todo = frames.filter((f) => !existsSync(join(dir, name(f))));
  if (todo.length === 0) return;
  const page = await browser.newPage({ viewport });
  page.on('pageerror', (e) => console.error(`lookdev page error: ${e.message}`));
  await page.goto(`${base}/lookdev?demo=1&quality=medium${opts.vertical ? '&vertical=1' : ''}`);
  await page.waitForFunction(
    () => (globalThis as { __demo?: { ready: boolean } }).__demo?.ready,
    null,
    {
      timeout: 180_000,
    },
  );
  const started = Date.now();
  for (const [i, f] of todo.entries()) {
    await page.evaluate((frame) => {
      (globalThis as unknown as { __demo: { goto(f: number): void } }).__demo.goto(frame);
    }, f);
    await page.screenshot({ path: join(dir, name(f)), type: 'jpeg', quality: JPEG_QUALITY });
    progress('look-dev', i + 1, todo.length, started);
  }
  await page.close();
}

/** A black fade layer and a caption line, injected into an app page for the UI segments. */
async function injectOverlay(page: Page): Promise<void> {
  await page.evaluate(() => {
    if (document.getElementById('demo-fade')) return;
    const fade = document.createElement('div');
    fade.id = 'demo-fade';
    Object.assign(fade.style, {
      position: 'fixed',
      inset: '0',
      background: '#000',
      zIndex: '100000',
      pointerEvents: 'none',
      opacity: '0',
    });
    const caption = document.createElement('div');
    caption.id = 'demo-caption';
    Object.assign(caption.style, {
      position: 'fixed',
      left: '50%',
      bottom: '9%',
      transform: 'translateX(-50%)',
      zIndex: '99999',
      pointerEvents: 'none',
      font: '600 20px var(--font-ui)',
      color: '#e4e8ea',
      background: 'rgb(9 12 16 / 88%)',
      border: '1px solid #8a99a6',
      borderRadius: '6px',
      padding: '9px 18px',
      opacity: '0',
      whiteSpace: 'nowrap',
    });
    document.body.append(fade, caption);
  });
}

async function setOverlay(page: Page, fade: number, caption: string | null): Promise<void> {
  await page.evaluate(
    ([f, c]) => {
      const fadeEl = document.getElementById('demo-fade')!;
      const capEl = document.getElementById('demo-caption')!;
      fadeEl.style.opacity = String(f);
      capEl.style.opacity = c ? '1' : '0';
      if (c) capEl.textContent = c;
    },
    [fade, caption] as const,
  );
}

/** Advance a page's fake clock in small steps until `ready()` holds (not captured). */
async function settle(page: Page, ready: () => Promise<boolean>, what: string): Promise<void> {
  for (let i = 0; i < 400; i++) {
    if (await ready()) return;
    await page.clock.runFor(50);
    await page.waitForTimeout(25);
  }
  throw new Error(`demo capture: timed out waiting for ${what}`);
}

async function shoot(page: Page, dir: string, frame: number): Promise<void> {
  await page.clock.runFor(FRAME_MS);
  await page.screenshot({
    path: join(dir, frameName(frame)),
    type: 'jpeg',
    quality: JPEG_QUALITY,
    animations: 'disabled',
    caret: 'hide',
  });
}

/** Open the app, wait for the menu, and let it load in real time before the clock is faked. */
async function openApp(context: BrowserContext, base: string, path = '/'): Promise<Page> {
  const page = await context.newPage();
  page.on('pageerror', (e) => console.error(`app page error: ${e.message}`));
  await page.goto(`${base}${path}`);
  // A fresh browser shows the 18+ content warning first (#93): confirm it like a player would.
  await page.getByTestId('age-confirm').click({ timeout: 120_000 });
  await page.getByTestId('main-menu').waitFor({ timeout: 120_000 });
  return page;
}

/** The character builder montage: click through presets from teen to elderly. */
export async function captureBuilder(
  browser: Browser,
  base: string,
  dir: string,
  viewport: Viewport,
): Promise<void> {
  await mkdir(dir, { recursive: true });
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    deviceScaleFactor: viewport.deviceScaleFactor ?? 1,
  });
  const page = await openApp(context, base);
  await page.getByTestId('display-name').fill('Ana');
  await page.getByTestId('menu-character').click();
  await page.getByTestId('builder').waitFor();
  await page.locator(`[data-preset="${BUILDER.presets[0].id}"]`).click();
  // Let the preview character load (real time), then take over the clock.
  await page.waitForTimeout(4000);
  await page.clock.install();
  await injectOverlay(page);
  const frames = frameRange(BUILDER.start, BUILDER.end);
  const pending = [...BUILDER.presets];
  const started = Date.now();
  for (const [i, f] of frames.entries()) {
    const t = f / DEMO_FPS;
    while (pending.length > 0 && pending[0]!.at <= t) {
      const preset = pending.shift()!;
      await page.locator(`[data-preset="${preset.id}"]`).click();
      await settle(
        page,
        async () =>
          (await page.locator(`[data-preset="${preset.id}"]`).getAttribute('aria-pressed')) ===
          'true',
        `preset ${preset.id}`,
      );
    }
    const fade = 1 - envelope(t, BUILDER.start, BUILDER.end, BUILDER.fadeIn, BUILDER.fadeOut);
    await setOverlay(page, fade, null);
    await shoot(page, dir, f);
    progress('builder', i + 1, frames.length, started);
  }
  await context.close();
}

/** The lobby: Ana hosts; Bo joins by the share link and Cy by the code; they ready up. */
export async function captureLobby(
  browser: Browser,
  base: string,
  dir: string,
  viewport: Viewport,
): Promise<void> {
  await mkdir(dir, { recursive: true });
  const pages = new Map<LobbyActor, Page>();
  const contexts: BrowserContext[] = [];
  const newContext = async () => {
    const c = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      deviceScaleFactor: viewport.deviceScaleFactor ?? 1,
    });
    await c.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: base });
    contexts.push(c);
    return c;
  };

  const host = await openApp(await newContext(), base);
  await host.getByTestId('display-name').fill(LOBBY.host);
  await host.getByTestId('menu-host').click();
  const code = (await host.getByTestId('lobby-code').textContent({ timeout: 60_000 }))!.trim();
  if (!/^[A-Z0-9]{6}$/.test(code)) throw new Error(`demo capture: bad game code "${code}"`);
  await host.clock.install();
  await injectOverlay(host);
  pages.set(LOBBY.host, host);

  let shown: Page = host;
  let caption: string | null = null;
  const playerCount = (p: Page) => p.getByTestId('lobby-player').count();
  const readyCount = (p: Page) =>
    p.locator('[data-testid="lobby-player"][data-ready="true"]').count();
  /** Keep the shown page's fake clock moving while another page acts. */
  const settleShown = (ready: () => Promise<boolean>, what: string) => settle(shown, ready, what);

  const pending = [...LOBBY.steps];
  const frames = frameRange(LOBBY.start, LOBBY.end);
  const started = Date.now();
  for (const [i, f] of frames.entries()) {
    const t = f / DEMO_FPS;
    while (pending.length > 0 && pending[0]!.at <= t) {
      const step = pending.shift()!;
      const page = pages.get(step.actor);
      switch (step.do) {
        case 'show':
          shown = page!;
          break;
        case 'copy-link': {
          await page!.getByTestId('copy-link').click();
          await settle(
            page!,
            async () => (await page!.getByTestId('copy-link').textContent()) === 'Copied',
            'copy',
          );
          const link = await page!.evaluate(() => navigator.clipboard.readText());
          caption = `${LOBBY.linkCaption.prefix}   ${link}`;
          break;
        }
        case 'open-link': {
          const p = await openApp(await newContext(), base, `/join/${code}`);
          await p.getByTestId('display-name').fill(step.actor);
          await p.getByTestId('join-code-input').waitFor();
          await p.clock.install();
          await injectOverlay(p);
          pages.set(step.actor, p);
          break;
        }
        case 'join': {
          const before = await playerCount(host);
          await page!.getByTestId('join-submit').click();
          await settle(
            page!,
            () => page!.getByTestId('lobby-code').isVisible(),
            `${step.actor} lobby`,
          );
          await settle(
            host,
            async () => (await playerCount(host)) > before,
            `${step.actor} in host lobby`,
          );
          if (shown !== host && shown !== page) await settleShown(async () => true, 'shown page');
          break;
        }
        case 'ready': {
          const before = await readyCount(host);
          await page!.getByTestId('lobby-ready').click();
          await settle(host, async () => (await readyCount(host)) > before, `${step.actor} ready`);
          break;
        }
      }
    }
    const cap = t >= LOBBY.linkCaption.start && t < LOBBY.linkCaption.end ? caption : null;
    const fade = 1 - envelope(t, LOBBY.start, LOBBY.end, LOBBY.fadeIn, LOBBY.fadeOut);
    await setOverlay(shown, fade, shown === host ? cap : null);
    await shoot(shown, dir, f);
    progress('lobby', i + 1, frames.length, started);
  }
  for (const c of contexts) await c.close();
}

/** Which segments are rendered by the look-dev director, as frame indices. */
export function lookdevFrames(): number[] {
  return SEGMENTS.filter((s) => s.kind === 'lookdev').flatMap((s) => frameRange(s.start, s.end));
}
