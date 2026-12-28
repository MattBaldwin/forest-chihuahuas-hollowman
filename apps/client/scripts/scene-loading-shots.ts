/**
 * What the player sees between tapping Single Player and the game (#353), on an iPhone upright
 * and sideways. The screen is recorded as it is painted (Chrome's screencast), so the shots are
 * real frames: at 0, 150, 300, 400, 500 and 1500 ms after the tap, then the last loading frame,
 * the first frame with the game showing through, the middle of the melt and the game alone.
 * Those are 1× (the screencast sends CSS pixels); the steady loading screen is also taken at the
 * phone's 3×, to judge banding and type. The CPU is slowed (4×) so the load lasts long enough to see on a desktop; the pictures are of
 * the moment, not of its length. Works on any build, so the same script shows before and after.
 *
 * Build and serve the end-to-end preview first (it exposes the debug handles):
 *   VITE_DEBUG_HANDLES=true pnpm --filter @fch/client exec vite build --outDir dist-e2e
 *   pnpm --filter @fch/client exec vite preview --outDir dist-e2e --port 5373
 * then `pnpm --filter @fch/client exec tsx scripts/scene-loading-shots.ts <out dir> [base URL]`.
 */
import { link, mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { chromium, type BrowserContextOptions } from 'playwright';

const args = process.argv.slice(2).filter((a) => a !== '--');
const out = resolve(args[0] ?? 'scene-loading-shots');
const base = args[1] ?? 'http://localhost:5373';
await mkdir(out, { recursive: true });

const IPHONE_UA =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0 Mobile/15E148 Safari/604.1';
const PHONE: BrowserContextOptions = {
  deviceScaleFactor: 3,
  isMobile: true,
  hasTouch: true,
  userAgent: IPHONE_UA,
};
const DEVICES: Record<
  string,
  BrowserContextOptions & { viewport: { width: number; height: number } }
> = {
  portrait: { ...PHONE, viewport: { width: 390, height: 844 } },
  landscape: { ...PHONE, viewport: { width: 844, height: 390 } },
};
// SLOWDOWN=1 for a film of the fades at their own pace.
const SLOWDOWN = Number(process.env.SLOWDOWN ?? 4);
const AFTER_TAP_MS = [0, 150, 300, 400, 500, 1500];

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

interface Painted {
  /** Epoch ms, the browser's clock. */
  at: number;
  data: string;
}

for (const [device, options] of Object.entries(DEVICES)) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  await page.goto(base);
  await page.getByTestId('age-confirm').tap();
  await page.getByTestId('menu-single-player').waitFor();
  await page.getByTestId('loading-screen').waitFor({ state: 'detached' });
  await page.waitForTimeout(1500);
  // When the change starts and when the HUD is first drawn, on the page's own clock.
  // A string, not a function: tsx would wrap named functions in a helper the page doesn't have.
  await page.evaluate(`(() => {
    window.__marks = {};
    window.__FCH__.app.subscribe((s) => {
      if (s.loading && window.__marks.tap === undefined) window.__marks.tap = Date.now();
    });
    function watch() {
      if (document.querySelector('[data-testid="game-hud"]')) window.__marks.hud = Date.now();
      else requestAnimationFrame(watch);
    }
    requestAnimationFrame(watch);
    // When the melt starts (the game's first frame is done) and when the loading screen is gone.
    new MutationObserver(() => {
      const el = document.querySelector('[data-testid="scene-loading"]');
      if (el && el.getAttribute('data-melting') === 'true' && window.__marks.melt === undefined) {
        window.__marks.melt = Date.now();
        // The melt's class is set in a frame that may still run the game's first (long) frame
        // before it is painted: the melt is seen from the first frame after a long one, or from
        // the next frame if none comes within 3 s.
        let last = performance.now();
        const begun = last;
        requestAnimationFrame(function resume(now) {
          if (now - last > 150 || now - begun > 3000) window.__marks.resumed = Date.now();
          else {
            last = now;
            requestAnimationFrame(resume);
          }
        });
      }
      if (!el && window.__marks.melt !== undefined && window.__marks.gone === undefined)
        window.__marks.gone = Date.now();
    }).observe(document.body, { subtree: true, childList: true, attributes: true });
  })()`);
  const cdp = await context.newCDPSession(page);
  const painted: Painted[] = [];
  cdp.on('Page.screencastFrame', (frame) => {
    painted.push({ at: (frame.metadata.timestamp ?? 0) * 1000, data: frame.data });
    void cdp.send('Page.screencastFrameAck', { sessionId: frame.sessionId }).catch(() => {});
  });
  const { width, height } = options.viewport;
  await cdp.send('Page.startScreencast', {
    format: 'png',
    maxWidth: width * 3,
    maxHeight: height * 3,
    everyNthFrame: 1,
  });
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOWDOWN });
  await page.getByTestId('menu-single-player').tap();
  // The steady loading screen at the phone's own resolution (the screencast's frames are 1×).
  await page.waitForTimeout(1500);
  const shotFrom = Date.now();
  await page.screenshot({ path: join(out, `${device}-06b-loading-3x.png`) });
  const shotTo = Date.now();
  await page.getByTestId('game-hud').waitFor({ timeout: 120_000 });
  // The load is shot at a phone's pace; the melt at the normal one. Slowed, with software
  // rendering, the game first paints a few frames a second, too few to see a 370 ms melt by.
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  await page.getByTestId('scene-loading').waitFor({ state: 'detached', timeout: 120_000 });
  await page.waitForTimeout(1000);
  await cdp.send('Page.stopScreencast');
  // In the order they were painted: the screencast sometimes sends a frame after a later one, and
  // a film in the order they came then steps back and holds (#388: a fade that seemed to pop in).
  painted.sort((a, b) => a.at - b.at);
  const marks = await page.evaluate(
    () =>
      (
        window as unknown as {
          __marks: { tap: number; hud: number; melt: number; resumed: number; gone: number };
        }
      ).__marks,
  );
  const save = async (name: string, frame: Painted | undefined) => {
    if (!frame) return console.log(`${device} ${name}: no frame`);
    await writeFile(join(out, `${device}-${name}.png`), Buffer.from(frame.data, 'base64'));
    console.log(`${device} ${name}: +${Math.round(frame.at - marks.tap)} ms`);
  };
  // Frames Chrome sent while it took the 3× picture are of its own resizing, not the game's.
  const taking = painted.findIndex((f) => f.at >= shotFrom - 50);
  if (taking >= 0) {
    const after = painted.findIndex((f) => f.at > shotTo + 50);
    painted.splice(taking, (after < 0 ? painted.length : after) - taking);
  }
  const firstFrom = (at: number) => painted.find((f) => f.at >= at);
  for (const [i, ms] of AFTER_TAP_MS.entries()) {
    await save(`0${i + 1}-tap-${ms}ms`, firstFrom(marks.tap + ms));
  }
  // The game is ready when its HUD mounts, but the browser paints it only once the game's first
  // frame (a long task on a slow CPU) is done. The loading screen starts its melt on the first frame
  // after that, so the last loading frame is the last one painted before the melt starts, and the
  // first game frame the next one. (Not the frame after the HUD mounts: the pulsing mark keeps the
  // compositor painting through the long task, so frames keep coming that still show the loading
  // screen as it was.)
  const lastLoading = painted.filter((f) => f.at < marks.resumed).at(-1);
  const handover = painted.find((f) => f.at >= marks.resumed);
  const handedAt = handover?.at ?? Number.NaN;
  await save('07-last-loading', lastLoading);
  await save('08-first-game', handover);
  // The melt: three frames painted between the first game frame and the loading screen gone,
  // spread evenly; then the game alone, 100 ms after.
  const game = firstFrom(marks.gone + 100);
  const melt = painted.filter((f) => f.at > handedAt && f.at < marks.gone);
  const pick = [1, 2, 3].map((k) => melt[Math.round((k * (melt.length + 1)) / 4) - 1]);
  for (const [k, frame] of [...new Set(pick)].entries()) await save(`09${'abc'[k]}-melting`, frame);
  await save('10-game', game);
  // Each load mark the screen shows, and the first frame painted after it (#388): a mark whose
  // frame is the next mark's was never seen lit on its own.
  const loadMarks = await page.evaluate(() =>
    performance
      .getEntriesByType('mark')
      .filter((m) => m.name.startsWith('fch:game:'))
      .map((m) => ({ name: m.name.slice(9), at: performance.timeOrigin + m.startTime })),
  );
  for (const m of loadMarks) {
    const seen = firstFrom(m.at);
    if (seen)
      await writeFile(join(out, `${device}-mark-${m.name}.png`), Buffer.from(seen.data, 'base64'));
    console.log(
      `${device} mark ${m.name}: +${Math.round(m.at - marks.tap)} ms, painted ${seen ? `${Math.round(seen.at - m.at)} ms later` : 'never'}`,
    );
  }
  // FILM=1: every frame painted from the tap to the game alone, as the screen showed it 60 times a
  // second: `<device>-film/00000.png` on, each painted frame repeated for as long as it was up.
  // Make the film with `ffmpeg -framerate 60 -i <device>-film/%05d.png`. (Not an ffmpeg concat
  // list with each frame's duration: ffmpeg rounds a picture's duration to 1/25 s, and the film
  // then holds and skips frames the screen never did, #388.) `<device>-film.json`: each painted
  // frame's time from the tap (ms) and its mean brightness is measured from these.
  if (process.env.FILM && game) {
    const film = painted.filter((f) => f.at >= marks.tap - 200 && f.at <= game.at + 500);
    const dir = join(out, `${device}-film`);
    await mkdir(dir, { recursive: true });
    const start = film[0]!.at;
    let slot = 0;
    for (const [i, f] of film.entries()) {
      const first = join(dir, `${String(slot).padStart(5, '0')}.png`);
      await writeFile(first, Buffer.from(f.data, 'base64'));
      slot += 1;
      // Up until the next frame was painted (the last, half a second).
      const until = Math.round(((film[i + 1]?.at ?? f.at + 500) - start) / (1000 / 60));
      for (; slot < until; slot++)
        await link(first, join(dir, `${String(slot).padStart(5, '0')}.png`));
    }
    await writeFile(
      join(out, `${device}-film.json`),
      JSON.stringify(film.map((f) => Math.round(f.at - marks.tap))),
    );
  }
  console.log(
    `${device}: ${painted.length} frames painted, tap → HUD ${Math.round(marks.hud - marks.tap)} ms, → melt set ${Math.round(marks.melt - marks.tap)} ms, → painted ${Math.round(marks.resumed - marks.tap)} ms, → loading gone ${Math.round(marks.gone - marks.tap)} ms`,
  );
  await context.close();
}
await browser.close();
