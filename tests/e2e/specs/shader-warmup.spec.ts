import { MAX_PLAYERS } from '@fch/protocol';
import { expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, resetDiagnostics } from '../support/diagnostics';
import { openPlayer } from '../support/players';
import { lockPointer } from '../support/pointer-lock';

/** Players' browsers opened by the test, closed after it: a page left rendering slows later specs. */
const opened: Page[] = [];
test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => {
  await dumpDiagnostics(testInfo); // before closing: a failure prints what each browser was doing
  await Promise.all(opened.splice(0).map((page) => page.context().close()));
});

interface ShaderHandle {
  warmUp: { programs: number; compiled: number; ms: number } | null;
  programs(): number;
}

const programs = (page: Page) =>
  page.evaluate(() =>
    (window as unknown as { __FCH_SHADERS__: ShaderHandle }).__FCH_SHADERS__.programs(),
  );

/**
 * #157: the game compiles its shaders behind the loading screen, so play never stalls on a
 * compile. After loading, the shader program count must not grow during the first 10 s of play:
 * walking and sprinting (the forest's LOD layers and impostors swap in), aiming (camera zoom) and
 * turning. With the full crowd of scripted players (`?bots=`, #261: none unless asked), so their
 * figures and flashlight beams are covered too.
 */
// Also with the look trial (#353): in single player it leaves the other players' bodies out of
// the warm-up unless bots or the sparring ground bring some.
for (const [look, extra] of [
  ['', ''],
  [', with the look trial', '&look=trial'],
] as const)
  test(`no shader compiles during the first 10 s of play${look}`, async ({ browser }) => {
    test.setTimeout(120_000);
    const page = await openPlayer(browser, 'Warm', `/?bots=${MAX_PLAYERS - 1}${extra}`);
    opened.push(page);
    // CI renders on SwiftShader, where the game skips the warm-up; this test checks the warm-up.
    await page.evaluate(() => Object.assign(window, { __FCH_FORCE_WARMUP__: true }));
    await page.getByTestId('menu-single-player').click();
    await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 60_000 });
    await page.waitForFunction(() => '__FCH_SHADERS__' in window, null, { timeout: 60_000 });
    const warm = await page.evaluate(
      () => (window as unknown as { __FCH_SHADERS__: ShaderHandle }).__FCH_SHADERS__.warmUp,
    );
    if (!warm) throw new Error('the warm-up did not run');
    expect(warm.compiled).toBeGreaterThan(0);
    // The first frames after loading (the forest's instance lists fill on the first frame).
    await page.evaluate(
      () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))),
    );
    const start = await programs(page);
    // Nothing compiled between the end of the warm-up and here (the first frames of play: the
    // forest's instance lists, impostors and ground cover fill on the first frame).
    expect(start).toBe(warm.programs);

    const canvas = page.locator('canvas').first();
    await lockPointer(page, { x: 0.5, y: 0.5 });
    const box = (await canvas.boundingBox())!;
    const deadline = Date.now() + 10_000;
    await page.keyboard.down('KeyW');
    let i = 0;
    while (Date.now() < deadline) {
      if (i % 4 === 0) await page.keyboard.down('ShiftLeft');
      if (i % 4 === 2) await page.keyboard.up('ShiftLeft');
      if (i % 3 === 0) await page.mouse.down({ button: 'right' });
      if (i % 3 === 2) await page.mouse.up({ button: 'right' });
      await page.mouse.move(box.x + box.width / 2 + ((i * 97) % 300) - 150, box.y + box.height / 2);
      await page.waitForTimeout(500);
      i++;
    }
    await page.keyboard.up('KeyW');
    await page.keyboard.up('ShiftLeft');

    console.info(
      `[shaders] warm-up compiled ${warm.compiled} programs in ${warm.ms.toFixed(0)} ms; ` +
        `${start} after loading, ${await programs(page)} after 10 s of play`,
    );
    expect(await programs(page)).toBe(start);
  });

/**
 * Enemies who stand over a fallen player fade (#372), and teammates in the way do (#40). In single
 * player with the look trial nobody else's body is in the warm-up, so the first enemy to fade
 * linked its see-through program in play, just as the player went down.
 */
for (const [who, extra] of [
  ['an enemy alone with the player', '?spawn=enemy.practice-hollowed'],
  [
    'an enemy alone with the player, with the look trial',
    '?spawn=enemy.practice-hollowed&look=trial',
  ],
  ['scripted players, with the look trial', `?bots=${MAX_PLAYERS - 1}&look=trial`],
] as const)
  test(`no shader compiles as somebody fades: ${who}`, async ({ browser }) => {
    test.setTimeout(120_000);
    const page = await openPlayer(browser, 'Fade', `/${extra}`);
    opened.push(page);
    await page.evaluate(() => Object.assign(window, { __FCH_FORCE_WARMUP__: true }));
    await page.getByTestId('menu-single-player').click();
    await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 60_000 });
    await page.waitForFunction(() => '__FCH_SHADERS__' in window, null, { timeout: 60_000 });
    const frames = (n: number) =>
      page.evaluate(async (count) => {
        for (let i = 0; i < count; i++) await new Promise((r) => requestAnimationFrame(r));
      }, n);
    // Whoever spawned with the player is drawn.
    await frames(10);
    const start = await programs(page);
    const faded = await page.evaluate(() => {
      const w = window as unknown as {
        __FCH_SESSION__: {
          welcome: { entityId: number };
          mirror: { all(): Iterable<[number, { combat?: unknown }]> };
        };
        __FCH_COMBAT__: { fade(id: number, to: number): void; opacity(id: number): number | null };
      };
      const others = [...w.__FCH_SESSION__.mirror.all()].filter(
        ([id, e]) => e.combat && id !== w.__FCH_SESSION__.welcome.entityId,
      );
      for (const [id] of others) w.__FCH_COMBAT__.fade(id, 0.4);
      return others.map(([id]) => w.__FCH_COMBAT__.opacity(id));
    });
    expect(faded.length).toBeGreaterThan(0);
    // (Scripted players walk about: one who comes near the lens is fainter still.)
    for (const o of faded) {
      expect(o).toBeGreaterThan(0);
      expect(o).toBeLessThan(0.405);
    }
    await frames(10);
    expect(await programs(page), 'after the fade').toBe(start);
  });

/**
 * The first enemy in view links nothing (build 5). In single player with the look on nobody else's
 * body is in the warm-up, and the combat stack readies the first enemy in view to fade
 * (`readyToFade`): on the new bodies (#326) that once linked 24 programs right as a fight began,
 * 21 of them for the old body nobody draws.
 */
for (const quality of ['low', 'medium'] as const)
  test(`no shader compiles when the first enemy comes into view: single player, ${quality}`, async ({
    browser,
  }) => {
    test.setTimeout(120_000);
    const page = await openPlayer(
      browser,
      'Foe',
      `/?quality=${quality}&spawn=enemy.practice-hollowed`,
    );
    opened.push(page);
    await page.evaluate(() => Object.assign(window, { __FCH_FORCE_WARMUP__: true }));
    await page.getByTestId('menu-single-player').click();
    await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 60_000 });
    await page.waitForFunction(() => '__FCH_SHADERS__' in window, null, { timeout: 60_000 });
    // Thirty frames with the enemy in view: it is drawn, and readied to fade on its first (Medium
    // on a software renderer draws a few a second).
    await page.evaluate(async () => {
      for (let i = 0; i < 30; i++) await new Promise((r) => requestAnimationFrame(r));
    });
    const seen = await page.evaluate(() => {
      const w = window as unknown as {
        __FCH_SESSION__: {
          welcome: { entityId: number };
          mirror: { all(): Iterable<[number, { combat?: unknown }]> };
        };
      };
      return [...w.__FCH_SESSION__.mirror.all()].filter(
        ([id, e]) => e.combat && id !== w.__FCH_SESSION__.welcome.entityId,
      ).length;
    });
    expect(seen, 'an enemy is there').toBeGreaterThan(0);
    const warm = await page.evaluate(
      () => (window as unknown as { __FCH_SHADERS__: ShaderHandle }).__FCH_SHADERS__.warmUp,
    );
    expect(warm).not.toBeNull();
    console.log(
      `[shaders] ${quality}, a lone enemy: warm-up ${warm!.programs} programs, ${await programs(page)} with it in view`,
    );
    expect(await programs(page)).toBe(warm!.programs);
  });

/**
 * Alone, with a real graphics card's lights and shadows: by day a flashlight throws none, so its
 * shadows' programs would link the first time it is on (#412).
 */
test('no shader compiles from day through night, with the look trial', async ({ browser }) => {
  test.setTimeout(300_000);
  const page = await openPlayer(browser, 'Warm', '/?quality=medium&look=trial');
  opened.push(page);
  await page.evaluate(() => {
    // SwiftShader's own name would switch the warm-up and nearly all lights off.
    const gl = WebGL2RenderingContext.prototype;
    const { getParameter } = gl;
    gl.getParameter = function (name: number) {
      const asked = name === 0x9246 || name === gl.RENDERER;
      return asked ? 'Some GPU' : (getParameter.call(this, name) as unknown);
    };
    Object.assign(window, { __FCH_PHASE__: 'DAY' });
  });
  await page.getByTestId('menu-single-player').click();
  await expect(page.getByTestId('game-hud')).toBeVisible({ timeout: 90_000 });
  await page.waitForFunction(() => '__FCH_SHADERS__' in window, null, { timeout: 60_000 });
  const warm = await page.evaluate(
    () => (window as unknown as { __FCH_SHADERS__: ShaderHandle }).__FCH_SHADERS__.warmUp,
  );
  if (!warm) throw new Error('the warm-up did not run');
  for (const phase of ['DAY', 'DUSK', 'NIGHT', 'DAWN'] as const) {
    await page.evaluate((now) => Object.assign(window, { __FCH_PHASE__: now }), phase);
    // Long enough for the light to change and a flashlight to come on, and at least ten pictures.
    await page.waitForTimeout(3000);
    await page.evaluate(async () => {
      for (let i = 0; i < 10; i++) await new Promise((r) => requestAnimationFrame(r));
    });
    expect(await programs(page), phase).toBe(warm.programs);
  }
});
