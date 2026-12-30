// The held loading screen at the phone's own pixel ratio, 3 (#388): the load stalled after the
// tap (as in hold.cjs), one still each way up after the screen has settled.
const { chromium } = require('playwright');
const [, , out, base = 'http://127.0.0.1:5510', settle = '2500'] = process.argv;
(async () => {
  const browser = await chromium.launch({
    args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  });
  for (const [name, vp] of [
    ['upright', { width: 390, height: 844 }],
    ['sideways', { width: 844, height: 390 }],
  ]) {
    const ctx = await browser.newContext({
      viewport: vp,
      isMobile: true,
      hasTouch: true,
      deviceScaleFactor: 3,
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
    await page.waitForTimeout(Number(settle));
    await page.screenshot({ path: `${out}/${name}-held-3x.png` });
    console.log(name, 'still loading:', await page.getByTestId('scene-loading').count());
    await ctx.close();
  }
  await browser.close();
})();
