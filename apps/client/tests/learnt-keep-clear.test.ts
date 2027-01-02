import { chromium } from 'playwright';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  LEARNT_GAP,
  LEARNT_KEEP_CLEAR,
  overlaps,
  placeLearnt,
  type Box,
} from '../src/ui/screens/learnt-place';

/**
 * #397: with a name tag up, the "New recipes" note found no clear spot and stayed hidden for its
 * whole 2.6 s. It kept off the tag's svg, which covers the whole screen (fixed, inset 0), instead
 * of the tag's outline. Checked in a real browser, with the tag drawn as InteractPrompt draws it:
 * the svg, the blurred shadow path and the outline path.
 */

const VIEW = { width: 390, height: 844, safe: { top: 47, right: 0, bottom: 34, left: 0 } };
const PACK: Box = { left: 238, top: 128, right: 280, bottom: 170 };
const SIZE = { width: 160, height: 30 };
/** The tag's outline: beside a node, mid-screen. */
const TAG = { left: 120, top: 300, right: 260, bottom: 340 };

const PAGE = `<!doctype html><html><body style="margin:0">
  <div data-testid="open-inventory" data-keep-clear
    style="position:fixed;left:${PACK.left}px;top:${PACK.top}px;width:42px;height:42px"></div>
  <svg data-testid="interact-tag-shape" aria-hidden="true"
    style="position:fixed;inset:0;width:100%;height:100%;pointer-events:none">
    <defs><filter id="s"><feGaussianBlur stdDeviation="3"/></filter></defs>
    <path class="carved-shadow" data-testid="carved-shadow" filter="url(#s)"
      transform="translate(0 2)"
      d="M${TAG.left} ${TAG.top}H${TAG.right}V${TAG.bottom}H${TAG.left}Z"/>
    <path data-pointer="TAIL" data-kind="NODE"
      d="M${TAG.left} ${TAG.top}H${TAG.right}V${TAG.bottom}H${TAG.left}Z"/>
  </svg>
</body></html>`;

describe('the learnt-recipes note with a name tag up (#397)', () => {
  let browser: Awaited<ReturnType<typeof chromium.launch>>;
  beforeAll(async () => {
    browser = await chromium.launch();
  });
  afterAll(async () => {
    await browser?.close();
  });

  it("keeps off the tag's outline, not the screen-wide svg it is drawn in, and gets a spot", async () => {
    const page = await browser.newPage({ viewport: { width: VIEW.width, height: VIEW.height } });
    await page.setContent(PAGE);
    const { svg, keep } = await page.evaluate((selector) => {
      const box = (r: DOMRect) => ({
        left: r.left,
        top: r.top,
        right: r.right,
        bottom: r.bottom,
      });
      const svg = box(
        document.querySelector('[data-testid="interact-tag-shape"]')!.getBoundingClientRect(),
      );
      const keep = Array.from(document.querySelectorAll(selector)).map((el) =>
        box(el.getBoundingClientRect()),
      );
      return { svg, keep };
    }, LEARNT_KEEP_CLEAR);
    await page.close();

    // The svg the tag is drawn in covers the screen: keeping off it would leave nowhere.
    expect(svg).toEqual({ left: 0, top: 0, right: VIEW.width, bottom: VIEW.height });
    // Kept clear: the pack and the tag's outline, and nothing the size of the screen.
    expect(keep).toContainEqual(TAG);
    expect(keep).toContainEqual({ ...PACK, right: PACK.left + 42, bottom: PACK.top + 42 });
    expect(keep).toHaveLength(2);

    const at = placeLearnt(SIZE, VIEW, PACK, keep);
    expect(at, 'the note gets a spot while the tag is up').not.toBeNull();
    const note: Box = {
      left: at!.left,
      top: at!.top,
      right: at!.left + SIZE.width,
      bottom: at!.top + SIZE.height,
    };
    const grown = (b: Box): Box => ({
      left: b.left - LEARNT_GAP,
      top: b.top - LEARNT_GAP,
      right: b.right + LEARNT_GAP,
      bottom: b.bottom + LEARNT_GAP,
    });
    expect(overlaps(note, grown(TAG)), "the note is off the tag's outline").toBe(false);
  });
});
