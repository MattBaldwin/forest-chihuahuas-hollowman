import { devices, expect, test, type CDPSession, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #296 round 12: a downed teammate within 3 m with their body in view gets a ring on the ground
 * round them, with no disc and no arrow; farther, a disc lifted clear on a stem; off screen, a disc
 * on the edge. Their words are in one fixed row at the top. The sparring teen goes down beside the player (`?spar=1`); the camera
 * then turns all the way round in steps, so the teammate passes from in view to behind the camera.
 * At every step, for a second of frames: the disc is whole on screen and carries no words; on the
 * body its stem is short, or longer where it rises clear of a control (round 10 review); on the
 * screen's edge it covers no touch control or the stick;
 * and the row at the top names them with minutes and seconds left.
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Frame {
  mode: string;
  /** The ground ring drawn in the scene, or the body's outline lit instead. */
  ground: boolean;
  /** Which of the two the marker chose (`ring` or `outline`; empty off the ground form). */
  look: string;
  /** Use's own ring drawn (#397: never for a downed teammate; the pink mark is their one mark). */
  useRing: boolean;
  /** The disc's box, when the disc is drawn (not in the ground form). */
  disc: Rect | null;
  edge: boolean;
  stem: number;
  words: string;
  /** Within reach, out of the picture: the side form with the name alone (#397). */
  near: boolean;
  rows: string[];
  controls: { id: string; box: Rect }[];
}

/**
 * `count` frames (60 by default, a second on a phone): the disc's drawn box, where it is, and
 * every shown control's box.
 */
async function frames(page: Page, count = 60) {
  return page.evaluate(
    (n) =>
      new Promise<Frame[]>((done) => {
        const box = (r: DOMRect) => ({
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
        });
        const out: Frame[] = [];
        const step = () => {
          const marker = document.querySelector<HTMLElement>(
            '[data-testid="status-markers"] [data-layout="ring"]',
          );
          const visible =
            marker &&
            getComputedStyle(marker).display !== 'none' &&
            getComputedStyle(marker).visibility !== 'hidden';
          // Close by, the ring is drawn on the ground in the 3D scene, or (mostly hidden) the
          // body's outline is lit instead (#296 round 12 review).
          const combat = (
            window as unknown as {
              __FCH_COMBAT__: {
                downedRings(): number[];
                downedOutlines(): number[];
                useRing(): boolean;
              };
            }
          ).__FCH_COMBAT__;
          const drawn = combat.downedRings().length + combat.downedOutlines().length;
          const badge = marker?.querySelector<HTMLElement>('[class*="badge"]');
          const stem = marker?.querySelector<HTMLElement>('[class*="stem"]');
          out.push({
            mode: marker?.dataset.mode ?? '',
            ground: drawn > 0,
            look: marker?.dataset.ground ?? '',
            useRing: combat.useRing(),
            disc: badge && visible ? box(badge.getBoundingClientRect()) : null,
            edge: marker?.dataset.edge === 'true',
            stem: stem ? stem.getBoundingClientRect().height : 0,
            words: (marker?.textContent ?? '').trim(),
            near: marker?.dataset.near === 'true',
            rows: Array.from(
              document.querySelectorAll('[data-testid="downed-row"]'),
              (r) => r.textContent ?? '',
            ),
            controls: Array.from(
              document.querySelectorAll<HTMLElement>(
                '[data-touch-button], [data-testid="touch-stick"]',
              ),
            )
              // A button drawn at all, dim or not (round 9: Use while the player is down).
              .filter(
                (el) =>
                  el.dataset.touchButton === undefined ||
                  el.dataset.visible === 'true' ||
                  Number(getComputedStyle(el).opacity) > 0,
              )
              .map((el) => ({
                id: el.dataset.touchButton ?? el.dataset.testid ?? el.className,
                box: box(el.getBoundingClientRect()),
              })),
          });
          if (out.length >= n) done(out);
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    count,
  );
}

/** Frames sampled at each step of the turn (CHECK 4: a third of the second it took). */
const TURN_FRAMES = 20;

const overlap = (a: Rect, b: Rect) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

async function touch(
  cdp: CDPSession,
  type: 'touchStart' | 'touchMove' | 'touchEnd',
  x: number,
  y: number,
) {
  await cdp.send('Input.dispatchTouchEvent', {
    type,
    touchPoints: type === 'touchEnd' ? [] : [{ x, y, id: 2, radiusX: 4, radiusY: 4, force: 1 }],
  });
}

for (const [name, device] of [
  ['iPhone 13 portrait', devices['iPhone 13']],
  ['iPhone 13 landscape', devices['iPhone 13 landscape']],
] as const) {
  test(`${name}: a downed teammate close by gets a ground ring, else a disc; words at the top`, async ({
    browser,
  }) => {
    test.setTimeout(240_000);
    const { defaultBrowserType: _b, ...dev } = device;
    const context = await browser.newContext({ ...dev });
    const page = await context.newPage();
    try {
      await page.goto('/?kit=1&spar=1');
      await acceptContentWarning(page);
      await page.getByTestId('menu-single-player').tap();
      await expect(page.getByTestId('touch-jump')).toBeVisible({ timeout: 90_000 });
      await expect(
        page.locator('[data-testid="status-markers"] [data-layout="ring"]').first(),
      ).toBeAttached({
        timeout: 90_000,
      });
      const vp = page.viewportSize()!;
      const cdp = await context.newCDPSession(page);
      // Open ground right of the middle, away from every control.
      const y = Math.round(vp.height * 0.42);
      const x0 = Math.round(vp.width * 0.45);
      const stroke = Math.round(vp.width * 0.25);
      let seen = 0;
      let grounds = 0;
      let edges = 0;
      let covering = 0;
      let outlines = 0;
      // #397, the supervisor: each stem counted by its length (see the walk-away test below).
      const stems = { upTo150: 0, upTo300: 0, longest: 0 };
      // About 0.0075 rad a point: 8 strokes turn well past half a circle.
      for (let turn = 0; turn <= 8; turn++) {
        if (turn > 0) {
          await touch(cdp, 'touchStart', x0, y);
          for (let i = 1; i <= 6; i++) await touch(cdp, 'touchMove', x0 + (stroke * i) / 6, y);
          await touch(cdp, 'touchEnd', 0, 0);
        }
        await page.waitForTimeout(250);
        // CHECK 4 (the supervisor): 20 frames a turn, not 60. On a software renderer a frame
        // takes about 0.3 s, and 9 turns of 60 ran past the 240 s limit; 20 still span the
        // disc's 150 ms ease many times over.
        for (const [i, f] of (await frames(page, TURN_FRAMES)).entries()) {
          if (f.mode === 'ground') {
            // Close by: the ring on the ground, and no disc or arrow at all.
            grounds++;
            if (f.look === 'outline') outlines++;
            expect(f.ground, `turn ${turn}, frame ${i}: the ground ring or outline`).toBe(true);
            expect(f.disc, `turn ${turn}, frame ${i}: no disc`).toBeNull();
            // One mark for a downed teammate (#397 review of the e9d2993c set): the pink ring or
            // outline, never Use's own ring as well (orange inside pink, or drawn across the body).
            expect(f.useRing, `turn ${turn}, frame ${i}: no Use ring round the body`).toBe(false);
            continue;
          }
          expect(f.ground, `turn ${turn}, frame ${i}: no ground ring off it`).toBe(false);
          if (!f.disc) continue;
          seen++;
          const where = `turn ${turn}, frame ${i}: disc ${JSON.stringify(f.disc)}`;
          expect(f.disc.left, `${where} inside the left edge`).toBeGreaterThanOrEqual(0);
          expect(f.disc.top, `${where} inside the top`).toBeGreaterThanOrEqual(0);
          expect(f.disc.right, `${where} inside the right edge`).toBeLessThanOrEqual(vp.width);
          expect(f.disc.bottom, `${where} inside the bottom`).toBeLessThanOrEqual(vp.height);
          expect(f.disc.right - f.disc.left, `${where} about 44 pt`).toBeCloseTo(44, 0);
          // #397, the supervisor's forms: over the body or at the side, always named, with the distance.
          // Within 3 m but out of the picture (behind the player): the side form names them
          // without a distance (marker-form.test, "within 3 m in the picture").
          if (f.near) expect(f.words, `${where} names them`).toBe('Sparring teen');
          else
            expect(f.words, `${where} names them with the distance`).toMatch(
              /Sparring teen\s*\d+ m/,
            );
          expect(f.rows, `${where} one row at the top`).toHaveLength(1);
          expect(f.rows[0], `${where} the row`).toMatch(/Sparring teen\s*\d+:\d\d\s*\d+ m/);
          if (f.edge) {
            edges++;
            for (const c of f.controls)
              expect(overlap(f.disc, c.box), `${where} off ${c.id} ${JSON.stringify(c.box)}`).toBe(
                false,
              );
          } else {
            // Round 12: the disc starts clear above the body and rises (120 px more at most)
            // rather than cover a control; while it eases there (about 150 ms) a frame or two may
            // still touch one, never a run of them.
            expect(
              f.stem,
              `${where} a stem over the body, and 120 px more at most`,
            ).toBeLessThanOrEqual(300);
            if (f.stem <= 150.5) stems.upTo150++;
            else {
              stems.upTo300++;
              note(`${where}: a ${f.stem.toFixed(1)} px stem`);
            }
            stems.longest = Math.max(stems.longest, f.stem);
            const on = f.controls.find((c) => overlap(f.disc!, c.box));
            covering = on ? covering + 1 : 0;
            expect(covering, `${where} not left on ${on?.id}`).toBeLessThan(12);
          }
        }
      }
      note(
        `${name}: ${grounds} ground frames (${outlines} lit outline), ${seen} with the disc, ${edges} on the edge`,
      );
      note(
        `${name}: stems ≤150 px ${stems.upTo150}, 150-300 px ${stems.upTo300}; longest ${stems.longest.toFixed(1)} px`,
      );
      // The teen goes down at the player's feet: the ground ring while their body is in view.
      expect(grounds, 'the ground ring was drawn').toBeGreaterThan(10);
      expect(grounds + seen, 'the marker was drawn').toBeGreaterThan(20);
      // Upright, the teen at the player's feet never leaves a tall view, so the edge is not
      // reached every run; sideways it is (and its placement is unit-tested in comms.test.tsx).
    } finally {
      await context.close();
    }
  });

  // #397 blind review of 6b8eaa8b, point 1: the teen is drawn at 0.88 and the pink ring behind
  // them shone through. Their torso looks the same with the ring drawn and hidden, at every step
  // of the turn.
  // In two halves of the turn (#397 gate: five shots a spot, 24 spots upright, came to 220-238 s
  // in one test, at the edge of its 240 s). Each half turns the same way from the start; the
  // second shoots only from turn 5, so together they take every shot and check the one test took.
  for (const [half, first, last] of [
    ['turns 0-4', 0, 4],
    ['turns 5-8', 5, 8],
  ] as const)
    test(`${name}: the pink ring never shows through the downed body (${half})`, async ({
      browser,
    }) => {
      test.setTimeout(240_000);
      const { defaultBrowserType: _b, ...dev } = device;
      const context = await browser.newContext({ ...dev });
      const page = await context.newPage();
      try {
        await page.goto('/?kit=1&spar=1');
        await acceptContentWarning(page);
        await page.getByTestId('menu-single-player').tap();
        await expect(page.getByTestId('touch-jump')).toBeVisible({ timeout: 90_000 });
        await expect(
          page.locator('[data-testid="status-markers"] [data-layout="ring"]').first(),
        ).toBeAttached({ timeout: 90_000 });
        const vp = page.viewportSize()!;
        const cdp = await context.newCDPSession(page);
        const y = Math.round(vp.height * 0.42);
        const x0 = Math.round(vp.width * 0.45);
        const stroke = Math.round(vp.width * 0.25);
        let checked = 0;
        for (let turn = 0; turn <= last; turn++) {
          if (turn > 0) {
            await touch(cdp, 'touchStart', x0, y);
            for (let i = 1; i <= 6; i++) await touch(cdp, 'touchMove', x0 + (stroke * i) / 6, y);
            await touch(cdp, 'touchEnd', 0, 0);
          }
          await page.waitForTimeout(400);
          if (turn < first) continue;
          const [f] = await frames(page, 1);
          if (f?.mode !== 'ground' || f.look !== 'ring') continue;
          // Where the torso is on the screen: the chest, and halfway from the hips to it.
          const spots = await page.evaluate(() => {
            const w = window as unknown as {
              __FCH__: {
                game: {
                  getState(): {
                    entities: Record<string, { kind?: string; player?: { name?: string } }>;
                    localEntityId?: number | null;
                  };
                };
              };
              __FCH_COMBAT__: {
                downedProbe(id: number): { hips: number[] | null; chest: number[] | null } | null;
              };
            };
            const s = w.__FCH__.game.getState();
            const teen = Object.entries(s.entities).find(
              ([id, e]) => +id !== s.localEntityId && e.kind === 'PLAYER',
            );
            const probe = teen ? w.__FCH_COMBAT__.downedProbe(+teen[0]) : null;
            if (!probe?.chest || !probe.hips) return [];
            const [cx, cy] = probe.chest as [number, number];
            const [hx, hy] = probe.hips as [number, number];
            return [
              [cx, cy],
              [(cx + hx) / 2, (cy + hy) / 2],
              [(cx + 3 * hx) / 4, (cy + 3 * hy) / 4],
            ];
          });
          // The game held still while the shots are taken: no time passes (the camera settling
          // after the turn, the body's breath) and the fire's flicker is pinned. Left running, the
          // first shot differed from the three after it (a pixel's red 98, 93, 94, 95: on, off, on,
          // off), which read as the ring (#397 gate on 1f5dc754).
          await page.evaluate(() =>
            Object.assign(window, { __FCH_HOLD__: true, __FCH_STEADY_LIGHTS__: true }),
          );
          // The first shot is of a held frame: on a software renderer a frame takes longer than
          // the waits below, and a shot of the frame before the hold differed in most pixels.
          const drawn = () =>
            page.evaluate(() =>
              (window as unknown as { __FCH_FRAMES__(): number }).__FCH_FRAMES__(),
            );
          const from = await drawn();
          await expect.poll(drawn, { timeout: 20_000 }).toBeGreaterThanOrEqual(from + 2);
          // The game alone: every page element hidden but the canvas.
          const hide = await page.addStyleTag({
            content:
              '* { visibility: hidden !important; } canvas { visibility: visible !important; }',
          });
          await page.waitForTimeout(100);
          // Each spot with the ring drawn, then the same frame with it hidden: behind a body at
          // 0.88 it showed as a faint pink shift (red and blue up, green not), not as pure pink.
          // The ring held at 0 or 1 (and its arc held still) until released with null.
          const ring = (v: number | null) =>
            page.evaluate(async (o) => {
              (
                window as unknown as { __FCH_TAGS__: { downedRingOpacity(v: number | null): void } }
              ).__FCH_TAGS__.downedRingOpacity(o);
              await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            }, v);
          const half = 4;
          const shown = spots.filter(
            ([sx, sy]) =>
              sx! - half >= 0 &&
              sy! - half >= 0 &&
              sx! + half <= vp.width &&
              sy! + half <= vp.height,
          );
          const clips = async () =>
            Promise.all(
              shown.map(async ([sx, sy]) =>
                (
                  await page.screenshot({
                    clip: { x: sx! - half, y: sy! - half, width: 2 * half, height: 2 * half },
                  })
                ).toString('base64'),
              ),
            );
          // Ring on, off, on, off: a pixel counts only where both "on" shots agree and both "off"
          // shots agree (a swinging arm over the spot between shots is not the ring).
          await ring(1);
          const on = await clips();
          await ring(0);
          const off = await clips();
          await ring(1);
          const again = await clips();
          await ring(0);
          const offAgain = await clips();
          // And with the body hidden: a pixel counts only where the body is drawn (a spot by the
          // head took in the ground past it, where the ring rightly shows; #397 gate on 1f5dc754).
          const bodyShown = (on: boolean) =>
            page.evaluate(async (on) => {
              const w = window as unknown as {
                __FCH__: {
                  game: {
                    getState(): {
                      entities: Record<string, { kind?: string }>;
                      localEntityId?: number | null;
                    };
                  };
                };
                __FCH_TAGS__: { bodyShown(id: number, on: boolean): void };
              };
              const s = w.__FCH__.game.getState();
              for (const [id, e] of Object.entries(s.entities))
                if (+id !== s.localEntityId && e.kind === 'PLAYER')
                  w.__FCH_TAGS__.bodyShown(+id, on);
              await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
            }, on);
          await bodyShown(false);
          const bare = await clips();
          await bodyShown(true);
          await ring(null);
          for (const [k, [sx, sy]] of shown.entries()) {
            const shift = await page.evaluate(
              async ([a, b, c2, d2, e2]) => {
                const read = async (b64: string) => {
                  const img = new Image();
                  img.src = `data:image/png;base64,${b64}`;
                  await img.decode();
                  const c = document.createElement('canvas');
                  c.width = img.width;
                  c.height = img.height;
                  const g = c.getContext('2d')!;
                  g.drawImage(img, 0, 0);
                  return g.getImageData(0, 0, c.width, c.height).data;
                };
                const [p, q, p2, q2, bareGround] = [
                  await read(a!),
                  await read(b!),
                  await read(c2!),
                  await read(d2!),
                  await read(e2!),
                ];
                const same = (x: Uint8ClampedArray, y: Uint8ClampedArray, i: number) =>
                  Math.abs(x[i]! - y[i]!) < 5 &&
                  Math.abs(x[i + 1]! - y[i + 1]!) < 5 &&
                  Math.abs(x[i + 2]! - y[i + 2]!) < 5;
                let n = 0;
                for (let i = 0; i < p.length; i += 4) {
                  // Both "on" shots alike and both "off" shots alike: nothing moved over it.
                  if (!same(p, p2, i) || !same(q, q2, i)) continue;
                  // The body is drawn here: hiding it changes the pixel.
                  if (same(q, bareGround, i)) continue;
                  const lifted = (x: Uint8ClampedArray, y: Uint8ClampedArray) => {
                    const dr = x[i]! - y[i]!;
                    const dg = x[i + 1]! - y[i + 1]!;
                    const db = x[i + 2]! - y[i + 2]!;
                    // Toward the ring's pink (240, 116, 111): red and blue up, well over green (a
                    // flicker of the fire's warm light lifts red and green together).
                    // Measured (#397 blind review of 6b8eaa8b, point 1): through the 0.88 body the
                    // ring lifted a torso pixel by up to (6, 2, 4); drawn after the body's depth,
                    // never more than (2, 1, 1).
                    return dr >= 4 && db >= 2 && dr - dg >= 3;
                  };
                  // The ring shows steadily, in both pairs: one shot alone lifted a pixel by 4 once
                  // while the ring stayed on (#397 gate on 1f5dc754).
                  if (lifted(p, q) && lifted(p2, q2)) n++;
                }
                return n;
              },
              [on[k], off[k], again[k], offAgain[k], bare[k]] as const,
            );
            checked++;
            expect(
              shift,
              `turn ${turn}: the ring shows through the torso at ${sx!.toFixed(0)},${sy!.toFixed(0)}`,
            ).toBe(0);
          }
          await hide.evaluate((el) => (el as Element).remove());
          await page.evaluate(() =>
            Object.assign(window, { __FCH_HOLD__: false, __FCH_STEADY_LIGHTS__: false }),
          );
        }
        note(`${name} (${half}): ${checked} torso spots checked`);
        expect(checked, 'the torso was checked with the ring drawn').toBeGreaterThan(2);
      } finally {
        await context.close();
      }
    });

  // Round 12 blind review: sideways at 7 m the stem's foot stood on empty ground, moved aside off
  // the local player whose body hid the teammate's. A foot is only ever drawn on the body.
  test(`${name}: walking away, the stem's foot is always on the teammate's body`, async ({
    browser,
  }) => {
    test.setTimeout(240_000);
    const { defaultBrowserType: _b, ...dev } = device;
    const context = await browser.newContext({ ...dev });
    const page = await context.newPage();
    // #397 gate: twice, inside the whole suite only, the player never moved. What the page saw
    // (focus lost, a pointer cancelled) is kept, so a failure says why.
    await page.addInitScript(() => {
      const log: string[] = [];
      (window as unknown as { __walkEvents: string[] }).__walkEvents = log;
      for (const type of ['blur', 'focus', 'pointerdown', 'pointerup', 'pointercancel'])
        window.addEventListener(
          type,
          () => log.push(`${type}@${Math.round(performance.now())}`),
          true,
        );
    });
    try {
      await page.goto('/?kit=1&spar=1');
      await acceptContentWarning(page);
      await page.getByTestId('menu-single-player').tap();
      await expect(page.getByTestId('touch-jump')).toBeVisible({ timeout: 90_000 });
      await expect(page.getByTestId('downed-row').first()).toBeAttached({ timeout: 90_000 });
      const cdp = await context.newCDPSession(page);
      // #397 gate: the walk once caught on the teen's body for good. What decides a walk is kept
      // at the start and the end (ticks, commands held back, server and predicted place, bodies
      // near), so a failure names its cause.
      await page.evaluate(() => {
        const w = window as unknown as {
          __FCH_SESSION__: {
            sendInput(c: { tick: number; yaw: number }): void;
            pausedNow: boolean;
            reconnectingNow: boolean;
            worldWaiting: boolean;
          };
          __walkInputs: { handed: number; held: number; yaw: number };
        };
        const session = w.__FCH_SESSION__;
        const log = { handed: 0, held: 0, yaw: 0 };
        w.__walkInputs = log;
        const send = session.sendInput.bind(session);
        session.sendInput = (c) => {
          log.handed++;
          if (session.reconnectingNow || session.pausedNow || session.worldWaiting) log.held++;
          log.yaw = c.yaw;
          send(c);
        };
      });
      const probe = () =>
        page.evaluate(() => {
          const w = window as unknown as {
            __FCH__: {
              game: {
                getState(): {
                  tick: number;
                  paused: boolean;
                  localEntityId: number;
                  entities: Record<
                    string,
                    {
                      transform?: { x: number; z: number };
                      player?: { downed?: unknown };
                      enemy?: unknown;
                    }
                  >;
                };
              };
              pauseReasons(): readonly string[];
            };
            __FCH_SESSION__: {
              worldWaitsForShown: boolean;
              prediction: { current?: { x: number; z: number } } | null;
            };
            __walkInputs: { handed: number; held: number; yaw: number };
          };
          const s = w.__FCH__.game.getState();
          const me = s.entities[s.localEntityId];
          const at = me?.transform;
          const r2 = (n: number) => Math.round(n * 100) / 100;
          const p = w.__FCH_SESSION__.prediction?.current;
          const teen = Object.values(s.entities).find(
            (e) => e !== me && e.player?.downed,
          )?.transform;
          return {
            tick: s.tick,
            held: w.__walkInputs.handed
              ? `${w.__walkInputs.held}/${w.__walkInputs.handed}`
              : 'none sent',
            paused: s.paused ? w.__FCH__.pauseReasons().join(',') || 'yes' : 'no',
            world: w.__FCH_SESSION__.worldWaitsForShown ? 'waits' : 'shown',
            server: at ? [r2(at.x), r2(at.z)] : null,
            predicted: p ? [r2(p.x), r2(p.z)] : null,
            // Every other body within 1.5 m, centre to centre (two capsule radii are 0.7 m).
            near: Object.entries(s.entities)
              .filter(([k, e]) => +k !== s.localEntityId && e.transform && at)
              .map(([, e]) => ({
                d: r2(Math.hypot(e.transform!.x - at!.x, e.transform!.z - at!.z)),
                kind: e.player?.downed
                  ? 'downed'
                  : e.player
                    ? 'player'
                    : e.enemy
                      ? 'enemy'
                      : 'other',
              }))
              .filter((e) => e.d < 1.5)
              .map((e) => `${e.kind} ${e.d}`),
            // Not in the note: the walk is aimed with these.
            yaw: w.__walkInputs.yaw,
            at: at ? ([at.x, at.z] as [number, number]) : null,
            teen: teen ? ([teen.x, teen.z] as [number, number]) : null,
          };
        });
      const startProbe = await probe();
      const stick = (await page.getByTestId('touch-stick').boundingBox())!;
      const sx = stick.x + stick.width / 2;
      const sy = stick.y + stick.height / 2;
      // Back away past the teen (to one side, so the body, drawn straight ahead, is not hidden
      // behind the player: #397 point A), the camera behind.
      const under = await page.evaluate(
        ([x, y]) => {
          const el = document.elementFromPoint(x, y) as HTMLElement | null;
          const named = el?.closest<HTMLElement>('[data-testid],[data-touch-button]');
          const tag = named?.dataset.testid ?? named?.dataset.touchButton ?? 'nothing named';
          return `${tag} (${el?.tagName.toLowerCase() ?? 'none'}) at ${Math.round(performance.now())}`;
        },
        [sx, sy] as const,
      );
      await cdp.send('Input.dispatchTouchEvent', {
        type: 'touchStart',
        touchPoints: [{ x: sx, y: sy, id: 1 }],
      });
      // Back past the teen, so the camera (behind) keeps the body in the picture: the most
      // backward way whose path clears the body by 0.9 m or more (two capsule radii and a
      // margin), by the camera's sides (the stick is camera-relative: forward -sin/-cos of the
      // yaw, right cos/-sin). The teen lies between the player and the camera; the fixed pull
      // before (down, a little left) walked into the body and caught on it (#397 gate).
      const away = (() => {
        const { yaw, at, teen } = startProbe;
        const pull = Math.atan2(-0.45, -0.9); // right, forward
        let turn = pull;
        if (at && teen) {
          const [wx, wz] = [teen[0] - at[0], teen[1] - at[1]];
          const tf = wx * -Math.sin(yaw) + wz * -Math.cos(yaw);
          const tr = wx * Math.cos(yaw) + wz * -Math.sin(yaw);
          const clear = (t: number) => {
            const [dr, df] = [Math.sin(t), Math.cos(t)];
            return tr * dr + tf * df <= 0 ? Infinity : Math.abs(tr * df - tf * dr);
          };
          const ways = Array.from({ length: 144 }, (_, k) => (k * Math.PI) / 72 - Math.PI);
          turn = ways
            .filter((t) => clear(t) >= 0.9)
            .reduce((best, t) => (Math.cos(t) < Math.cos(best) ? t : best), Math.PI / 2);
        }
        return { x: Math.sin(turn), y: -Math.cos(turn) };
      })();
      for (let i = 1; i <= 6; i++)
        await cdp.send('Input.dispatchTouchEvent', {
          type: 'touchMove',
          touchPoints: [
            { x: sx + (24.6 * away.x * i) / 6, y: sy + (24.6 * away.y * i) / 6, id: 1 },
          ],
        });
      const seen = { foot: 0, behind: 0, far: 0 };
      const walk = {
        first: null as number | null,
        last: -1,
        localDown: false,
        stickActive: 0,
        frames: 0,
      };
      // #397, the supervisor: a stem over 150 px reads as a line across the picture. Each stem
      // drawn is counted by its length: up to 150 px, the ordinary case; up to 300 only where no
      // nearer spot is clear; longer, never.
      const stems = { upTo150: 0, upTo300: 0, longer: 0, longest: 0 };
      let worst = 0;
      const t0 = Date.now();
      while (Date.now() - t0 < 20_000) {
        const f = await page.evaluate(() => {
          const w = window as unknown as {
            __FCH__: {
              game: {
                getState(): {
                  localEntityId: number;
                  entities: Record<
                    string,
                    {
                      transform?: { x: number; z: number };
                      player?: { downed?: unknown };
                    }
                  >;
                };
              };
            };
            __FCH_COMBAT__: {
              onScreen(id: number): [number, number] | null;
              downedProbe(id: number): { chest: [number, number] | null } | null;
            };
          };
          const s = w.__FCH__.game.getState();
          const me = s.entities[s.localEntityId]?.transform;
          const teen = Object.entries(s.entities).find(
            ([k, e]) => +k !== s.localEntityId && e.player?.downed,
          );
          const m = document.querySelector<HTMLElement>('[data-ping-type="status.downed"]');
          const stem = m?.querySelector<HTMLElement>('[class*="stem"]');
          const r = stem?.getBoundingClientRect();
          return {
            metres:
              me && teen?.[1].transform
                ? Math.hypot(me.x - teen[1].transform.x, me.z - teen[1].transform.z)
                : -1,
            hips: teen ? w.__FCH_COMBAT__.onScreen(+teen[0]) : null,
            chest: teen ? (w.__FCH_COMBAT__.downedProbe(+teen[0])?.chest ?? null) : null,
            mode: m?.dataset.mode ?? '',
            edge: m?.dataset.edge === 'true',
            behind: m?.dataset.behind === 'true',
            // The dot: the stem runs from the disc's middle to it in any direction (#397 forms:
            // over, beside or below), so it is the stem's end farthest from the disc.
            foot: (() => {
              const b = m?.querySelector<HTMLElement>('[class*="badge"]')?.getBoundingClientRect();
              if (!r || !b || r.height + r.width <= 2) return null;
              const [cx, cy] = [(b.left + b.right) / 2, (b.top + b.bottom) / 2];
              const ends: [number, number][] = [
                [r.left, r.top],
                [r.right, r.top],
                [r.left, r.bottom],
                [r.right, r.bottom],
              ];
              return ends.reduce((a, e) =>
                Math.hypot(e[0] - cx, e[1] - cy) > Math.hypot(a[0] - cx, a[1] - cy) ? e : a,
              );
            })(),
            stem: r ? r.height : 0,
            localDown: !!s.entities[s.localEntityId]?.player?.downed,
            stickActive:
              document.querySelector<HTMLElement>('[data-testid="touch-stick"] [data-active]')
                ?.dataset.active === 'true' ||
              document.querySelector<HTMLElement>('[data-testid="touch-stick"]')?.dataset.active ===
                'true',
          };
        });
        walk.first ??= f.metres;
        walk.last = f.metres;
        walk.localDown ||= f.localDown;
        if (f.stickActive) walk.stickActive++;
        walk.frames++;
        if (f.metres >= 7) seen.far++;
        if (f.mode === 'edge') {
          // #397 forms: where no pin spot over the body is clear (hidden behind the player,
          // or off the picture), the side form: the arrow, with no stem.
          seen.behind++;
          expect(f.edge, 'the side form: the arrow, with no stem').toBe(true);
        } else if (f.mode === 'stem' && f.foot && f.hips) {
          seen.foot++;
          if (f.stem <= 150.5) stems.upTo150++;
          else if (f.stem <= 300) stems.upTo300++;
          else stems.longer++;
          stems.longest = Math.max(stems.longest, f.stem);
          // At the body as drawn (#397 point A: the dot lay by the knee, 0.7 m from the chest; the
          // forms put it just above the body, never on it): within 30 px of the line from the hips
          // bone to the chest bone, drawn this frame.
          const [h, c] = [f.hips, f.chest ?? f.hips];
          const [vx, vy] = [c[0] - h[0], c[1] - h[1]];
          const k = Math.max(
            0,
            Math.min(
              1,
              ((f.foot[0] - h[0]) * vx + (f.foot[1] - h[1]) * vy) / (vx * vx + vy * vy || 1),
            ),
          );
          const off = Math.hypot(f.foot[0] - h[0] - k * vx, f.foot[1] - h[1] - k * vy);
          worst = Math.max(worst, off);
          expect(
            off,
            `${f.metres.toFixed(1)} m: foot ${f.foot}, hips ${f.hips}, chest ${f.chest}`,
          ).toBeLessThan(30);
        }
        if (seen.far > 10) break;
        await page.waitForTimeout(50);
      }
      const endProbe = await probe();
      const walked =
        startProbe.at && endProbe.at
          ? Math.hypot(endProbe.at[0] - startProbe.at[0], endProbe.at[1] - startProbe.at[1])
          : -1;
      const brief = ({ yaw: _y, at: _a, teen: _t, ...rest }: typeof startProbe) => rest;
      note(`${name}: at the start ${JSON.stringify(brief(startProbe))}`);
      note(`${name}: at the end ${JSON.stringify(brief(endProbe))}`);
      const events = await page.evaluate(() =>
        (window as unknown as { __walkEvents: string[] }).__walkEvents.slice(-12).join(' '),
      );
      note(
        `${name}: walked ${walked.toFixed(1)} m; from the teen ${walk.first?.toFixed(1)} → ${walk.last.toFixed(1)} m in ${walk.frames} frames; ` +
          `stick held in ${walk.stickActive}; local player down: ${walk.localDown}; ` +
          `under the press: ${under}; page events: ${events}`,
      );
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      note(
        `${name}: ${seen.foot} feet on the body (at most ${worst.toFixed(1)} px off hips to chest), ${seen.behind} beside the player`,
      );
      note(
        `${name}: stems ≤150 px ${stems.upTo150}, 150-300 px ${stems.upTo300}, over 300 px ${stems.longer}; longest ${stems.longest.toFixed(1)} px`,
      );
      expect(stems.longer, 'no stem over 300 px').toBe(0);
      expect(seen.far, 'walked to 7 m').toBeGreaterThan(10);
      // Fewer since #397 point A: the stem stands on the drawn chest, which backing away keeps
      // nearer the line behind the player than the sim's point (13 and 4 feet before; 2 to 3
      // upright and 15 to 18 sideways after, on the join). Each one drawn is checked above.
      expect(seen.foot + seen.behind, 'the stem form was drawn').toBeGreaterThan(0);
    } finally {
      await context.close();
    }
  });
}
