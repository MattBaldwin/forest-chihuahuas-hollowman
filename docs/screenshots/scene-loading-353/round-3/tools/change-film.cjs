// The change at its real pace (#388 round 2, 3): animations stepped by hand, 30 frames a second.
const { chromium } = require('playwright');
const fs = require('fs');
const { execFileSync } = require('child_process');
const [, , out, base = 'http://127.0.0.1:5510'] = process.argv;
const FPS = 30;
(async () => {
  const browser = await chromium.launch({
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  for (const [name, vp] of [
    ['portrait', { width: 390, height: 844 }],
    ['landscape', { width: 844, height: 390 }],
  ]) {
    const ctx = await browser.newContext({
      viewport: vp,
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 2,
    });
    const page = await ctx.newPage();
    await page.goto(base);
    const gate = page.getByTestId('age-confirm');
    await gate.or(page.getByTestId('menu-single-player')).first().waitFor({ timeout: 120000 });
    if (await gate.isVisible()) await gate.click();
    await page.getByTestId('menu-single-player').waitFor();
    await page.waitForTimeout(1500);
    await page.evaluate(() => {
      const w = window;
      w.__film = { anims: [], base: new Map(), timers: [], on: false };
      const realSet = w.setTimeout.bind(w);
      w.setTimeout = (fn, ms, ...a) => {
        if (w.__film.on && ms >= 300 && ms <= 4000) {
          w.__film.timers.push(fn);
          return -1;
        }
        return realSet(fn, ms, ...a);
      };
      new MutationObserver(() => {
        const el = document.querySelector('[data-testid="scene-loading"]');
        if (w.__film.on || !el || el.getAttribute('data-melting') !== 'true') return;
        w.__film.on = true;
        w.__FCH_HOLD__ = true;
        for (const a of document.getAnimations()) {
          a.pause();
          if (a.currentTime === null) a.currentTime = 0;
          w.__film.anims.push(a);
          w.__film.base.set(a, a.currentTime);
        }
      }).observe(document.body, { subtree: true, attributes: true, childList: true });
    });
    await page.getByTestId('menu-single-player').tap();
    await page.waitForFunction(() => window.__film.on, null, { timeout: 180000, polling: 50 });
    await page.waitForTimeout(1500); // the game's frame under it settles
    const dir = `${out}/${name}`;
    fs.mkdirSync(dir, { recursive: true });
    const total = await page.evaluate(() =>
      Math.max(
        // The change's own animations: not the window's event, which ends long after.
        ...window.__film.anims
          .filter((a) => /melt-out|mist-pass|lights-gone/.test(a.animationName))
          .map((a) => {
            const t = a.effect.getComputedTiming();
            return Number.isFinite(t.endTime) ? t.endTime : 0;
          }),
      ),
    );
    const n = Math.ceil(((total + 300) * FPS) / 1000);
    for (let i = 0; i <= n; i++) {
      const t = (i * 1000) / FPS;
      await page.evaluate((t) => {
        for (const a of window.__film.anims) a.currentTime = window.__film.base.get(a) + t;
      }, t);
      await page.evaluate(
        () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
      );
      await page.screenshot({ path: `${dir}/${String(i).padStart(4, '0')}.png` });
    }
    console.log(name, 'melt', Math.round(total), 'ms,', n + 1, 'frames');
    execFileSync('ffmpeg', [
      '-y',
      '-loglevel',
      'error',
      '-framerate',
      String(FPS),
      '-i',
      `${dir}/%04d.png`,
      '-c:v',
      'libvpx-vp9',
      '-b:v',
      '0',
      '-crf',
      '32',
      '-pix_fmt',
      'yuv420p',
      `${out}/${name === 'portrait' ? 'upright' : 'sideways'}-change-real-pace.webm`,
    ]);
    await ctx.close();
  }
  await browser.close();
})();
