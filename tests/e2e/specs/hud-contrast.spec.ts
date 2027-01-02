import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #296: HUD text drawn straight on the world (the phase and its countdown, the game code, the
 * level) keeps a contrast of at least 4.5:1 (WCAG AA) against the pixels right around its
 * letters, whatever is behind it: a white cloud, bright leaves, or frames of the forest (#270).
 *
 * The real HUD is drawn over a backdrop in place of the game's canvas. For each text element,
 * three captures of its box find, pixel by pixel:
 * - where the letters are (drawn in magenta without their outline, against the bare backdrop);
 * - what is right around them: the HUD panel behind them (#296 round 3) over the backdrop,
 *   with the letters themselves left out.
 * The pixels touching a letter (its ring) are compared with the text's colour, brightest first
 * (the worst case for light text): at least 95% of them give 4.5:1, and none under 3:1 (WCAG's
 * floor for large text and controls). The few brightest are pixels a letter encloses, such as the
 * gap between a colon's dots, which no outline reaches at 1x.
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

interface GameHandles {
  __FCH__: {
    game: { setState(p: object): void; getState(): { lastXpGain: { seq: number } | null } };
  };
}

/** The text drawn on the world, by test id. */
const TEXT = ['phase', 'phase-time', 'game-code', 'xp-level', 'xp-amount'] as const;

/**
 * Parts of #270's forest frames with no HUD in them (the sky over the camp, sunlit canopy and a
 * pale sky through bare branches), each mirrored to fill the width.
 */
function backdrop(name: string): string {
  const file = fileURLToPath(new URL(`../fixtures/hud-backdrops/${name}.jpg`, import.meta.url));
  return `url(data:image/jpeg;base64,${readFileSync(file).toString('base64')}) center top / cover`;
}

const BACKGROUNDS: Record<string, string> = {
  white: '#ffffff',
  'mid-green': '#5b8c3a',
  'forest sky': backdrop('forest-sky'),
  'forest canopy': backdrop('forest-canopy'),
  'forest pale sky': backdrop('forest-pale'),
};

const MIN_CONTRAST = 4.5;
/** For every pixel touching a letter, the floor. */
const MIN_CONTRAST_ANY = 3;
/** How far from a letter a pixel still counts as "right around" it, px (its 8 neighbours). */
const RING = 1;
/** Room around the text's box for its ring. */
const PAD = RING + 2;

type Rgb = readonly [number, number, number];

function luminance([r, g, b]: Rgb): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

interface Pixels {
  width: number;
  height: number;
  data: number[];
}

/** A PNG's pixels, decoded by the page. */
async function decode(page: Page, png: Buffer): Promise<Pixels> {
  return page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    return {
      width: c.width,
      height: c.height,
      data: Array.from(ctx.getImageData(0, 0, c.width, c.height).data),
    };
  }, png.toString('base64'));
}

const MAGENTA: Rgb = [255, 0, 255];

/**
 * The luminance of every pixel right around the letters, brightest first. `around` is drawn
 * without the letters;
 * `magenta` and `bare` find them (magenta letters with no outline, and nothing, over the same
 * backdrop): a pixel at least half covered is part of a letter.
 */
function ringLuminance(
  around: Pixels,
  magenta: Pixels,
  bare: Pixels,
): { ring: number[]; letters: number } {
  const { width, height } = bare;
  const letter = new Uint8Array(width * height);
  let letters = 0;
  for (let i = 0; i < width * height; i++) {
    const o = i * 4;
    const bg: Rgb = [bare.data[o]!, bare.data[o + 1]!, bare.data[o + 2]!];
    const full = Math.hypot(MAGENTA[0] - bg[0], MAGENTA[1] - bg[1], MAGENTA[2] - bg[2]);
    const seen = Math.hypot(
      magenta.data[o]! - bg[0],
      magenta.data[o + 1]! - bg[1],
      magenta.data[o + 2]! - bg[2],
    );
    if (full > 0 && seen / full >= 0.5) {
      letter[i] = 1;
      letters++;
    }
  }
  const ring: number[] = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (letter[y * width + x]) continue;
      let near = false;
      for (let dy = -RING; dy <= RING && !near; dy++) {
        for (let dx = -RING; dx <= RING && !near; dx++) {
          const yy = y + dy;
          const xx = x + dx;
          if (yy >= 0 && yy < height && xx >= 0 && xx < width && letter[yy * width + xx])
            near = true;
        }
      }
      if (!near) continue;
      const o = (y * width + x) * 4;
      ring.push(luminance([around.data[o]!, around.data[o + 1]!, around.data[o + 2]!]));
    }
  }
  ring.sort((a, b) => b - a);
  return { ring, letters };
}

type Box = { x: number; y: number; width: number; height: number };

const LEGIBLE = '.hud-legible, .hud-legible *';
const MODES = {
  // What is right around the letters: backdrop, shade and outline, with no letters.
  around: `${LEGIBLE} { color: transparent !important; }`,
  // The letters alone, in magenta, with no outline.
  magenta: `${LEGIBLE} { color: #ff00ff !important; text-shadow: none !important; }`,
  // Neither: the bare backdrop and shade.
  bare: `${LEGIBLE} { color: transparent !important; text-shadow: none !important; }`,
} as const;
type Mode = keyof typeof MODES;

/** The element's text now (the countdown changes once a second). */
async function textOf(page: Page, key: string): Promise<string> {
  const [id, index] = key.split('#');
  return page.evaluate(
    ([testId, i]) => {
      const el = document.querySelector(`[data-testid="${testId}"]`);
      return (i === undefined ? el : el?.children[Number(i)])?.textContent ?? '';
    },
    [id!, index] as const,
  );
}

/**
 * The three captures of one text element, taken back to back and again if its text changed
 * meanwhile, so the letters found in one are the letters outlined in the other.
 */
async function captureAll(page: Page, key: string, box: Box): Promise<Record<Mode, Pixels>> {
  for (let attempt = 0; ; attempt++) {
    const before = await textOf(page, key);
    const out: Partial<Record<Mode, Pixels>> = {};
    for (const [mode, css] of Object.entries(MODES) as [Mode, string][]) {
      const tag = await page.addStyleTag({ content: css });
      out[mode] = await decode(page, await page.screenshot({ clip: box }));
      await tag.evaluate((el) => (el as HTMLElement).remove());
    }
    if ((await textOf(page, key)) === before || attempt >= 4) return out as Record<Mode, Pixels>;
  }
}

for (const [name, viewport, touch] of [
  ['desktop', { width: 1280, height: 720 }, false],
  ['phone upright', { width: 390, height: 844 }, true],
  ['phone sideways', { width: 844, height: 390 }, true],
] as const) {
  test.describe(name, () => {
    test.use({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 });

    test(`HUD text keeps ${MIN_CONTRAST}:1 against what is right around it (#296)`, async ({
      page,
    }) => {
      test.setTimeout(300_000);
      await page.goto('/');
      await acceptContentWarning(page);
      const start = page.getByTestId('menu-single-player');
      if (touch) await start.tap();
      else await start.click();
      await expect(page.getByTestId('game-hud')).toBeVisible();
      await expect(page.getByTestId('phase-time')).toBeVisible({ timeout: 60_000 });
      // A game code (as in multiplayer) and the XP bar awake, as portrait-hud.spec.ts does.
      await page.evaluate(() => {
        // The XP bar shows when XP changes (#296 round 3): a fresh award wakes it.
        // A real award: a gain of 0 is no change and no longer wakes it (#296 round 12, H).
        const game = (window as unknown as GameHandles).__FCH__.game;
        const seq = game.getState().lastXpGain?.seq ?? 0;
        game.setState({
          mode: 'MULTIPLAYER', // the menu shows the code in multiplayer (#296 round 6)
          gameCode: 'HKM234',
          lastXpGain: {
            seq: seq + 1,
            source: 'KILL',
            gained: 5,
            multiplier: 1,
            levelsGained: 0,
            level: 1,
          },
        });
      });
      // #296 round 5 review: on a phone the code lives in the menu once the game has started (its
      // contrast is checked there, on the menu's opaque panel, below); on a desktop it stays.
      const ids = touch ? TEXT.filter((id) => id !== 'game-code') : [...TEXT];
      if (touch) await expect(page.getByTestId('game-code')).toHaveCount(0);
      else await expect(page.getByTestId('game-code')).toBeVisible();
      await expect(page.getByTestId('xp-bar')).toHaveAttribute('data-shown', 'true');
      // Hold the XP bar awake and still, and draw the HUD over a backdrop.
      // The game draws into a 2 px canvas (#app shrunk: its renderer follows its container), so
      // the captures are quick, and a backdrop between #app and the HUD (#ui) covers it. The
      // canvas stays visible: hidden, its frames are never shown, software rendering backs them
      // up, and the browser's next page stalls on its first load.
      await page.addStyleTag({
        content: `
          [data-testid="xp-bar"] { opacity: 1 !important; visibility: visible !important;
                                   transition: none !important; }
          #app { position: fixed !important; width: 2px !important; height: 2px !important;
                 overflow: hidden !important; }`,
      });
      // The XP bar sleeps after a few seconds and stops keeping the guide card off it (#397); it
      // is held awake here, so it is marked to keep the guide card clear for the whole check.
      await page.evaluate(() =>
        document.querySelector('[data-testid="xp-bar"]')!.setAttribute('data-keep-clear', ''),
      );
      await page.evaluate(() => {
        const cover = document.createElement('div');
        cover.style.cssText =
          'position: fixed; inset: 0; background: var(--contrast-bg); pointer-events: none;';
        document.body.insertBefore(cover, document.getElementById('ui'));
      });
      note('in game, HUD over a backdrop');

      const colours = await page.evaluate((ids) => {
        const out: Record<string, number[]> = {};
        for (const id of ids) {
          const el = document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
          // The game code's lines (label, code, player count) are measured one by one.
          // (Its carved edge, #296 round 6, is drawn, not text.)
          const probes =
            id === 'game-code'
              ? Array.from(el?.children ?? []).filter((c) => !c.matches('.carved-edge'))
              : el
                ? [el]
                : [];
          probes.forEach((p, i) => {
            const m = getComputedStyle(p)
              .color.match(/\d+(\.\d+)?/g)!
              .map(Number);
            out[probes.length > 1 ? `${id}#${i}` : id] = m.slice(0, 3);
          });
        }
        return out;
      }, ids);
      expect(Object.keys(colours).length).toBeGreaterThanOrEqual(ids.length);

      const boxes: Record<string, Box> = {};
      for (const key of Object.keys(colours)) {
        const [id, index] = key.split('#');
        const box = await page.evaluate(
          ([testId, i, pad]) => {
            const el = document.querySelector(`[data-testid="${testId}"]`);
            const target = i === undefined ? el : el?.children[Number(i)];
            if (!target) return null;
            // The text's own box (a block element may be wider than its text), with room for its ring.
            const range = document.createRange();
            range.selectNodeContents(target);
            const r = range.getBoundingClientRect();
            return {
              x: r.x - pad,
              y: r.y - pad,
              width: r.width + 2 * pad,
              height: r.height + 2 * pad,
            };
          },
          [id!, index, PAD] as const,
        );
        expect(box, `${key} has a box`).not.toBeNull();
        boxes[key] = box!;
      }

      let worst = Infinity;
      let worstAny = Infinity;
      for (const [i, [bgName, bg]] of Object.entries(BACKGROUNDS).entries()) {
        await page.evaluate(
          (c) => document.documentElement.style.setProperty('--contrast-bg', c),
          bg,
        );
        // A fresh code each backdrop (the desktop card shows it; on a phone it is in the menu).
        await page.evaluate(
          (code) => {
            (window as unknown as GameHandles).__FCH__.game.setState({ gameCode: code });
          },
          `HKM23${i + 4}`,
        );
        if (!touch) await expect(page.getByTestId('game-code')).toBeVisible();
        const shots: Record<string, Record<Mode, Pixels>> = {};
        for (const [key, box] of Object.entries(boxes))
          shots[key] = await captureAll(page, key, box);
        for (const [key, colour] of Object.entries(colours)) {
          const s = shots[key]!;
          const { ring, letters } = ringLuminance(s.around, s.magenta, s.bare);
          expect(letters, `${key}: its letters are found`).toBeGreaterThan(10);
          const lText = luminance([colour[0]!, colour[1]!, colour[2]!]);
          const contrast = (l: number) => (Math.max(lText, l) + 0.05) / (Math.min(lText, l) + 0.05);
          // Brightest first: the pixel 5% of the way down the list, and the very brightest.
          const p95 = contrast(ring[Math.floor(ring.length * 0.05)]!);
          const any = contrast(ring[0]!);
          worst = Math.min(worst, p95);
          worstAny = Math.min(worstAny, any);
          note(
            `${key} over ${bgName}: ${p95.toFixed(2)}:1 (95% of its ring), ${any.toFixed(2)}:1 (all)`,
          );
          expect.soft(p95, `${key} over ${bgName}`).toBeGreaterThanOrEqual(MIN_CONTRAST);
          expect
            .soft(any, `${key} over ${bgName}, every pixel`)
            .toBeGreaterThanOrEqual(MIN_CONTRAST_ANY);
        }
      }
      note(`worst: ${worst.toFixed(2)}:1 (95% of a ring), ${worstAny.toFixed(2)}:1 (any pixel)`);
      if (touch) {
        // The code in the open menu, each of its lines against the menu's own opaque panel.
        await page.getByTestId('menu').tap();
        await expect(page.getByTestId('menu-code')).toBeVisible();
        const pairs = await page.evaluate(() => {
          const rgb = (c: string) =>
            c
              .match(/\d+(\.\d+)?/g)!
              .map(Number)
              .slice(0, 4);
          // The sheet's fill is its carved shape's (#296 round 6), drawn beside it.
          const shape = document.querySelector(
            '[data-testid="menu-scrim"] > .carved-edge path:not(.carved-shadow)',
          );
          const panel = rgb(
            shape
              ? getComputedStyle(shape).fill
              : getComputedStyle(document.querySelector('[data-testid="game-menu"]')!)
                  .backgroundColor,
          );
          return Array.from(document.querySelector('[data-testid="menu-code"]')!.children).map(
            (el) => ({ text: rgb(getComputedStyle(el).color), panel }),
          );
        });
        expect(pairs).toHaveLength(4); // label, code, players, Share (#296 round 6)
        for (const [i, { text, panel }] of pairs.entries()) {
          expect(panel.length === 3 || panel[3] === 1, 'the menu panel is opaque').toBe(true);
          const lt = luminance([text[0]!, text[1]!, text[2]!]);
          const lp = luminance([panel[0]!, panel[1]!, panel[2]!]);
          const c = (Math.max(lt, lp) + 0.05) / (Math.min(lt, lp) + 0.05);
          note(`menu-code#${i} on the menu panel: ${c.toFixed(2)}:1`);
          expect(c, `menu-code#${i} on the menu panel`).toBeGreaterThanOrEqual(MIN_CONTRAST);
        }
      }
    });
  });
}
