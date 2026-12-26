import { expect, test } from '@playwright/test';
import { note } from '../support/diagnostics';

/**
 * #336: every carved glyph (the touch buttons, Use's three faces, and the top row's chat, map and
 * pack) is heavy enough to read at its least size and is told apart by silhouette alone. Each is drawn at
 * 20 px, blurred slightly and in grey, as a phone at arm's length shows it, and compared with
 * every other: no two may share half their ink (overlap over union).
 */
const NAMES = [
  'attack',
  'interact',
  'jump',
  'dodge',
  'block',
  'crouch',
  'flashlight',
  'gather',
  'search',
  'pickUp',
  'chat',
  'map',
  'pack',
  'stamina',
  'share',
];

test('every carved glyph is solid at 20 px and differs by silhouette (#336)', async ({ page }) => {
  await page.goto('/');
  await page.waitForFunction(() => '__FCH_GLYPHS__' in window);
  await page.evaluate(async () => {
    const sheet = document.createElement('div');
    sheet.id = 'glyph-sheet';
    sheet.style.cssText = 'position:fixed;inset:0;z-index:99;background:#fff;color:#000';
    document.body.append(sheet);
    await (window as unknown as { __FCH_GLYPHS__(el: HTMLElement): Promise<void> }).__FCH_GLYPHS__(
      sheet,
    );
  });
  const names = NAMES;
  const log = (s: string) => (process.env.GLYPH_LOG ? console.log(s) : note(s));
  // Ink per glyph: 400 grey levels (dark = ink), read back from a canvas.
  const inks = await page.evaluate(async (ids) => {
    const out: Record<string, number[]> = {};
    for (const id of ids) {
      const svg = document.querySelector(`#glyph-sheet [data-glyph="${id}"] svg`)!;
      // The box it is drawn in is at least 20 px.
      if (svg.getBoundingClientRect().width < 20) throw new Error(`${id} drawn under 20 px`);
      const xml = new XMLSerializer().serializeToString(svg).replace(/currentColor/g, '#000');
      const img = new Image(20, 20);
      img.src = `data:image/svg+xml;base64,${btoa(xml)}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = 20;
      c.height = 20;
      const g = c.getContext('2d')!;
      g.filter = 'blur(0.6px)';
      g.fillStyle = '#fff';
      g.fillRect(0, 0, 20, 20);
      g.drawImage(img, 0, 0, 20, 20);
      const d = g.getImageData(0, 0, 20, 20).data;
      const ink: number[] = [];
      for (let i = 0; i < d.length; i += 4) ink.push(1 - (d[i]! + d[i + 1]! + d[i + 2]!) / 765);
      out[id] = ink;
    }
    return out;
  }, names);
  const sum = (a: number[]) => a.reduce((s, v) => s + v, 0);
  for (const n of names) {
    // Solid: at least a sixth of the box is ink (thin line icons sit near a tenth).
    const cover = sum(inks[n]!) / 400;
    log(`${n}: ink ${(cover * 100).toFixed(0)}%`);
    expect(cover, `${n} is heavy enough`).toBeGreaterThan(0.16);
  }
  for (let i = 0; i < names.length; i++)
    for (let j = i + 1; j < names.length; j++) {
      const a = inks[names[i]!]!;
      const b = inks[names[j]!]!;
      // Overlap over union, by ink: 1 is the same picture.
      const shared = sum(a.map((v, k) => Math.min(v, b[k]!)));
      const either = sum(a.map((v, k) => Math.max(v, b[k]!)));
      const same = shared / either;
      log(`${names[i]} vs ${names[j]}: ${(same * 100).toFixed(0)}% shared`);
      expect(same, `${names[i]} and ${names[j]} differ`).toBeLessThan(0.5);
    }
});
