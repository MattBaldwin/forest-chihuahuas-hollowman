/**
 * Capture combat presentation (#40) into docs/screenshots/combat/, in the real game on the
 * sparring ground (`?spar=1`), at 1600×900 with deviceScaleFactor 2 (Medium and High) and on an
 * iPhone 13 (docs/design/visual-quality-bar.md): a hit spark on a block, blood on an enemy hit,
 * the enemy's gore profile once it is down, and a downed TEEN with the fade treatment.
 *
 * A 3200×1800 frame on the CPU rasterizer takes seconds, far longer than a spark lives. The fight
 * therefore plays in a small window; at the moment of each shot the game is held still
 * (`__FCH_HOLD__`), the window grown to full size, and that one instant captured. The camera is
 * placed by `__FCH_CAPTURE_CAMERA__` as the gameplay camera would sit (its field of view, boom
 * and height), orbited round the subject to the nearest angle with a clear line of sight and
 * no camp placeholder (chihuahua, structure) in view.
 * Start the dev server first (`pnpm dev`), then run `pnpm --filter @fch/client combat:shots`.
 *
 * `SHOTS=touch` (#251) is the lineup as a phone player sees it: iPhone 13 landscape with touch
 * emulation (the real touch HUD), the default follow camera, and the fight driven through the
 * on-screen buttons with real touch events. `TAG=251/after` names the files; `DEVICE=portrait`
 * holds the phone upright instead, and `PHASE=night` holds the night. Shot 1 is also taken side on
 * (`1s-blood-side-on`), from the gameplay camera's distance, to judge the blood apart from framing.
 */
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  chromium,
  devices,
  type BrowserContextOptions,
  type CDPSession,
  type Page,
} from 'playwright';

const base = process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:5173';
const out = join(dirname(fileURLToPath(import.meta.url)), '../../../docs/screenshots/combat');
await mkdir(out, { recursive: true });

// Chromium's own headless mode: it locks the pointer, and the default headless shell then
// invents mouse moves that slow every frame more and more (#357).
const browser = await chromium.launch({
  channel: 'chromium',
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

interface Seen {
  id: number;
  local: boolean;
  kind: string;
  band: string | undefined;
  t: { x: number; y: number; z: number; yaw: number };
  c: { action: string; health: number; healthMax: number } | undefined;
}
interface Stats {
  blood: number;
  sprays: number;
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

/** What to hold on (`__FCH_HOLD_ON__`, checked by the game as each batch of events lands). */
interface HoldCue {
  stat?: keyof Stats;
  /** This fighter has bled more than `above` times. */
  bled?: number;
  above: number;
  /** Effects advanced this long (s) into the held instant, as one frame of play would. */
  advance?: number;
}

/**
 * Hold the game on the first frame that meets `cue`: an effect can live a fraction of a second,
 * shorter than a frame takes on the CPU rasterizer, so only the frame loop itself can catch it.
 * Resolves true once held, false after `ms`.
 */
async function holdOn(page: Page, cue: HoldCue, ms: number) {
  await page.evaluate((cue) => Object.assign(window, { __FCH_HOLD_ON__: cue }), cue);
  return page
    .waitForFunction('window.__FCH_HOLD__ === true', null, { polling: 50, timeout: ms })
    .then(
      () => true,
      async () => {
        // Withdraw the cue, unless the game met it meanwhile (a frame on the CPU rasterizer can
        // outlast the wait): one step in the page, so the game cannot hold after it is withdrawn.
        const late = await page.evaluate(() => {
          const w = window as unknown as { __FCH_HOLD__?: boolean; __FCH_HOLD_ON__?: unknown };
          w.__FCH_HOLD_ON__ = null;
          return w.__FCH_HOLD__ === true;
        });
        if (!late) console.log(`no ${JSON.stringify(cue)} within ${ms} ms`);
        return late;
      },
    );
}

/**
 * The gameplay camera (`DEFAULT_CAMERA`): its field of view, and where it sits from what the
 * player looks at a metre in front of them: the 3.4 m boom from the 1.6 m pivot, pitched down by
 * `pitch` (a little for a standing fighter, more for one on the ground).
 */
const GAME_FOV = 65;
const BOOM = 3.4;
const PIVOT = 1.6;
const REACH = 1;
/** How tall a standing fighter is, for whether they cut a line of sight. */
const STANDING = 1.8;
/** Orbit offsets tried round the preferred angle, nearest first (rad). */
const ORBIT = [
  0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7, 8, -8, 9, -9, 10, -10, 11, -11, 12,
].map((k) => (k * Math.PI) / 12);

type Point = [number, number, number];

/**
 * Point the camera at `at` from the gameplay camera's distance and height, orbited from `prefer`
 * (the world angle from `at` to the camera) to the nearest angle where every `sights` point is in
 * plain view and no camp placeholder is in frame.
 */
async function frameAt(
  page: Page,
  at: Point,
  ground: number,
  prefer: number,
  sights: Point[],
  subjects: number[],
  pitch: number,
  behind = 1.5,
  partners: number[] = [],
) {
  const distance = REACH + BOOM * Math.cos(pitch);
  const height = PIVOT + BOOM * Math.sin(pitch);
  const all = await seen(page);
  const avoid = all.filter((e) => e.kind === 'CHIHUAHUA' || e.kind === 'STRUCTURE');
  // Everyone else (where they stand, and where a fallen one's body lies) must stay out of the
  // line of sight: a ray can slip between two legs that still fill half the frame.
  // A partner (the attacker) belongs in the shot beside or beyond the subject, never before it.
  const others: [number, number, number, number][] = [];
  for (const e of all) {
    if ((e.kind !== 'PLAYER' && e.kind !== 'ENEMY') || subjects.includes(e.id)) continue;
    const reach = partners.includes(e.id) ? 1 : behind;
    if (e.c?.action === 'DEFEATED') {
      const hips = await bodyAt(page, e.id);
      others.push(hips ? [hips[0], hips[2], 0.5, reach] : [e.t.x, e.t.z, 0.5, reach]);
    } else others.push([e.t.x, e.t.z, STANDING, reach]);
  }
  let first: { from: Point; at: Point; fov: number } | null = null;
  for (const off of ORBIT) {
    const a = prefer + off;
    const from: Point = [
      at[0] - Math.sin(a) * distance,
      ground + height,
      at[2] - Math.cos(a) * distance,
    ];
    const shot = { from, at, fov: GAME_FOV };
    first ??= shot;
    // Looking from `from` to `at`; a placeholder within the view's width is in frame.
    const lx = at[0] - from[0];
    const lz = at[2] - from[2];
    const placeholder = avoid.some((e) => {
      const dx = e.t.x - from[0];
      const dz = e.t.z - from[2];
      const d = Math.hypot(dx, dz);
      if (d > 40) return false;
      const cos = (dx * lx + dz * lz) / (d * Math.hypot(lx, lz) || 1);
      return cos > Math.cos((62 * Math.PI) / 180);
    });
    if (placeholder) continue;
    const blocked = sights.some((p) =>
      others.some(([ox, oz, tall, reach]) => {
        const sx = p[0] - from[0];
        const sz = p[2] - from[2];
        const t = ((ox - from[0]) * sx + (oz - from[2]) * sz) / (sx * sx + sz * sz || 1);
        // In front of the subject, or just behind it (where they would read as one figure).
        if (t < 0.02 || t > reach) return false;
        // Over their head, the line clears them.
        if (from[1] + (p[1] - from[1]) * t - ground > tall + 0.1) return false;
        return Math.hypot(from[0] + sx * t - ox, from[2] + sz * t - oz) < 0.6;
      }),
    );
    if (blocked) continue;
    const clear = await page.evaluate(
      ({ from, sights }) =>
        sights.every((p) =>
          (
            window as unknown as {
              __FCH_COMBAT__: { clearView(a: Point, b: Point, margin?: number): boolean };
            }
          ).__FCH_COMBAT__.clearView(from, p),
        ),
      { from, sights },
    );
    if (!clear) continue;
    // Nothing standing right before the lens to fill the foreground.
    const crowded = await page.evaluate(
      (from) =>
        (
          window as unknown as {
            __FCH_COMBAT__: { propNear(at: Point, radius: number): boolean };
          }
        ).__FCH_COMBAT__.propNear(from, 1.6),
      from,
    );
    if (crowded) continue;
    // Nor between the lens and the subject (a fire or a post filling the foreground).
    const mid: Point = [(from[0] + at[0]) / 2, ground, (from[2] + at[2]) / 2];
    const between = await page.evaluate(
      (mid) =>
        (
          window as unknown as {
            __FCH_COMBAT__: { propNear(at: Point, radius: number): boolean };
          }
        ).__FCH_COMBAT__.propNear(mid, 0.8),
      mid,
    );
    if (between) continue;
    console.log(`framed at ${Math.round((off * 180) / Math.PI)}° from the preferred angle`);
    await page.evaluate((v) => Object.assign(window, { __FCH_CAPTURE_CAMERA__: v }), shot);
    return;
  }
  console.log('no clear angle: using the preferred one');
  await page.evaluate((v) => Object.assign(window, { __FCH_CAPTURE_CAMERA__: v }), first);
}

/** Where a fighter's body is drawn (its hips). */
function bodyAt(page: Page, id: number): Promise<Point | null> {
  return page.evaluate(
    (id) =>
      (
        window as unknown as { __FCH_COMBAT__: { bodyAt(id: number): Point | null } }
      ).__FCH_COMBAT__.bodyAt(id),
    id,
  );
}

/**
 * Frame a fighter as play would show it. `side` is the angle round them from their facing
 * (0: from in front, π/2: from their left). A fallen body (`onBody`) is framed from where its
 * hips are drawn, since the fall carries it off its spot. `spray` also keeps in view the point
 * that far out of their right flank and behind them (where a blow's spray goes). `also` are fighters who belong in
 * the shot (the attacker): beside or beyond the subject they are not in the way, but never before it.
 */
async function frame(
  page: Page,
  who: Who,
  side: number,
  atH: number,
  {
    onBody = false,
    spray = 0,
    also = [],
  }: { onBody?: boolean; spray?: number; also?: number[] } = {},
) {
  const e = (await seen(page)).find(who);
  if (!e) throw new Error('fighter missing');
  let { x, z } = e.t;
  const { y } = e.t;
  if (onBody) {
    const hips = await bodyAt(page, e.id);
    if (hips) [x, , z] = hips;
  }
  const fx = -Math.sin(e.t.yaw);
  const fz = -Math.cos(e.t.yaw);
  const sights: Point[] = onBody
    ? [
        [x, y + 0.15, z],
        [x + fx * 0.5, y + 0.15, z + fz * 0.5],
        [x - fx * 0.5, y + 0.15, z - fz * 0.5],
      ]
    : [
        [x, y + 1.25, z],
        [x, y + 1.6, z],
        [x, y + 0.6, z],
        // Where a blow's spray goes: out of their right flank and on behind them.
        [x - fz * spray * 0.5 - fx * spray, y + 1.2, z + fx * spray * 0.5 - fz * spray],
      ];
  // Facing `yaw` (0 faces -Z), "in front" is the angle `yaw`; `prefer` is from them to the camera.
  await frameAt(
    page,
    [x, y + atH, z],
    y,
    e.t.yaw + side,
    sights,
    [e.id],
    onBody ? 0.6 : 0.2,
    onBody ? 1.08 : 1.5,
    also,
  );
}

/** Frame two fighters side-on, as play would show them, looking between them at `h`. */
async function frameBetween(page: Page, a: Who, b: Who, h: number) {
  const all = await seen(page);
  const p = all.find(a);
  const q = all.filter(b).sort((m, n) => gap(m, p) - gap(n, p))[0];
  if (!p || !q) throw new Error('fighters missing');
  const mid: Point = [(p.t.x + q.t.x) / 2, p.t.y + h, (p.t.z + q.t.z) / 2];
  // Square to the line between them.
  const along = Math.atan2(-(q.t.x - p.t.x), -(q.t.z - p.t.z));
  const sights: Point[] = [[p.t.x, p.t.y + 1.2, p.t.z], [q.t.x, q.t.y + 1.2, q.t.z], mid];
  await frameAt(page, mid, p.t.y, along + Math.PI / 2, sights, [p.id, q.id], 0.2);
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
  await relock(page);
}

/**
 * Take the pointer back if it was released (growing the window can release it), so the fight
 * keys reach the game: they act only while it is locked. Only then: a click while locked would
 * swing. The browser refuses a lock asked for just after one was lost, so ask until it holds.
 */
async function relock(page: Page) {
  for (let i = 0; i < 8; i++) {
    if (await page.evaluate(() => document.pointerLockElement !== null)) return true;
    await page.locator('canvas').first().click({ force: true });
    await page.waitForTimeout(600);
  }
  console.log('pointer not locked: the fight keys will not reach the game');
  return false;
}

async function swing(page: Page) {
  await relock(page);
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
  // Out in the forest beside a few loose stones, so the duel is not crowded round the camp fire
  // (the sparring teen and its executioner stay at the camp).
  await page.goto(`${base}/?spar=1&spawn=resource-node.loose-stones&dynres=0&quality=${quality}`);
  await page.getByTestId('age-confirm').click();
  await page.getByTestId('menu-single-player').click();
  await page.getByTestId('game-hud').waitFor({ timeout: 300_000 });
  await page.getByTestId('loading-screen').waitFor({ state: 'hidden', timeout: 300_000 });
  const full = process.env.PREVIEW ? null : phone ? PHONE : FULL;
  // The node's gather prompt (the sparring spot is beside it) is not part of combat: hide it.
  await page.addStyleTag({ content: '[data-testid="interact-prompt"] { visibility: hidden; }' });
  // Focus the game (and lock the pointer on desktop) so the fight keys reach it.
  await page.locator('canvas').first().click({ force: true });

  // Blood on an enemy hit: frame the target from before its right shoulder (the duelist stands
  // off its left), so the spray leaves its right flank on along the blow and out past its back
  // against the ground and fog, not across its own body toward the lens,
  // swing, and hold just after the spray leaves the wound.
  const local = (await seen(page)).find(isLocal);
  await frame(page, isTarget, -Math.PI / 4, 1.15, {
    spray: 0.35,
    also: local ? [local.id] : [],
  });
  await page.waitForTimeout(1500);
  const target = (await seen(page)).find(isTarget);
  if (!target) throw new Error('no target');
  // Swing until the target's own blood flies (a swing can miss, and the teen bleeds too).
  let held = false;
  for (let i = 0; i < 8 && !held; i++) {
    // Let the last swing play out, so its blow does not land before the cue is set.
    await page.waitForTimeout(1200);
    const before = await page.evaluate(
      (id) =>
        (window as unknown as { __FCH_COMBAT__: { bled(id: number): number } }).__FCH_COMBAT__.bled(
          id,
        ),
      target.id,
    );
    await swing(page);
    // About six 60 fps frames after the blow: the spray just leaving the wound.
    held = await holdOn(page, { bled: target.id, above: before, advance: 0.1 }, 2500);
    // A hold that landed after the droplets died (a slow frame) shows no blood: swing again.
    if (held && (await stats(page)).blood === 0) {
      await hold(page, false);
      held = false;
    }
  }
  if (held) await shoot(page, tag, '1-blood-on-hit', full, small);
  // The enemy's gore profile: keep swinging until it is down, then frame the body.
  const until = Date.now() + 90_000;
  while ((await seen(page)).find(isTarget)?.c?.action !== 'DEFEATED') {
    if (Date.now() > until) throw new Error('the target is still standing after 90 s of blows');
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
  await frame(page, isTarget, -Math.PI / 3, 0.2, { onBody: true });
  await page.waitForTimeout(400);
  await shoot(page, tag, '2-enemy-gore-profile', full, small);

  // A spark on a block: frame the player and the duelist side-on, block, and hold when the
  // duelist's blow lands.
  await frameBetween(page, isLocal, isDuelist, 1.2);
  // Raise the block afresh until one of the duelist's blows lands on it.
  for (let i = 0; i < 3; i++) {
    await page.keyboard.down('KeyQ');
    if (await holdOn(page, { stat: 'sparks', above: 6, advance: 0.04 }, 8000)) {
      await shoot(page, tag, '3-spark-on-block', full, small);
      break;
    }
    await page.keyboard.up('KeyQ');
    await page.waitForTimeout(500);
  }
  await page.keyboard.up('KeyQ');

  // The downed TEEN fades instead of bleeding out.
  for (let i = 0; i < 80; i++) {
    if ((await seen(page)).find(isTeen)?.c?.action === 'DEFEATED') break;
    await page.waitForTimeout(500);
  }
  // Until the fade reaches its floor, in game time: a frame steps at most 0.25 s
  // (MAX_FRAME_DT) and takes longer than that on the CPU rasterizer, so a wall-clock wait
  // caught the body barely faded.
  const teen = (await seen(page)).find(isTeen);
  if (!teen) throw new Error('no teen');
  await page.waitForFunction(
    (id) =>
      ((
        window as unknown as { __FCH_COMBAT__: { opacity(id: number): number | null } }
      ).__FCH_COMBAT__.opacity(id) ?? 1) <= 0.23,
    teen.id,
    { polling: 250, timeout: 120_000 },
  );
  await frame(page, isTeen, Math.PI / 3, 0.2, { onBody: true });
  await page.waitForTimeout(400);
  await shoot(page, tag, '4-teen-downed-fade', full, small);
  await context.close();
}

/** Fingers on the screen, sent as real touch events (`Input.dispatchTouchEvent`), as a phone does. */
class Fingers {
  private readonly down = new Map<number, { id: number; x: number; y: number }>();
  private readonly cdp: CDPSession;
  constructor(cdp: CDPSession) {
    this.cdp = cdp;
  }

  private points() {
    return [...this.down.values()];
  }

  async start(id: number, x: number, y: number) {
    this.down.set(id, { id, x, y });
    await this.cdp.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: this.points(),
    });
  }

  async move(id: number, x: number, y: number, steps = 8) {
    const p = this.down.get(id);
    if (!p) return;
    const x0 = p.x;
    const y0 = p.y;
    for (let i = 1; i <= steps; i++) {
      p.x = x0 + ((x - x0) * i) / steps;
      p.y = y0 + ((y - y0) * i) / steps;
      await this.cdp.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: this.points(),
      });
    }
  }

  async end(id: number) {
    if (!this.down.delete(id)) return;
    await this.cdp.send('Input.dispatchTouchEvent', {
      type: 'touchEnd',
      touchPoints: this.points(),
    });
  }

  async tap(id: number, x: number, y: number) {
    await this.start(id, x, y);
    await new Promise((r) => setTimeout(r, 60));
    await this.end(id);
  }
}

async function centre(page: Page, testId: string) {
  const box = await page.getByTestId(testId).boundingBox();
  if (!box) throw new Error(`${testId} is not on screen`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

const lookNow = (page: Page) =>
  page.evaluate(
    () =>
      (
        window as unknown as {
          __FCH_COMBAT__: { look(): { yaw: number; pitch: number } | null };
        }
      ).__FCH_COMBAT__.look() ?? { yaw: 0, pitch: 0 },
  );

/** Turn the follow camera by `turn` radians with a thumb drag on the open right side of the screen. */
async function lookTurn(page: Page, fingers: Fingers, turn: number) {
  const vp = page.viewportSize() ?? { width: 750, height: 342 };
  // A drag over the empty middle-right of the screen (between the stick and the buttons).
  const x0 = vp.width * 0.55;
  const y0 = vp.height * 0.3;
  let left = turn;
  // First a probe drag to learn the look sensitivity, then the rest in steps.
  let perPx = 0;
  for (let i = 0; i < 8 && Math.abs(left) > 0.03; i++) {
    const before = (await lookNow(page)).yaw;
    // Dragging right turns right (yaw falls).
    const px = perPx > 0 ? Math.max(-140, Math.min(140, -left / perPx)) : -Math.sign(left) * 40;
    await fingers.start(9, x0, y0);
    await fingers.move(9, x0 + px, y0, 10);
    await fingers.end(9);
    await page.waitForTimeout(300);
    const after = (await lookNow(page)).yaw;
    let d = after - before;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    if (Math.abs(px) > 0 && Math.abs(d) > 1e-4) perPx = Math.abs(d / px);
    left -= d;
  }
}

const onScreen = (page: Page, id: number) =>
  page.evaluate(
    (id) =>
      (
        window as unknown as {
          __FCH_COMBAT__: { onScreen(id: number): [number, number] | null };
        }
      ).__FCH_COMBAT__.onScreen(id),
    id,
  );

/**
 * Turn the follow camera (a look drag, as a player would) until a fallen body is on screen in the
 * open (clear of the stick and the buttons) and not hidden behind the player.
 */
async function bringIntoView(page: Page, fingers: Fingers, id: number, me: number) {
  const vp = page.viewportSize() ?? { width: 750, height: 342 };
  for (let i = 0; i < 6; i++) {
    const body = await onScreen(page, id);
    const player = await onScreen(page, me);
    const open = body && body[0] > 150 && body[0] < vp.width - 230 && body[1] < vp.height - 10;
    const apart = !body || !player || Math.abs(body[0] - player[0]) > 70;
    console.log('view', i, JSON.stringify({ body, player, yaw: (await lookNow(page)).yaw }));
    if (open && apart) return;
    if (!body || !open) {
      // Off screen or under the controls: turn toward it.
      const all = await seen(page);
      const at = (await bodyAt(page, id)) ?? null;
      const p = all.find((e) => e.id === me);
      if (!at || !p) return;
      const want = Math.atan2(-(at[0] - p.t.x), -(at[2] - p.t.z));
      const now = (await lookNow(page)).yaw;
      await lookTurn(page, fingers, Math.atan2(Math.sin(want - now), Math.cos(want - now)) * 0.8);
    } else {
      // Behind the player: turn so it moves out beside them (a turn left moves the world right).
      await lookTurn(page, fingers, body[0] >= (player?.[0] ?? 0) ? 0.45 : -0.45);
    }
    await page.waitForTimeout(800);
  }
}

/**
 * Turn the follow camera a little (a look drag, as a player would) until nobody nearer the camera
 * stands across the target on screen, so a hit's blood is judged in plain view (#251). Used while
 * the game is held on the hit (a turned camera before the blow would move touch aim assist off the
 * target). The follow camera looks over the player's shoulder, so which way clears the view
 * depends on where everyone stands: both ways are tried, the clearest kept. Returns the turn.
 */
async function clearView(page: Page, fingers: Fingers, id: number): Promise<number> {
  const vp = page.viewportSize() ?? { width: 750, height: 342 };
  // Turns tried, from where the camera started (rad): both ways, out to nearly side on.
  const tries = [0, 0.5, 0.9, -0.5, -0.9, 1.4, -1.4];
  let turned = 0;
  let best = { off: 0, gap: -1 };
  for (const off of tries) {
    await lookTurn(page, fingers, off - turned);
    turned = off;
    await page.waitForTimeout(800);
    const all = await seen(page);
    const target = all.find((e) => e.id === id);
    const me = all.find((e) => e.local);
    const at = await onScreen(page, id);
    if (!target || !me) return turned;
    const reach = Math.hypot(target.t.x - me.t.x, target.t.z - me.t.z);
    // The nearest any fighter nearer the camera (which sits behind the player) comes to the
    // target across the screen.
    let gap = at && at[0] > 0 && at[0] < vp.width ? Infinity : -1;
    for (const e of all) {
      if (gap < 0) break;
      if (e.id === id || (e.kind !== 'PLAYER' && e.kind !== 'ENEMY')) continue;
      if (e.c?.action === 'DEFEATED') continue;
      if (!e.local && Math.hypot(e.t.x - me.t.x, e.t.z - me.t.z) > reach + 0.5) continue;
      const q = await onScreen(page, e.id);
      if (q && at) gap = Math.min(gap, Math.abs(q[0] - at[0]));
    }
    console.log('clear', JSON.stringify({ off, at, gap: Math.round(gap) }));
    if (gap > best.gap) best = { off, gap };
    if (gap >= 45) return turned;
  }
  await lookTurn(page, fingers, best.off - turned);
  await page.waitForTimeout(800);
  console.log('clear: best', JSON.stringify(best));
  return best.off;
}

/**
 * #251: the lineup as a phone player sees it. iPhone 13 landscape with touch emulation (the real
 * touch HUD: stick and buttons), the default follow camera (no capture camera, no far spawn), and
 * the fight driven through the on-screen buttons with real touch events. The game is played at the
 * device's own size; a cue holds the instant of each effect and the frame is taken as is.
 */
async function runTouch(tag: string) {
  // `DEVICE=portrait` plays it held upright (the owner often does).
  const device = process.env.DEVICE === 'portrait' ? 'iPhone 13' : 'iPhone 13 landscape';
  const context = await browser.newContext({ ...devices[device] });
  // tsx names the page functions' inner closures with a helper the page lacks.
  await context.addInitScript('window.__name = (f) => f;');
  const page = await context.newPage();
  page.on('pageerror', (e) => console.log('page error', e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') console.log('console error', m.text().slice(0, 400));
  });
  const fingers = new Fingers(await context.newCDPSession(page));
  await page.goto(`${base}/?spar=1&dynres=0&quality=medium`);
  await page.getByTestId('age-confirm').tap();
  await page.getByTestId('menu-single-player').tap();
  await page.getByTestId('game-hud').waitFor({ timeout: 300_000 });
  await page.getByTestId('loading-screen').waitFor({ state: 'hidden', timeout: 300_000 });
  await page.getByTestId('touch-controls').waitFor({ timeout: 60_000 });
  // `PHASE=night` holds the night (the game starts on Day 1).
  if (process.env.PHASE === 'night') {
    await page.evaluate(() => {
      const game = (
        window as unknown as {
          __FCH__: {
            game: {
              setState(s: object): void;
              getState(): { phase: string };
              subscribe(f: () => void): void;
            };
          };
        }
      ).__FCH__.game;
      const keep = () => {
        if (game.getState().phase !== 'NIGHT') game.setState({ phase: 'NIGHT', phaseClock: null });
      };
      game.subscribe(keep);
      keep();
    });
  }
  // The node's gather prompt is not part of combat (as in the other runs).
  await page.addStyleTag({ content: '[data-testid="interact-prompt"] { visibility: hidden; }' });
  await page.waitForTimeout(1500);
  const attack = await centre(page, 'touch-attack');
  const block = await centre(page, 'touch-block');
  const take = async (name: string) => {
    if (process.env.ONLY && !process.env.ONLY.split(',').includes(name.slice(0, 1))) return;
    await page.waitForTimeout(400);
    await page.screenshot({
      path: join(out, `${tag}-${name}.jpg`),
      type: 'jpeg',
      quality: 90,
      timeout: 300_000,
    });
    const where = await page.evaluate(
      (ids) =>
        ids.map((id) =>
          (
            window as unknown as {
              __FCH_COMBAT__: { onScreen(id: number): [number, number] | null };
            }
          ).__FCH_COMBAT__.onScreen(id),
        ),
      (await seen(page)).map((e) => e.id),
    );
    const all = await seen(page);
    const names = all.map((e, i) => {
      const role = isLocal(e)
        ? 'me'
        : isTarget(e)
          ? 'target'
          : isDuelist(e)
            ? 'duelist'
            : isTeen(e)
              ? 'teen'
              : e.kind;
      const p = where[i];
      return `${role}${p ? `@${Math.round(p[0])},${Math.round(p[1])}` : '(off)'}`;
    });
    console.log(`wrote ${tag}-${name}.jpg`, JSON.stringify(await stats(page)), names.join(' '));
  };

  // Blood on a hit: tap Attack (a light blow; touch aim assist turns it onto the target ahead),
  // and hold just after the spray leaves the wound.
  const target = (await seen(page)).find(isTarget);
  if (!target) throw new Error('no target');
  let held = false;
  for (let i = 0; i < 8 && !held; i++) {
    await page.waitForTimeout(1200);
    const before = await page.evaluate(
      (id) =>
        (window as unknown as { __FCH_COMBAT__: { bled(id: number): number } }).__FCH_COMBAT__.bled(
          id,
        ),
      target.id,
    );
    await fingers.tap(1, attack.x, attack.y);
    held = await holdOn(page, { bled: target.id, above: before, advance: 0.01 }, 4000);
    if (held && (await stats(page)).blood === 0) {
      await hold(page, false);
      held = false;
    }
  }
  if (held) {
    // The held blow, the follow camera turned (a look drag still turns it while the game is
    // held) until nobody nearer the lens stands across the target: the hit in plain view, 50 ms
    // in. `STRIP=1` adds frames at 10, 90 and 150 ms (the effects step on; bodies stay held).
    const turned = await clearView(page, fingers, target.id);
    const strip = process.env.STRIP === '1';
    const step = (s: number) =>
      page.evaluate(
        (s) =>
          (window as unknown as { __FCH_COMBAT__: { step(s: number): void } }).__FCH_COMBAT__.step(
            s,
          ),
        s,
      );
    if (strip) await take('1t-strip-10ms');
    await step(0.04);
    await take('1c-blood-clear-view');
    if (strip) {
      await step(0.04);
      await take('1t-strip-90ms');
      await step(0.06);
      await take('1t-strip-150ms');
    }
    await lookTurn(page, fingers, -turned);
    // The same instant from the gameplay camera's distance and height (its FOV), before the
    // target's right shoulder (where the spray leaves, as in the #40 lineup): the follow camera
    // often has the attacker or the target's own body between it and the wound, so this frame
    // judges the effect itself rather than the framing.
    const me = (await seen(page)).find(isLocal);
    await frame(page, isTarget, -Math.PI / 4, 1.15, { spray: 0.35, also: me ? [me.id] : [] });
    await take('1s-blood-side-on');
    const drops = await page.evaluate(() => {
      const fx = (
        window as unknown as {
          __FCH_COMBAT__: { particles(name: string): ([number, number] | null)[] };
        }
      ).__FCH_COMBAT__;
      return [...fx.particles('blood'), ...fx.particles('blood-drops')];
    });
    const vp = page.viewportSize() ?? { width: 0, height: 0 };
    const inView = drops.filter(
      (d) => d && d[0] >= 0 && d[1] >= 0 && d[0] <= vp.width && d[1] <= vp.height,
    ) as [number, number][];
    console.log(
      `blood droplets on screen: ${inView.length}/${drops.length}`,
      inView.map((d) => `${Math.round(d[0])},${Math.round(d[1])}`).join(' '),
    );
    await page.evaluate(() => Object.assign(window, { __FCH_CAPTURE_CAMERA__: null }));
    await hold(page, false);
  }

  // A spark on a block, while the player still faces the fight as it started (the duelist ahead
  // to the right, inside the block's arc): hold the Block button until one of its blows lands.
  for (let i = 0; i < 3; i++) {
    await fingers.start(2, block.x, block.y);
    const ok = await holdOn(page, { stat: 'sparks', above: 4, advance: 0.04 }, 10_000);
    if (ok) {
      await take('3-spark-on-block');
      await hold(page, false);
      await fingers.end(2);
      break;
    }
    await fingers.end(2);
    await page.waitForTimeout(500);
  }

  // The enemy's gore profile: keep tapping until it is down.
  const until = Date.now() + 120_000;
  while ((await seen(page)).find(isTarget)?.c?.action !== 'DEFEATED') {
    if (Date.now() > until) throw new Error('the target is still standing after 120 s of blows');
    await page.waitForTimeout(900);
    await fingers.tap(1, attack.x, attack.y);
  }
  await page.waitForTimeout(2500);
  const local = (await seen(page)).find(isLocal);
  if (local) await bringIntoView(page, fingers, target.id, local.id);
  await page.waitForTimeout(1000);
  await hold(page, true);
  await take('2-enemy-gore-profile');
  await hold(page, false);

  // The downed TEEN fades: wait for it to reach the floor in game time, then turn the follow
  // camera onto it with a look drag (the player stays where they are).
  for (let i = 0; i < 120; i++) {
    if ((await seen(page)).find(isTeen)?.c?.action === 'DEFEATED') break;
    await page.waitForTimeout(500);
  }
  const teen = (await seen(page)).find(isTeen);
  const me = (await seen(page)).find(isLocal);
  if (!teen || !me) throw new Error('no teen');
  await page.waitForFunction(
    (id) =>
      ((
        window as unknown as { __FCH_COMBAT__: { opacity(id: number): number | null } }
      ).__FCH_COMBAT__.opacity(id) ?? 1) <= 0.23,
    teen.id,
    { polling: 250, timeout: 120_000 },
  );
  await bringIntoView(page, fingers, teen.id, me.id);
  await page.waitForTimeout(1500);
  await hold(page, true);
  await take('4-teen-downed-fade');
  await hold(page, false);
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
if (only === 'touch') await runTouch(process.env.TAG ?? 'touch');
await browser.close();
