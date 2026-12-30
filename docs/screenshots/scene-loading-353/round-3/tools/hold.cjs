// Holds the loading screen (the world worker is delayed) and films 10 s of waiting only.
const { chromium } = require('playwright');
const fs = require('fs');
const [, , out, base = 'http://127.0.0.1:5510', secs = '10'] = process.argv;
(async () => {
  const browser = await chromium.launch({
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  for (const [name, vp] of [
    ['up', { width: 390, height: 844 }],
    ['side', { width: 844, height: 390 }],
  ]) {
    const ctx = await browser.newContext({
      viewport: vp,
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 1,
    });
    const page = await ctx.newPage();
    let hold = false;
    await page.route('**/*', async (r) => {
      const u = r.request().url();
      if (hold && !/forest-(portrait|landscape)|\.css|\.woff2?|picture/.test(u))
        await new Promise((ok) => setTimeout(ok, 120000));
      await r.continue().catch(() => {});
    });
    await page.goto(base);
    const gate = page.getByTestId('age-confirm');
    await gate.or(page.getByTestId('menu-single-player')).first().waitFor({ timeout: 120000 });
    if (await gate.isVisible()) await gate.click();
    await page.getByTestId('menu-single-player').waitFor();
    await page.waitForTimeout(1500);
    hold = true;
    await page.getByTestId('menu-single-player').tap();
    await page.getByTestId('scene-loading-light').first().waitFor({ timeout: 60000 });
    await page.waitForTimeout(2500);
    const geo = await page.evaluate(() => ({
      lights: [...document.querySelectorAll('[data-testid="scene-loading-light"]')].map((e) => {
        const r = e.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width };
      }),
      stars: [...document.querySelectorAll('[class*="star"]')].map((e) => {
        const r = e.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2, w: r.width };
      }),
      mist: (() => {
        const e = document.querySelector('[class*="mist"]');
        if (!e) return null;
        const r = e.getBoundingClientRect();
        return { x: r.x, y: r.y, w: r.width, h: r.height };
      })(),
    }));
    fs.mkdirSync(`${out}/${name}`, { recursive: true });
    fs.writeFileSync(`${out}/${name}.json`, JSON.stringify(geo));
    const cdp = await ctx.newCDPSession(page);
    let n = 0;
    const times = [];
    cdp.on('Page.screencastFrame', (f) => {
      const at = f.metadata.timestamp;
      times.push(at);
      fs.writeFileSync(
        `${out}/${name}/${String(n++).padStart(5, '0')}.png`,
        Buffer.from(f.data, 'base64'),
      );
      cdp.send('Page.screencastFrameAck', { sessionId: f.sessionId }).catch(() => {});
    });
    await cdp.send('Page.startScreencast', {
      format: 'png',
      maxWidth: vp.width,
      maxHeight: vp.height,
      everyNthFrame: 1,
    });
    await page.waitForTimeout(Number(secs) * 1000);
    await cdp.send('Page.stopScreencast');
    fs.writeFileSync(`${out}/${name}-times.json`, JSON.stringify(times));
    console.log(
      name,
      n,
      'frames',
      geo.lights.length,
      'lights',
      geo.stars.length,
      'stars',
      'still loading:',
      await page.getByTestId('scene-loading').count(),
    );
    await ctx.close();
  }
  await browser.close();
})();
