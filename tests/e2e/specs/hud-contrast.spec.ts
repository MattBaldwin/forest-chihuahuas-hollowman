import { expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #296: HUD text drawn straight on the world (the phase and its countdown, the game code, the
 * level) keeps a contrast of at least 4.5:1 (WCAG AA) when the world behind it is a white cloud
 * or bright leaves. The real HUD is drawn over a flat colour in place of the game's canvas. For
 * each text element, the text is hidden and the background drawn under its box (its scrim
 * included, its text shadow not) is captured; the brightest pixel there is compared with the
 * text's colour. Measuring against the brightest pixel is the worst case for light text.
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

interface GameHandles {
  __FCH__: { game: { setState(p: object): void } };
}

/** The text drawn on the world, by test id. */
const TEXT = ['phase', 'phase-time', 'game-code', 'xp-level', 'xp-amount'] as const;

/** White cloud and a mid-green canopy in bright light (#296). */
const BACKGROUNDS = { white: '#ffffff', 'mid-green': '#5b8c3a' } as const;

const MIN_CONTRAST = 4.5;

function luminance([r, g, b]: readonly number[]): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r!) + 0.7152 * lin(g!) + 0.0722 * lin(b!);
}

/** The brightest pixel's luminance in a PNG, decoded by the page. */
async function brightest(page: Page, png: Buffer): Promise<number> {
  const pixels = await page.evaluate(async (b64) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const ctx = c.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    return Array.from(ctx.getImageData(0, 0, c.width, c.height).data);
  }, png.toString('base64'));
  let max = 0;
  for (let i = 0; i < pixels.length; i += 4)
    max = Math.max(max, luminance([pixels[i]!, pixels[i + 1]!, pixels[i + 2]!]));
  return max;
}

for (const [name, viewport, touch] of [
  ['desktop', { width: 1280, height: 720 }, false],
  ['phone upright', { width: 390, height: 844 }, true],
  ['phone sideways', { width: 844, height: 390 }, true],
] as const) {
  test.describe(name, () => {
    test.use({ viewport, hasTouch: touch, isMobile: touch, deviceScaleFactor: 1 });

    test(`HUD text keeps ${MIN_CONTRAST}:1 over white and green (#296)`, async ({ page }) => {
      await page.goto('/');
      await acceptContentWarning(page);
      const start = page.getByTestId('menu-single-player');
      if (touch) await start.tap();
      else await start.click();
      await expect(page.getByTestId('game-hud')).toBeVisible();
      await expect(page.getByTestId('phase-time')).toBeVisible({ timeout: 60_000 });
      // A game code (as in multiplayer) and the XP bar awake, as portrait-hud.spec.ts does.
      await page.evaluate(() => {
        (window as unknown as GameHandles).__FCH__.game.setState({ gameCode: 'HKM234' });
        window.dispatchEvent(new KeyboardEvent('keydown', { key: 'F13' }));
      });
      await expect(page.getByTestId('game-code')).toBeVisible();
      await expect(page.getByTestId('xp-bar')).toHaveAttribute('data-shown', 'true');
      // Hold the XP bar awake and still, and draw the HUD over a flat colour.
      await page.addStyleTag({
        content: `
          [data-testid="xp-bar"] { opacity: 1 !important; transition: none !important; }
          canvas { visibility: hidden !important; }
          html, body { background: var(--contrast-bg) !important; }`,
      });
      note('in game, HUD over a flat colour');

      const colours = await page.evaluate((ids) => {
        const out: Record<string, number[]> = {};
        for (const id of ids) {
          const el = document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
          // The game code's own colour is its value's; its labels are measured by their colour.
          const probes = id === 'game-code' ? Array.from(el?.children ?? []) : el ? [el] : [];
          probes.forEach((p, i) => {
            const m = getComputedStyle(p)
              .color.match(/\d+(\.\d+)?/g)!
              .map(Number);
            out[probes.length > 1 ? `${id}#${i}` : id] = m.slice(0, 3);
          });
        }
        return out;
      }, TEXT);
      expect(Object.keys(colours).length).toBeGreaterThanOrEqual(TEXT.length);

      for (const [bgName, bg] of Object.entries(BACKGROUNDS)) {
        await page.evaluate(
          (c) => document.documentElement.style.setProperty('--contrast-bg', c),
          bg,
        );
        // Hide the text (and its shadow) to see only what is behind it.
        const hide = await page.addStyleTag({
          content: `.hud-legible, .hud-legible * { color: transparent !important; text-shadow: none !important; }`,
        });
        await page.waitForTimeout(100);
        for (const [key, colour] of Object.entries(colours)) {
          const [id, index] = key.split('#');
          const box = await page.evaluate(
            ([testId, i]) => {
              const el = document.querySelector(`[data-testid="${testId}"]`);
              const target = i === undefined ? el : el?.children[Number(i)];
              if (!target) return null;
              // The text's own box (a block element may be wider than its text).
              const range = document.createRange();
              range.selectNodeContents(target);
              const r = range.getBoundingClientRect();
              return { x: r.x, y: r.y, width: r.width, height: r.height };
            },
            [id!, index] as const,
          );
          expect(box, `${key} has a box`).not.toBeNull();
          const png = await page.screenshot({ clip: box! });
          const lBg = await brightest(page, png);
          const lText = luminance(colour);
          const ratio = (Math.max(lText, lBg) + 0.05) / (Math.min(lText, lBg) + 0.05);
          note(`${key} over ${bgName}: ${ratio.toFixed(2)}:1`);
          expect(ratio, `${key} over ${bgName}`).toBeGreaterThanOrEqual(MIN_CONTRAST);
        }
        await hide.evaluate((el) => (el as HTMLElement).remove());
      }
    });
  });
}
