/**
 * Record combat in the real game as a phone player sees it (#310): the sparring ground, a stick
 * in the hand, the touch HUD, the follow camera, driven by real touches on the real buttons.
 *
 * The game runs in fixed time: each frame moves the page's clock and the sim worker's clock on by
 * exactly 1/FPS s, then is captured. A slow renderer makes the recording take longer and changes
 * nothing in it, so what is judged is the motion and not this machine.
 *
 * Build and serve the end-to-end preview first (as for `owner-view:shots`), then
 *   pnpm --filter @fch/client combat:clip -- <out dir> [base URL]
 * Env: DEVICE=portrait|landscape, SECONDS, FPS (30), TAPS="0.4,0.75,1.1" (s), MOVE=1|run (hold the
 * stick forward from 0.2 s; STOP: until then), SIDE=1 (camera at the side; or
 * its distance, m; best in landscape), MID (how far ahead of the player it looks, m), DODGE (s: tap dodge then), LEAN and LEANAT (push the stick that way, degrees from ahead, from that second; LETGO: until then), SECOND (another enemy: "ahead:right" of the player, m), FIGHTS (it hits back), FOE (an `enemy` ID: real ones with their AI instead), AHEAD (how far off the target stands, m),
 * SCALE (device scale), QUALITY, STATS=1 (show the performance overlay and log the shader programs), PHASE, HP, START, SPAWN (clear: open ground away from the camp; low:
 * before a trunk to crawl under; hide: behind one, an enemy beyond it), CROUCH="0.2,2" (s: tap crouch then), ALONE (no sparring partner), FLAT (the target swings level at head height).
 * its distance, m; best in landscape), MID (how far ahead of the player it looks, m), DODGE (s: tap dodge then), LEAN and LEANAT (push the stick that way, degrees from ahead, from that second; LETGO: until then), OTHERS (more enemies, each "ahead:right" of the player, m, with commas between), FIGHTS (it hits back), FOE (an `enemy` ID: real ones with their AI instead), AHEAD (how far off the target stands, m),
 * BLOCK="0.5,2" (s: hold block from, until, from, ...), LIGHT=1 (switch the flashlight first),
 * HEAVY=1 (each press held: heavy blows), LITE=1 (the lights of a machine without a graphics chip),
 * HOLD (item ID in the hand, or none; the stick if left out), SCALE (device scale), QUALITY, STATS=1 (show the performance overlay and log the shader programs), PHASE, HP, START, SPAWN (aside: the camp's own ground, out of the fire's reach; clear: open ground away from the camp), LOOK=trial (the new look, #315).
 * Writes frames, an mp4 and `frames.json` (the drawn and the sim's phase per frame).
 */
import { execFileSync } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { type CDPSession, chromium, type Page } from 'playwright';

const args = process.argv.slice(2).filter((a) => a !== '--');
const out = resolve(args[0] ?? 'combat-clip');
const base = args[1] ?? 'http://localhost:5373';
const env = process.env;
const FPS = Number(env.FPS ?? 30);
const SECONDS = Number(env.SECONDS ?? 2.6);
const TAPS = (env.TAPS ?? '0.3,0.62,0.95').split(',').filter(Boolean).map(Number);
const upright = (env.DEVICE ?? 'portrait') === 'portrait';
const size = upright ? { width: 390, height: 844 } : { width: 844, height: 390 };
await mkdir(out, { recursive: true });

/** In the page and in the worker: a clock that stops, then moves only when told to. */
const WORKER_CLOCK = `
  const real = performance.now.bind(performance);
  let at = null;
  const timers = [];
  performance.now = () => at ?? real();
  const every = self.setInterval.bind(self);
  self.setInterval = (f, ms, ...a) => {
    timers.push(f);
    return every(() => { if (at === null) f(...a); }, ms);
  };
  const early = [];
  let loaded = false;
  self.addEventListener('message', (e) => {
    if (e.data && e.data.__clock !== undefined) {
      e.stopImmediatePropagation();
      at = (at ?? real()) + e.data.__clock;
      for (const f of timers) f();
      self.postMessage({ __clocked: true });
    } else if (!loaded) early.push(e);
  });
`;
const PAGE_CLOCK = `
  window.__name = (f) => f;
  (() => {
    const real = performance.now.bind(performance);
    const raf = window.requestAnimationFrame.bind(window);
    const wait = window.setTimeout.bind(window);
    const forget = window.clearTimeout.bind(window);
    let at = null;
    let queue = [];
    let timers = [];
    let nextId = 1e9;
    // Timers too: a button that tells a tap from a hold times the finger with one.
    window.setTimeout = (f, ms = 0, ...a) => {
      if (at === null || typeof f !== 'function') return wait(f, ms, ...a);
      timers.push({ id: ++nextId, due: at + ms, run: () => f(...a) });
      return nextId;
    };
    window.clearTimeout = (id) => {
      if (id >= 1e9) timers = timers.filter((t) => t.id !== id);
      else forget(id);
    };
    performance.now = () => at ?? real();
    window.requestAnimationFrame = (f) => {
      if (at === null) return raf(f);
      queue.push(f);
      return 0;
    };
    const Native = window.Worker;
    let sim = null;
    let done = null;
    window.Worker = function (url, options) {
      if (options?.name !== 'fch-sim') return new Native(url, options);
      const code = ${JSON.stringify(WORKER_CLOCK)} +
        'await import(' + JSON.stringify(new URL(url, location.href).href) + ');' +
        'loaded = true; for (const e of early) self.onmessage(e);';
      const w = new Native(URL.createObjectURL(new Blob([code], { type: 'text/javascript' })), options);
      w.addEventListener('message', (e) => {
        if (!e.data?.__clocked) return;
        e.stopImmediatePropagation();
        done?.();
      });
      sim = w;
      return w;
    };
    window.__CLIP__ = {
      freeze: () => { at = real(); },
      async step(ms) {
        await new Promise((r) => { done = r; sim.postMessage({ __clock: ms }); });
        at += ms;
        const due = timers.filter((t) => t.due <= at);
        timers = timers.filter((t) => t.due > at);
        for (const t of due) t.run();
        // The loop asked for its next frame before the clock stopped: let that one land first.
        for (let i = 0; i < 50 && queue.length === 0; i++) await new Promise((r) => wait(r, 20));
        const run = queue;
        queue = [];
        for (const f of run) f(at);
        await new Promise((r) => wait(r, 0));
      },
    };
  })();
`;

const browser = await chromium.launch({
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});
const context = await browser.newContext({
  viewport: size,
  deviceScaleFactor: Number(env.SCALE ?? 2),
  isMobile: true,
  hasTouch: true,
});
await context.addInitScript(PAGE_CLOCK);
// Without a graphics chip the game leaves out the real lights: a night film had no flashlight in it.
if (!env.LITE) await context.addInitScript('window.__FCH_FORCE_WARMUP__ = true;');
const page = await context.newPage();
page.on('pageerror', (e) => console.error(e.message));
const hp = Number(env.HP ?? 60);
if (!(hp >= 1 && hp <= 1000)) throw new Error(`HP=${env.HP}: 1 to 1000, or the scene ignores it`);
const query = new URLSearchParams({
  ...(env.ALONE ? {} : { spar: '1' }),
  kit: '1',
  sparhp: env.HP ?? '60',
  ...(env.AHEAD ? { sparat: env.AHEAD } : {}),
  ...(env.TALL ? { spartall: env.TALL } : {}),
  ...(env.FIGHTS ? { sparfights: '1' } : {}),
  ...(env.FLAT ? { sparflat: '1' } : {}),
  ...(env.OTHERS ? { sparothers: env.OTHERS } : {}),
  ...(env.FOE ? { sparfoe: env.FOE } : {}),
  quality: env.QUALITY ?? 'medium',
  dynres: env.DYNRES ?? '0',
  phase: env.PHASE ?? 'day',
  ...(env.STATS ? { stats: '1' } : {}),
  ...(env.SPAWN ? { spawn: env.SPAWN } : {}),
  ...(env.FIGHTCAM ? { fightcam: env.FIGHTCAM } : {}),
  ...(env.LOOK ? { look: env.LOOK } : {}),
});
await page.goto(`${base}/?${query}`);
await page.getByTestId('age-confirm').click();
await page.getByTestId('display-name').fill('Ana');
await page.getByTestId('menu-single-player').click();
await page.getByTestId('game-hud').waitFor({ timeout: 240_000 });
console.log('in game');

await page.waitForTimeout(1500);
const HOLD = env.HOLD ?? 'item.stick';
const equipped = await page.evaluate((hold) => {
  const w = window as unknown as {
    __FCH__: {
      game: {
        getState(): { inventory: { slots: ({ itemId: string; instanceId: string } | null)[] } };
      };
    };
    __FCH_SESSION__: { transport: { sendIntent(i: object): void } };
  };
  const { slots } = w.__FCH__.game.getState().inventory;
  const stick = slots.find((s) => s?.itemId === hold);
  if (!stick) return null;
  w.__FCH_SESSION__.transport.sendIntent({
    type: 'EQUIP',
    itemInstanceId: stick.instanceId,
    slot: 'MAIN_HAND',
  });
  return stick.instanceId;
}, HOLD);
if (!equipped && HOLD !== 'none') throw new Error(`no ${HOLD} in the kit`);
await page.waitForTimeout(1000);

const cdp = await context.newCDPSession(page);
const step = (ms: number) =>
  page.evaluate(
    (ms) =>
      (window as unknown as { __CLIP__: { step(ms: number): Promise<void> } }).__CLIP__.step(ms),
    ms,
  );
await page.evaluate(() =>
  (window as unknown as { __CLIP__: { freeze(): void } }).__CLIP__.freeze(),
);
const touches = new Map<number, { x: number; y: number }>();
async function touch(cdp: CDPSession, id: number, at: { x: number; y: number } | null) {
  const type = at ? (touches.has(id) ? 'touchMove' : 'touchStart') : 'touchEnd';
  // A `touchEnd` names the finger that lifts; the others stay down.
  const lifted = at ? null : touches.get(id);
  if (at) touches.set(id, at);
  else touches.delete(id);
  await cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: (lifted ? [[id, lifted] as const] : [...touches]).map(([id, p]) => ({
      ...p,
      id,
      radiusX: 8,
      radiusY: 8,
      force: 1,
    })),
  });
}
async function centre(page: Page, id: string) {
  const box = await page.locator(`[data-touch-button="${id}"]`).boundingBox();
  if (!box) throw new Error(`no touch button "${id}"`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
const dodge = await centre(page, 'dodge');
const crouch = await centre(page, 'crouch');
const CROUCH = (env.CROUCH ?? '').split(',').filter(Boolean).map(Number);
const jump = await centre(page, 'jump');
const light = await centre(page, 'flashlight');
const BLOCK = (env.BLOCK ?? '').split(',').filter(Boolean).map(Number);
const stickBox = (await page.getByTestId('touch-stick').boundingBox())!;
const stick = { x: stickBox.x + stickBox.width / 2, y: stickBox.y + stickBox.height / 2 };

// Settle, then record. The duelist's own swings start at a fixed tick, the same every run.
const settle = Math.round(Number(env.START ?? 1) * FPS);
const total = Math.round(SECONDS * FPS);
const log: unknown[] = [];
const down = new Set<number>();
// (Held on past the button's own 0.32 s it is a heavy blow.)
const PRESSED = env.HEAVY ? 0.4 : 0.07;
for (let i = -settle; i < total; i++) {
  const t = i / FPS;
  for (const [k, tap] of TAPS.entries()) {
    if (!down.has(k) && t >= tap) {
      down.add(k);
      // (Found as it is pressed: with nothing in the hand it takes the corner only once there is an enemy.)
      await touch(cdp, 2, await centre(page, 'attack'));
    } else if (down.has(k) && t >= tap + PRESSED && t < tap + PRESSED + 1 / FPS)
      await touch(cdp, 2, null);
  }
  // The first press brings the real enemies: a jump, over by the first frame (START: 1.1 or more).
  if (env.FOE && i === -settle) await touch(cdp, 5, jump);
  if (env.FOE && i === -settle + 2) await touch(cdp, 5, null);
  if (env.DODGE && i === Math.round(Number(env.DODGE) * FPS)) await touch(cdp, 3, dodge);
  if (env.DODGE && i === Math.round((Number(env.DODGE) + 0.07) * FPS)) await touch(cdp, 3, null);
  for (const s of CROUCH) {
    if (i === Math.round(s * FPS)) await touch(cdp, 4, crouch);
    if (i === Math.round((s + 0.07) * FPS)) await touch(cdp, 4, null);
  }
  for (const [k, s] of BLOCK.entries())
    // (Found when pressed: the button may only come when there is someone to block.)
    if (i === Math.round(s * FPS)) await touch(cdp, 6, k % 2 ? null : await centre(page, 'block'));
  if (env.LIGHT && i === -settle) await touch(cdp, 7, light);
  if (env.LIGHT && i === -settle + 2) await touch(cdp, 7, null);
  if (env.MOVE && i === Math.round(0.2 * FPS)) {
    await touch(cdp, 1, stick);
    await touch(cdp, 1, {
      x: stick.x,
      y: stick.y - stickBox.height * (env.MOVE === 'run' ? 0.75 : 0.5),
    });
  }
  // The stick pushed all the way in a direction (LEAN, degrees clockwise from ahead) from then on.
  if (env.LEAN && i === Math.round(Number(env.LEANAT ?? 0.2) * FPS)) {
    const a = (Number(env.LEAN) * Math.PI) / 180;
    if (!env.MOVE) await touch(cdp, 1, stick);
    const push = stickBox.height * (env.MOVE === 'run' ? 0.75 : 0.5);
    await touch(cdp, 1, {
      x: stick.x + Math.sin(a) * push,
      y: stick.y - Math.cos(a) * push,
    });
  }
  if (env.MOVE && env.STOP && i === Math.round(Number(env.STOP) * FPS)) await touch(cdp, 1, null);
  if (env.LETGO && i === Math.round(Number(env.LETGO) * FPS)) await touch(cdp, 1, null);
  if (env.SIDE && i === -settle) {
    const back = Math.abs(Number(env.SIDE)) > 1 ? Number(env.SIDE) : 3.2;
    // Midway between the two, wherever the target stands; a lunge or a push moves either way.
    const mid = Number(env.MID ?? Number(env.AHEAD ?? 1.6) / 2);
    await page.evaluate(
      ({ back, mid }) => {
        const w = window as unknown as {
          __FCH_SESSION__: {
            welcome: { entityId: number };
            mirror: {
              get(id: number): { transform: { x: number; y: number; z: number; yaw: number } };
            };
          };
        };
        const p = w.__FCH_SESSION__.mirror.get(w.__FCH_SESSION__.welcome.entityId).transform;
        const f = [-Math.sin(p.yaw), -Math.cos(p.yaw)];
        const at = [p.x + f[0]! * mid, p.y + 0.95, p.z + f[1]! * mid];
        // The controls still take the touches, but do not cover the feet.
        for (const el of document.querySelectorAll<HTMLElement>('[data-testid="game-hud"], button'))
          el.style.opacity = '0';
        Object.assign(window, {
          __FCH_CAPTURE_CAMERA__: {
            from: [
              at[0]! - f[1]! * back + f[0]! * 0.1,
              at[1]! + 0.1,
              at[2]! + f[0]! * back + f[1]! * 0.1,
            ],
            at,
            fov: 60,
          },
        });
      },
      { back, mid },
    );
  }
  await step(1000 / FPS);
  // The page's own animations and transitions run by the wall clock, and a frame takes many times its
  // length to draw here: they are held, and go on by the film's time.
  await page.evaluate((ms) => {
    const held = ((window as unknown as { __HELD__?: Map<Animation, number> }).__HELD__ ??=
      new Map());
    for (const a of document.getAnimations()) {
      const t = held.has(a) ? held.get(a)! + ms : 0;
      held.set(a, t);
      a.pause();
      a.currentTime = t;
      if (t >= Number(a.effect?.getComputedTiming().endTime)) a.finish();
    }
  }, 1000 / FPS);
  if (i < 0) continue;
  if (!env.BLIND)
    await page.screenshot({
      path: join(out, `${String(i).padStart(4, '0')}.jpg`),
      type: 'jpeg',
      quality: 92,
      timeout: 120_000,
    });
  log.push(
    await page.evaluate(() => {
      const w = window as unknown as {
        __FCH_SESSION__: {
          welcome: { entityId: number };
          mirror: { all(): Iterable<[number, Record<string, unknown>]> };
        };
        __FCH_COMBAT__: {
          swing(id: number): unknown;
          weapon(id: number): unknown;
          stats(): object;
        };
      };
      return {
        swing: w.__FCH_COMBAT__.swing(w.__FCH_SESSION__.welcome.entityId),
        weapon: w.__FCH_COMBAT__.weapon(w.__FCH_SESSION__.welcome.entityId),
        stats: w.__FCH_COMBAT__.stats(),
        // Everyone who fights, as the newest snapshot has them: did the enemies come, and strike?
        fighters: [...w.__FCH_SESSION__.mirror.all()]
          .filter(([, e]) => e.combat)
          .map(([id, e]) => ({ id, kind: e.kind, at: e.transform, combat: e.combat })),
        mark: { ...document.querySelector<HTMLElement>('[data-testid="foe-mark"]')?.dataset },
        arrows: Array.from(
          document.querySelectorAll<HTMLElement>('[data-testid="foe-arrow"]'),
          (el) => ({
            shown: el.dataset.shown === 'true',
            opacity: Number(getComputedStyle(el).opacity),
            edge: el.dataset.edge,
            at: el.style.translate,
          }),
        ),
        cam: (window as unknown as { __FCH_CAM__?: object }).__FCH_CAM__,
        programs: /(\d+) programs/.exec(document.body.innerText)?.[1],
      };
    }),
  );
}
// Without them the scene falls back to its scripted fighters, and the film would prove nothing.
const seen = (log as { fighters: { kind: string }[] }[]).some((f) =>
  f.fighters.some((x) => x.kind === 'ENEMY'),
);
if (env.FOE && !seen) throw new Error(`no ${env.FOE} came: is it an enemy ID?`);
await writeFile(join(out, 'frames.json'), JSON.stringify(log, null, 1));
await browser.close();
execFileSync('ffmpeg', [
  ...['-y', '-loglevel', 'error', '-framerate', String(FPS), '-i', join(out, '%04d.jpg')],
  ...['-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2', '-c:v', 'libx264', '-pix_fmt', 'yuv420p'],
  ...['-crf', '18', '-movflags', '+faststart', join(out, 'clip.mp4')],
]);
console.log(`wrote ${total} frames and clip.mp4 to ${out}`);
