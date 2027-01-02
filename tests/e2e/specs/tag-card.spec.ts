import { devices, expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #296 round 8 review: upright, the "Flashlight Battery ×5" tag collapsed to a black bar about
 * 24 pt wide and 250 tall, its text hanging outside to the right. A fixed box placed near the
 * right edge shrank to the room left of it, its name broke between letters, and that narrow size
 * was measured and placed again.
 *
 * For the longest kit name, upright and sideways, the tag is held (`__FCH__.tag.pin`) with its
 * tail on every side (above, below, left and right of the object) and against both screen edges
 * and the middle. Each time: its text lies inside its card, the card is wider than tall, and the
 * size it measures does not shrink. Then the scene's own placement is checked the same way.
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

type Kind = 'ABOVE' | 'BELOW' | 'BESIDE_RIGHT' | 'BESIDE_LEFT';
interface Spot {
  kind: Kind;
  left: number;
  top: number;
  width: number;
  height: number;
  aimX: number;
  aimY: number;
  pointer: 'TAIL';
}
interface Rect {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
interface TagHandle {
  pin(spot: Spot | null): void;
  size(): { width: number; height: number };
}
type Win = { __FCH__: { tag: TagHandle } };

/**
 * Back a few steps away from the camp fire, the stick pulled straight down (#397, c1f2cd2c: Use
 * names the fire that is faced, "Camp fire · 12 min left", ahead of loose loot at the feet, so an
 * item dropped facing the fire is not the one named). Then the drop is the only thing in reach.
 */
async function backAway(page: Page): Promise<void> {
  const cdp = await page.context().newCDPSession(page);
  const stick = (await page.getByTestId('touch-stick').boundingBox())!;
  const sx = stick.x + stick.width / 2;
  const sy = stick.y + stick.height / 2;
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x: sx, y: sy, id: 1 }],
  });
  for (let i = 1; i <= 6; i++)
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: sx, y: sy + (40 * i) / 6, id: 1 }],
    });
  await page.waitForTimeout(3000);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await page.waitForTimeout(600);
  await cdp.detach();
}

/** Drop the pack's item with the longest label; returns that label. */
async function dropLongest(page: Page): Promise<string> {
  await page.getByTestId('open-inventory').tap();
  await expect(page.getByTestId('inventory')).toBeVisible();
  const cells = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('[data-testid^="inv-"]'))
      .filter((el) => /^inv-\d+$/.test(el.dataset.testid ?? ''))
      .map((el) => ({
        id: el.dataset.testid!,
        label: (el.getAttribute('aria-label') ?? el.title ?? el.textContent ?? '').trim(),
      }))
      .filter((c) => c.label),
  );
  const longest = cells.reduce((a, b) => (b.label.length > a.label.length ? b : a));
  await page.getByTestId(longest.id).focus();
  await page.keyboard.press('x');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('inventory')).toHaveCount(0);
  return longest.label;
}

/** The drawn tag: its button, its text (the glyphs' box) and its size as measured. */
async function drawn(page: Page) {
  return page.evaluate(() => {
    const box = (r: DOMRect) => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
    const tag = document.querySelector<HTMLElement>('[data-testid="interact-prompt"]');
    if (!tag) return null;
    const range = document.createRange();
    range.selectNodeContents(tag);
    return {
      button: box(tag.getBoundingClientRect()),
      text: box(range.getBoundingClientRect()),
      label: (tag.textContent ?? '').trim(),
      size: (window as unknown as Win).__FCH__.tag.size(),
    };
  });
}

/**
 * Every frame for `n` frames: the tag's measured size, its drawn shape's box (tail included) and
 * its text's box, when drawn.
 */
async function watch(page: Page, n: number) {
  return page.evaluate(
    (count) =>
      new Promise<
        {
          i: number;
          size: { width: number; height: number };
          shape: Rect | null;
          text: Rect | null;
        }[]
      >((done) => {
        const out: {
          i: number;
          size: { width: number; height: number };
          shape: Rect | null;
          text: Rect | null;
        }[] = [];
        const box = (r: DOMRect) => ({
          left: r.left,
          top: r.top,
          right: r.right,
          bottom: r.bottom,
        });
        const step = () => {
          const path = document.querySelector<SVGPathElement>(
            '[data-testid="interact-tag-shape"] path:not(.carved-shadow)',
          );
          const tag = document.querySelector<HTMLElement>('[data-testid="interact-prompt"]');
          let text: Rect | null = null;
          if (tag) {
            const range = document.createRange();
            range.selectNodeContents(tag);
            text = box(range.getBoundingClientRect());
          }
          out.push({
            i: out.length,
            size: (window as unknown as Win).__FCH__.tag.size(),
            shape: path ? box(path.getBoundingClientRect()) : null,
            text,
          });
          if (out.length >= count) done(out);
          else requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    n,
  );
}

/** Two frames: React draws the pinned spot and the tag measures itself. */
const frames = (page: Page) =>
  page.evaluate(
    () =>
      new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))),
  );

const inside = (inner: Rect, outer: Rect, slack = 1) =>
  inner.left >= outer.left - slack &&
  inner.top >= outer.top - slack &&
  inner.right <= outer.right + slack &&
  inner.bottom <= outer.bottom + slack;

for (const [name, device] of [
  ['iPhone 13 portrait', devices['iPhone 13']],
  ['iPhone 13 landscape', devices['iPhone 13 landscape']],
] as const) {
  test(`${name}: the long name's tag is a card round its text, on every side and edge`, async ({
    browser,
  }) => {
    test.setTimeout(180_000);
    const { defaultBrowserType: _b, ...dev } = device;
    const context = await browser.newContext({ ...dev });
    const page = await context.newPage();
    try {
      await page.goto('/?kit=1');
      await acceptContentWarning(page);
      await page.getByTestId('menu-single-player').tap();
      await expect(page.getByTestId('touch-jump')).toBeVisible({ timeout: 90_000 });
      await page.evaluate(() => document.fonts.ready);
      await backAway(page);
      const label = await dropLongest(page);
      await expect(
        page.getByTestId('interact-prompt').or(page.getByTestId('touch-use-name')).first(),
      ).toBeVisible({
        timeout: 10_000,
      });
      // The scene's own tag, every frame for two seconds from the drop: the size it measures
      // (also while no tag is drawn and Use carries the name) and the card it draws round the
      // text. The collapse was a size measured while unseen, one letter wide.
      const frames0 = await watch(page, 120);
      note(`${name}: dropped "${label}"; ${frames0.length} frames watched`);
      for (const f of frames0) {
        expect(
          f.size.width,
          `scene frame ${f.i}: measured wider than tall ${JSON.stringify(f.size)}`,
        ).toBeGreaterThan(f.size.height);
        if (f.shape && f.text)
          expect(
            inside(f.text, f.shape),
            `scene frame ${f.i}: text ${JSON.stringify(f.text)} inside its drawn card ${JSON.stringify(f.shape)}`,
          ).toBe(true);
      }
      const vw = page.viewportSize()!.width;
      const vh = page.viewportSize()!.height;
      const start = await page.evaluate(() => (window as unknown as Win).__FCH__.tag.size());
      note(`${name}: dropped "${label}", measured ${JSON.stringify(start)}`);

      // Against both edges and in the middle, with the tail on every side. The right edge comes
      // first: where the collapse began.
      const lefts = (w: number) => [vw - 8 - w, 8, (vw - w) / 2];
      const cases: { kind: Kind; at: number }[] = [];
      for (const at of [0, 1, 2])
        for (const kind of ['ABOVE', 'BELOW', 'BESIDE_RIGHT', 'BESIDE_LEFT'] as const)
          cases.push({ kind, at });
      for (const c of cases) {
        // Placed with the size it measured, as the scene does; then placed again with the size
        // it measures there, so a shrinking size would show.
        let size = await page.evaluate(() => (window as unknown as Win).__FCH__.tag.size());
        for (let pass = 0; pass < 2; pass++) {
          const left = lefts(size.width)[c.at]!;
          const top = Math.round(vh * 0.45);
          const mid = { x: left + size.width / 2, y: top + size.height / 2 };
          const aim = {
            ABOVE: { x: mid.x, y: top + size.height + 14 },
            BELOW: { x: mid.x, y: top - 14 },
            BESIDE_RIGHT: { x: left - 14, y: mid.y },
            BESIDE_LEFT: { x: left + size.width + 14, y: mid.y },
          }[c.kind];
          const spot: Spot = {
            kind: c.kind,
            left,
            top,
            ...size,
            aimX: aim.x,
            aimY: aim.y,
            pointer: 'TAIL',
          };
          await page.evaluate((s) => (window as unknown as Win).__FCH__.tag.pin(s), spot);
          await frames(page);
          const d = (await drawn(page))!;
          expect(d, `${c.kind} at ${c.at}: a tag is drawn`).not.toBeNull();
          const card = { left, top, right: left + size.width, bottom: top + size.height };
          const where = `${c.kind}, ${['right edge', 'left edge', 'middle'][c.at]}, pass ${pass + 1}`;
          expect(d.label, where).toContain(label.replace(/\s*[,×]\s*\d+$/, ''));
          expect(
            inside(d.text, card),
            `${where}: text ${JSON.stringify(d.text)} inside card ${JSON.stringify(card)}`,
          ).toBe(true);
          expect(inside(d.button, card), `${where}: button inside card`).toBe(true);
          expect(size.width, `${where}: card wider than tall`).toBeGreaterThan(size.height);
          expect(d.size.width, `${where}: measured width never shrinks`).toBeGreaterThanOrEqual(
            start.width - 1,
          );
          expect(d.size.width, `${where}: measured wider than tall`).toBeGreaterThan(d.size.height);
          size = d.size;
        }
      }

      // Handed back to the scene (the unseen tag measures again first): the same checks.
      await page.evaluate(() => (window as unknown as Win).__FCH__.tag.pin(null));
      for (const f of await watch(page, 60)) {
        expect(f.size.width, `after pin, frame ${f.i}: measured wider than tall`).toBeGreaterThan(
          f.size.height,
        );
        if (f.shape && f.text)
          expect(inside(f.text, f.shape), `after pin, frame ${f.i}: text inside card`).toBe(true);
      }
    } finally {
      await context.close();
    }
  });
}
