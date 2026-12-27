/**
 * The safe-area insets as CSS px (`env(safe-area-inset-*)`: a notch, the home indicator), read
 * from a hidden probe and kept until the viewport changes size (#296 round 4 review).
 */
export interface SafeInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const NONE: SafeInsets = { top: 0, right: 0, bottom: 0, left: 0 };
let probe: HTMLElement | null = null;
let cached: SafeInsets = NONE;
let cachedFor = '';

export function safeInsets(): SafeInsets {
  if (typeof document === 'undefined' || typeof window === 'undefined') return NONE;
  const key = `${window.innerWidth}x${window.innerHeight}`;
  if (key === cachedFor) return cached;
  if (!probe) {
    probe = document.createElement('div');
    probe.setAttribute('aria-hidden', 'true');
    probe.style.cssText =
      'position:fixed;visibility:hidden;pointer-events:none;width:0;height:0;' +
      'padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) ' +
      'env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px)';
    document.body.append(probe);
  }
  const s = getComputedStyle(probe);
  cached = {
    top: parseFloat(s.paddingTop) || 0,
    right: parseFloat(s.paddingRight) || 0,
    bottom: parseFloat(s.paddingBottom) || 0,
    left: parseFloat(s.paddingLeft) || 0,
  };
  cachedFor = key;
  return cached;
}
