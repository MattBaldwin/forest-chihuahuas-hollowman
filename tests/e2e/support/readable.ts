import type { Page } from '@playwright/test';

/**
 * #362: text on the inventory and crafting screens is never smaller than `min` CSS px (15 on
 * phones, 14 on desktop). Every text node shown under `root` is measured by its element's computed
 * size; hidden text (display none, zero size, `hidden`) is skipped.
 */
export async function smallText(page: Page, root: string, min: number): Promise<string[]> {
  return page.evaluate(
    ({ root, min }) => {
      const out: string[] = [];
      const base = document.querySelector(root);
      if (!base) return [`${root} not found`];
      const walker = document.createTreeWalker(base, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        const text = (n.textContent ?? '').replace(/[\s\u00ad]+/g, ' ').trim();
        const el = n.parentElement;
        if (!text || !el || el.getClientRects().length === 0) continue;
        if (el.closest('[hidden], [aria-hidden="true"] kbd')) continue;
        const size = parseFloat(getComputedStyle(el).fontSize);
        if (size < min - 0.01) out.push(`"${text.slice(0, 30)}" is ${size}px`);
      }
      return out;
    },
    { root, min },
  );
}

/** A box, in CSS px. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Whether two boxes overlap by more than `eps` either way. */
export const overlaps = (a: Box, b: Box, eps = 0.5) =>
  a.x + a.w > b.x + eps && b.x + b.w > a.x + eps && a.y + a.h > b.y + eps && b.y + b.h > a.y + eps;
