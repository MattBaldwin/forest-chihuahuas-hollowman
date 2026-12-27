import { expect, test, type Page } from '@playwright/test';
import { dumpDiagnostics, note, resetDiagnostics, watchPage } from '../support/diagnostics';
import { acceptContentWarning } from '../support/players';

/**
 * #326: the look trial (`?look=trial`) is really drawn. A shader that throws as it is built leaves
 * the page up, the HUD working and every rule running, over a picture that never comes: only the
 * picture itself tells. So this looks at it, on an iPhone 13 held upright and turned sideways: the
 * player stands where the camera frames them, on lit ground.
 */

test.beforeEach(() => resetDiagnostics());
// eslint-disable-next-line no-empty-pattern -- Playwright needs the fixtures pattern before testInfo
test.afterEach(async ({}, testInfo) => dumpDiagnostics(testInfo, { timing: true }));

/** A part of the picture, in CSS px. */
interface Area {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface Seen {
  /** The share of it that is the red of the player's shirt. */
  shirt: number;
  /** How light it is on average, and how much that varies from place to place (0 to 255). */
  light: number;
  varies: number;
}

/** What the picture shows in an area, without the HUD. */
async function look(page: Page, area: Area): Promise<Seen> {
  const png = await page.screenshot({
    clip: area,
    scale: 'css',
    style: '[data-testid="game-hud"] { opacity: 0 !important; }',
  });
  return page.evaluate(async (data) => {
    const image = new Image();
    image.src = `data:image/png;base64,${data}`;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const g = canvas.getContext('2d')!;
    g.drawImage(image, 0, 0);
    const p = g.getImageData(0, 0, image.width, image.height).data;
    const n = p.length / 4;
    let [shirt, sum, squares] = [0, 0, 0];
    for (let i = 0; i < p.length; i += 4) {
      const [r, gr, b] = [p[i]!, p[i + 1]!, p[i + 2]!];
      if (r > 90 && r > 2.2 * gr && r > 2.2 * b) shirt++;
      const light = 0.2126 * r + 0.7152 * gr + 0.0722 * b;
      sum += light;
      squares += light * light;
    }
    const light = sum / n;
    return { shirt: shirt / n, light, varies: Math.sqrt(Math.max(0, squares / n - light * light)) };
  }, png.toString('base64'));
}

for (const { held, viewport, player, ground } of [
  {
    held: 'upright',
    viewport: { width: 390, height: 844 },
    player: { x: 115, y: 480, width: 85, height: 90 },
    ground: { x: 60, y: 690, width: 200, height: 120 },
  },
  {
    held: 'sideways',
    viewport: { width: 844, height: 390 },
    player: { x: 330, y: 205, width: 70, height: 75 },
    ground: { x: 300, y: 345, width: 170, height: 40 },
  },
]) {
  test.describe(`held ${held}`, () => {
    test.use({ viewport, hasTouch: true, isMobile: true });

    test('the look trial draws the player and the ground', async ({ page }) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await watchPage(page, 'trial');
      await page.goto('/?look=trial&quality=medium');
      await acceptContentWarning(page);
      await page.getByTestId('menu-single-player').click();
      await expect(page.getByTestId('game-hud')).toBeVisible();
      await expect(page.getByTestId('loading-screen')).toBeHidden();
      note('in the trial');

      let body: Seen | undefined;
      // Soft: a picture that never came says why below, in the page's own error.
      await expect
        .configure({ soft: true })
        .poll(async () => (body = await look(page, player)).shirt, {
          message: 'the red shirt, where the player stands',
        })
        .toBeGreaterThan(0.05);
      const floor = await look(page, ground);
      note(`player ${JSON.stringify(body)} ground ${JSON.stringify(floor)}`);
      expect.soft(floor.light, 'the ground is lit').toBeGreaterThan(50);
      expect.soft(floor.varies, 'the ground is more than one flat tone').toBeGreaterThan(6);
      expect(errors).toEqual([]);
    });
  });
}
