import type { ScreenBox } from '../../src/comms/ping-markers';
import type { FakeElement } from './fake-marker-dom';

/** The disc's radius as drawn (`.badge` is 38 px across), CSS px, before the marker's scale. */
export const BADGE_HALF = 19;
/** A ring marker's disc (`.marker[data-layout='ring'] .badge`, 44 px across). */
export const RING_HALF = 22;

export interface DrawnMarker {
  el: FakeElement;
  form: 'pin' | 'side' | 'near' | undefined;
  disc: ScreenBox;
  /** The label's box, from where the layer placed it and the size the fake DOM gives it. */
  label: ScreenBox;
  /** Where the stem ends (pin form), from its length and turn. */
  dot: { x: number; y: number } | null;
  /** The arrow's angle (side form), radians. */
  angle: number | null;
  scale: number;
}

const num = (s: string | undefined) => Number.parseFloat(s ?? '0') || 0;

/**
 * Every marker the layer shows, read back from the fake DOM as it would be drawn (#397: the three
 * forms place the label and the stem inline). Markers in the near form, hidden or faded out are
 * left out. `label` sizes are the fake DOM's offset sizes.
 */
export function drawnMarkers(root: FakeElement, label: { w: number; h: number }): DrawnMarker[] {
  const out: DrawnMarker[] = [];
  for (const m of root.children) {
    if (m.style.display === 'none' || m.dataset.form === 'near') continue;
    if (m.style.opacity === '0.000') continue;
    const t = /translate3d\(([\d.-]+)px, ([\d.-]+)px, 0\)(?: scale\(([\d.]+)\))?/.exec(
      m.style.transform ?? '',
    );
    if (!t) continue;
    const [x, y, k] = [Number(t[1]), Number(t[2]), t[3] ? Number(t[3]) : 1];
    const l = m.children.find((c) => c.dataset.part === 'label')!;
    const stem = m.children.find((c) => c.dataset.part === 'stem')!;
    const lx = x + num(l.style.left) * k;
    const ly = y + num(l.style.top) * k;
    let dot: DrawnMarker['dot'] = null;
    if (m.dataset.form === 'pin') {
      const len = num(stem.style.height) * k;
      const turn = Number(/rotate\(([\d.-]+)rad\)/.exec(stem.style.transform ?? '')?.[1] ?? 0);
      dot = { x: x - Math.sin(turn) * len, y: y + Math.cos(turn) * len };
    }
    const arrow = m.children.find((c) => /rotate/.test(c.style.transform ?? '') && c !== stem);
    const half = m.dataset.layout === 'ring' ? RING_HALF : BADGE_HALF;
    out.push({
      el: m,
      form: m.dataset.form as DrawnMarker['form'],
      disc: {
        left: x - half * k,
        right: x + half * k,
        top: y - half * k,
        bottom: y + half * k,
      },
      label: { left: lx, top: ly, right: lx + label.w * k, bottom: ly + label.h * k },
      dot,
      angle:
        m.dataset.form === 'side' && arrow
          ? Number(/rotate\(([\d.-]+)rad\)/.exec(arrow.style.transform!)?.[1] ?? 0)
          : null,
      scale: k,
    });
  }
  return out;
}

export const overlaps = (a: ScreenBox, b: ScreenBox, slack = 0.5) =>
  a.right > b.left + slack &&
  a.left < b.right - slack &&
  a.bottom > b.top + slack &&
  a.top < b.bottom - slack;
