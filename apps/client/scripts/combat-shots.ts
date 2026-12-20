/**
 * Capture combat presentation (#40) into docs/screenshots/combat/, in the real game on the
 * sparring ground (`?spar=1`), at 1600×900 with deviceScaleFactor 2 (Medium and High) and on an
 * iPhone 13 (docs/design/visual-quality-bar.md): a hit spark on a block, blood on an enemy hit,
 * the enemy's gore profile once it is down, and a downed TEEN with the fade treatment.
 *
 * A 3200×1800 frame on the CPU rasterizer takes seconds, far longer than a spark lives. The fight
 * therefore plays in a small window; at the moment of each shot the game is held still
 * (`__FCH_HOLD__`), the window grown to full size, and that one instant captured. The camera is
 * placed by `__FCH_CAPTURE_CAMERA__`, looking away from the camp's placeholder tent and chihuahua.
 * Start the dev server first (`pnpm dev`), then run `pnpm --filter @fch/client combat:shots`.
 */
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium, devices, type BrowserContextOptions, type Page } from 'playwright';

const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:5173';
const out = join(dirname(fileURLToPath(import.meta.url)), '../../../docs/screenshots/combat');
await mkdir(out, { recursive: true });

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

interface Seen {
  id: number;
  local: boolean;
  kind: string;
  band: string | undefined;
  t: { x: number; y: number; z: number; yaw: number };
  c: { action: string; healthMax: number } | undefined;
}
interface Stats {
  blood: number;
  sparks: number;
  decals: number;
  pieces: number;
}
type Who = (e: Seen) => boolean;

const isTarget: Who = (e) => e.kind === 'ENEMY' && e.c?.healthMax === 12;
const isLocal: Who = (e) => e.local;
/** The duelist and the executioner are the heavy fighters; the duelist is the one by the player. */
const isDuelist: Who = (e) => e.kind === 'ENEMY' && e.c?.healthMax === 400;
const isTeen: Who = (e) => e.band === 'TEEN' && !e.local;

interface Mirrored {
  kind: string;
  transform: Seen['t'];
  combat?: Seen['c'];
  player?: { appearance?: { ageBand?: string } };
}

function seen(page: Page): Promise<Seen[]> {
  return page.evaluate(() => {
    const s = (
      window as unknown as {
        __FCH_SESSION__: {
          welcome: { entityId: number };
          mirror: { toRecord(): Record<string, Mirrored> };
        };
      }
    ).__FCH_SESSION__;
    const local = s.welcome.entityId;
    return Object.entries(s.mirror.toRecord()).map(([id, e]) => ({
      id: Number(id),
      local: Number(id) === local,
      kind: e.kind,
      band: e.player?.appearance?.ageBand,
      t: e.transform,
      c: e.combat,
    }));
  });
}

const stats = (page: Page): Promise<Stats> =>
  page.evaluate(() =>
    (window as unknown as { __FCH_COMBAT__: { stats(): Stats } }).__FCH_COMBAT__.stats(),
  );

/** Wait (polling from here) until more than `min` live `kind` effects show. */
async function pollFor(page: Page, kind: keyof Stats, min: number, ms: number) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if ((await stats(page))[kind] > min) return true;
    await page.waitForTimeout(16);
  }
  console.log(`no ${kind} within ${ms} ms`);
  return false;
}

/**
 * Hold the game, from inside the page, on the first frame that shows more than `min` live
 * `kind` effects (a spark lives a fraction of a second: a poll from here would miss it).
 * Resolves true once held, false after `ms`.
 */
async function holdWhen(page: Page, kind: keyof Stats, min: number, ms: number) {
  // As source text: the bundler would wrap a named function in a helper the page lacks. On a
  // timer, not animation frames: those can come rarely while the pointer is locked.
  await page.evaluate(`(() => {
    const end = performance.now() + ${ms};
    const watch = () => {
      if ((window.__FCH_COMBAT__.stats()[${JSON.stringify(kind)}] ?? 0) > ${min}) {
        window.__FCH_SESSION__.setPaused(true);
        window.__FCH_HOLD__ = true;
      } else if (performance.now() < end) setTimeout(watch, 4);
    };
    watch();
  })()`);
  return page
    .waitForFunction('window.__FCH_HOLD__ === true', null, { polling: 30, timeout: ms })
    .then(
      () => true,
      () => (console.log(`no ${kind} within ${ms} ms`), false),
    );
}

/**
 * Frame a fighter from beside and in front (`side` ±1 picks their left or right). A fallen body
 * (`onBody`) is framed from where its hips are drawn, since the fall carries it off its spot.
 */
async function aim(
  page: Page,
  who: Who,
  side: number,
  dist: number,
  h: number,
  atH: number,
  onBody = false,
) {
  const e = (await seen(page)).find(who);
  if (!e) throw new Error('fighter missing');
  let { x, z } = e.t;
  const { y } = e.t;
  if (onBody) {
    const hips = await page.evaluate(
      (id) =>
        (
          window as unknown as {
            __FCH_COMBAT__: { bodyAt(id: number): [number, number, number] | null };
          }
        ).__FCH_COMBAT__.bodyAt(id),
      e.id,
    );
    if (hips) [x, , z] = hips;
  }
  const fx = -Math.sin(e.t.yaw);
  const fz = -Math.cos(e.t.yaw);
  const from = [x + (fx * 0.8 - fz * side) * dist, y + h, z + (fz * 0.8 + fx * side) * dist];
  await page.evaluate((v) => Object.assign(window, { __FCH_CAPTURE_CAMERA__: v }), {
    from,
    at: [x, y + atH, z],
    fov: 42,
  });
}

/** Frame two fighters side-on from `dist`, looking at the point between them at `h`. */
async function aimBetween(page: Page, a: Who, b: Who, dist: number, h: number) {
  const all = await seen(page);
  const p = all.find(a);
  const q = all.filter(b).sort((m, n) => gap(m, p) - gap(n, p))[0];
  if (!p || !q) throw new Error('fighters missing');
  const mx = (p.t.x + q.t.x) / 2;
  const mz = (p.t.z + q.t.z) / 2;
  const len = Math.hypot(q.t.x - p.t.x, q.t.z - p.t.z) || 1;
  // Square to the line between them.
  const nx = -(q.t.z - p.t.z) / len;
  const nz = (q.t.x - p.t.x) / len;
  await page.evaluate((v) => Object.assign(window, { __FCH_CAPTURE_CAMERA__: v }), {
    from: [mx + nx * dist, p.t.y + h + 0.3, mz + nz * dist],
    at: [mx, p.t.y + h, mz],
    fov: 42,
  });
}

function gap(m: Seen, p: Seen | undefined): number {
  return p ? Math.hypot(m.t.x - p.t.x, m.t.z - p.t.z) : 0;
}

/** Hold the moment: the frame (`__FCH_HOLD__`) and the single-player authority (paused). */
const hold = (page: Page, on: boolean) =>
  page.evaluate((on) => {
    const w = window as unknown as { __FCH_SESSION__: { setPaused(p: boolean): boolean } };
    w.__FCH_SESSION__.setPaused(on);
    Object.assign(window, { __FCH_HOLD__: on });
  }, on);

async function shoot(page: Page, tag: string, name: string, full: Size | null, small: Size) {
  await hold(page, true);
  // `ONLY=3,4` re-captures just those shots (the fight still plays out).
  if (process.env.ONLY && !process.env.ONLY.split(',').includes(name.slice(0, 1))) {
    await hold(page, false);
    return;
  }
  if (full) await page.setViewportSize(full);
  await page.waitForTimeout(400);
  await page.screenshot({
    path: join(out, `${tag}-${name}.jpg`),
    type: 'jpeg',
    quality: 90,
    timeout: 300_000,
  });
  console.log(`wrote ${tag}-${name}.jpg`, JSON.stringify(await stats(page)));
  if (full) await page.setViewportSize(small);
  await hold(page, false);
  // Growing the window can release the pointer; take it back so the fight keys reach the game
  // (only then: a mouse move while it is locked would turn the player).
  if (!(await page.evaluate(() => document.pointerLockElement !== null)))
    await page.locator('canvas').first().click({ force: true });
}

async function swing(page: Page) {
  await page.keyboard.down('KeyR');
  await page.waitForTimeout(80);
  await page.keyboard.up('KeyR');
}

interface Size {
  width: number;
  height: number;
}
const SMALL = { width: 640, height: 360 };
/** The iPhone 13 landscape viewport, and a half-size window to play the fight in. */
const PHONE = { width: 844, height: 390 };
const PHONE_SMALL = { width: 422, height: 195 };
const FULL = { width: 1600, height: 900 };

async function run(tag: string, quality: string, options: BrowserContextOptions, phone: boolean) {
  const context = await browser.newContext(options);
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log('page error', e.message));
  const small = phone ? PHONE_SMALL : SMALL;
  await page.setViewportSize(small);
  await page.goto(`${base}/?spar=1&dynres=0&quality=${quality}`);
  await page.getByTestId('age-confirm').click();
  await page.getByTestId('menu-single-player').click();
  await page.getByTestId('game-hud').waitFor({ timeout: 300_000 });
  await page.getByTestId('loading-screen').waitFor({ state: 'hidden', timeout: 300_000 });
  const full = process.env.PREVIEW ? null : phone ? PHONE : FULL;
  // Focus the game (and lock the pointer on desktop) so the fight keys reach it.
  await page.locator('canvas').first().click({ force: true });

  // Blood on an enemy hit: frame the target, swing, and hold as the blood flies.
  await aim(page, isTarget, 1, 1.7, 1.3, 0.95);
  await page.waitForTimeout(1500);
  await swing(page);
  // Blood lingers, so a poll from here catches it (sparks need the in-page hold below).
  if (await pollFor(page, 'blood', 12, 3000)) {
    await shoot(page, tag, '1-blood-on-hit', full, small);
  }
  // The enemy's gore profile: keep swinging until it is down, then frame the body.
  for (let i = 0; i < 8; i++) {
    if ((await seen(page)).find(isTarget)?.c?.action === 'DEFEATED') break;
    await page.waitForTimeout(900);
    await swing(page);
    console.log(
      'target',
      JSON.stringify(
        (await seen(page)).filter((e) => isTarget(e) || e.local).map((e) => [e.c, e.t]),
      ),
    );
  }
  await page.waitForTimeout(2500);
  await aim(page, isTarget, -1, 1.8, 1.55, 0.15, true);
  await page.waitForTimeout(400);
  await shoot(page, tag, '2-enemy-gore-profile', full, small);

  // A spark on a block: frame the player and the duelist side-on, block, and hold when the
  // duelist's blow lands.
  await aimBetween(page, isLocal, isDuelist, 2.1, 1.35);
  await page.keyboard.down('KeyQ');
  if (await holdWhen(page, 'sparks', 6, 12_000))
    await shoot(page, tag, '3-spark-on-block', full, small);
  await page.keyboard.up('KeyQ');

  // The downed TEEN fades instead of bleeding out.
  for (let i = 0; i < 80; i++) {
    if ((await seen(page)).find(isTeen)?.c?.action === 'DEFEATED') break;
    await page.waitForTimeout(500);
  }
  await page.waitForTimeout(2500);
  await aim(page, isTeen, 1, 1.9, 1.6, 0.15, true);
  await page.waitForTimeout(400);
  await shoot(page, tag, '4-teen-downed-fade', full, small);
  await context.close();
}

const only = process.env.SHOTS;
if (!only || only === 'medium') await run('medium', 'medium', { deviceScaleFactor: 2 }, false);
if (!only || only === 'high') await run('high', 'high', { deviceScaleFactor: 2 }, false);
if (!only || only === 'iphone13')
  // The iPhone 13's screen, pixel ratio and browser, driven by keyboard: there are no touch
  // combat controls yet, and the keys only reach the game while the pointer is locked.
  await run(
    'iphone13',
    'medium',
    { ...devices['iPhone 13 landscape'], hasTouch: false, isMobile: false },
    true,
  );
await browser.close();
