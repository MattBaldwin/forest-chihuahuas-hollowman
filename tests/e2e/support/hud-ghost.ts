import { expect, type Page } from '@playwright/test';

/**
 * The owner's iPhone (WebKit, 229333eb, upright): where the vitals card faded out, a pale square
 * with a soft dark shadow along its top and left stayed on the sky, and while the card showed, a
 * faint square halo stuck out round its carved edge. Over leaves it could not be seen, so this
 * looks over a flat sky colour: everything but the card (and the elements that hold it) is made
 * transparent, the world's canvas included, and the page behind is the sky.
 */
export const SKY = [188, 215, 234] as const;

/** Everything but the vitals card and its ancestors, transparent; the page the sky colour. */
export async function isolateVitals(page: Page): Promise<void> {
  await page.addStyleTag({
    content: `
      html, body { background: rgb(${SKY.join(' ')}) !important; }
      body *:not(:has([data-testid='vitals'])):not([data-testid='vitals']):not([data-testid='vitals'] *) {
        opacity: 0 !important;
      }
    `,
  });
}

interface Clip {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The largest difference from the sky of any pixel in `clip` (CSS px, cut to the viewport). */
async function worstIn(page: Page, want: Clip): Promise<number> {
  const vp = page.viewportSize()!;
  const x = Math.max(0, Math.floor(want.x));
  const y = Math.max(0, Math.floor(want.y));
  const width = Math.min(vp.width, Math.ceil(want.x + want.width)) - x;
  const height = Math.min(vp.height, Math.ceil(want.y + want.height)) - y;
  if (width < 1 || height < 1) return 0;
  const png = await page.screenshot({ clip: { x, y, width, height } });
  return page.evaluate(
    async ({ b64, sky }) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext('2d')!;
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, c.width, c.height).data;
      let worst = 0;
      for (let i = 0; i < d.length; i += 4)
        for (let k = 0; k < 3; k++) worst = Math.max(worst, Math.abs(d[i + k]! - sky[k]!));
      return worst;
    },
    { b64: png.toString('base64'), sky: [...SKY] },
  );
}

async function cardBox(page: Page) {
  return (await page.getByTestId('vitals').boundingBox())!;
}

/** The card's box and 16 px round it: all that a ghost could cover. */
async function worstOverCard(page: Page): Promise<number> {
  const b = await cardBox(page);
  return worstIn(page, { x: b.x - 16, y: b.y - 16, width: b.width + 32, height: b.height + 32 });
}

/** The card shown or faded, as the HUD sets it, then the fade's 600 ms and some. */
export async function setShown(page: Page, shown: boolean): Promise<void> {
  // Set on the element: at full health the HUD does not draw again, so it stays as set.
  await page
    .getByTestId('vitals')
    .evaluate((el, s) => (el.dataset.shown = s ? 'true' : 'false'), shown);
  await page.waitForTimeout(900);
}

/** The whole check: hidden paints nothing; shown, nothing beyond its shadow; faded again, nothing. */
export async function expectNoGhost(page: Page): Promise<void> {
  await isolateVitals(page);
  await expect(page.getByTestId('vitals')).toHaveAttribute('data-shown', 'false', {
    timeout: 30_000,
  });
  await page.waitForTimeout(900);
  expect(await worstOverCard(page), 'nothing of the hidden card is painted').toBeLessThanOrEqual(2);

  await setShown(page, true);
  // The shadow reaches 2 px down and 4.5 px out: from 8 px out round the card, only sky.
  const b = await cardBox(page);
  for (const band of [
    { x: b.x - 16, y: b.y - 16, width: b.width + 32, height: 8 },
    { x: b.x - 16, y: b.y + b.height + 8, width: b.width + 32, height: 8 },
    { x: b.x - 16, y: b.y - 8, width: 8, height: b.height + 16 },
    { x: b.x + b.width + 8, y: b.y - 8, width: 8, height: b.height + 16 },
  ])
    expect(await worstIn(page, band), 'no halo round the shown card').toBeLessThanOrEqual(2);

  await setShown(page, false);
  expect(await worstOverCard(page), 'nothing left where the card faded').toBeLessThanOrEqual(2);
  expect(
    await page.getByTestId('vitals').evaluate((el) => getComputedStyle(el).visibility),
    'a faded card is hidden, not only transparent',
  ).toBe('hidden');
}

/**
 * No carved shape or prompt tag draws its shadow with a CSS filter (a layer of its own in WebKit,
 * with a square region): only the shadow's own path inside the SVG has one, an SVG blur
 * (`CarvedShadow`), and every shape has that shadow.
 */
export async function expectNoFilterShadows(page: Page): Promise<void> {
  const seen = await page.evaluate(() => {
    const shapes = Array.from(
      document.querySelectorAll('.carved-edge, [data-testid="interact-tag-shape"]'),
    );
    const filtered = shapes
      .flatMap((svg) => [svg, ...Array.from(svg.querySelectorAll('path:not(.carved-shadow)'))])
      .map((el) => getComputedStyle(el).filter)
      .filter((f) => f !== 'none');
    const unshadowed = shapes.filter((svg) => !svg.querySelector('path.carved-shadow')).length;
    const blurs = Array.from(document.querySelectorAll('path.carved-shadow')).map((p) => {
      const id = /url\("?#([^")]+)"?\)/.exec(getComputedStyle(p).filter)?.[1];
      return id ? document.getElementById(id)?.querySelector('feGaussianBlur') !== null : false;
    });
    return { shapes: shapes.length, filtered, unshadowed, blurs };
  });
  expect(seen.shapes, 'carved shapes on screen').toBeGreaterThan(0);
  expect(seen.filtered, 'carved shapes draw their shadow in the shape, not with a filter').toEqual(
    [],
  );
  expect(seen.unshadowed, 'every carved shape has its shadow').toBe(0);
  expect(seen.blurs.every(Boolean), "each shadow is the shape's own path, blurred").toBe(true);
}
