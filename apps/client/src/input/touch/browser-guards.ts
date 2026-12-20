/**
 * Keep the phone browser's own gestures out of the game while touch controls are up (#219):
 * no pinch or double-tap zoom, no text selection or long-press callout, no rubber-band scroll,
 * and no iOS edge swipe while a thumb starts on the controls. Also asks for the full screen
 * under the notch (`viewport-fit=cover`), so the safe-area insets the layout reads are real.
 *
 * CSS does the rest (`touch-action: none`, `user-select: none` on the overlay; see
 * `TouchControls.module.css`).
 */

/** Add `viewport-fit=cover` to the viewport meta tag (idempotent). */
export function coverViewport(doc: Document): void {
  const meta = doc.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (!meta || /viewport-fit\s*=\s*cover/.test(meta.content)) return;
  meta.content = `${meta.content}, viewport-fit=cover`;
}

/**
 * Install the guards for `root` (the touch overlay). Returns a function that removes them.
 */
export function installTouchGuards(root: HTMLElement): () => void {
  const doc = root.ownerDocument;
  coverViewport(doc);
  const prevent = (e: Event) => {
    if (e.cancelable) e.preventDefault();
  };
  // Pointer events still arrive; cancelling the touch stops scrolling, zoom, the callout, the
  // 300 ms click and (from the overlay) the back swipe starting.
  const onTouch = (e: TouchEvent) => prevent(e);
  root.addEventListener('touchstart', onTouch, { passive: false });
  root.addEventListener('touchmove', onTouch, { passive: false });
  root.addEventListener('contextmenu', prevent);
  // iOS Safari's pinch zoom ignores `user-scalable=no`; its gesture events can be cancelled.
  doc.addEventListener('gesturestart', prevent, { passive: false });
  doc.addEventListener('gesturechange', prevent, { passive: false });
  doc.addEventListener('dblclick', prevent, { passive: false });
  doc.addEventListener('selectstart', prevent);
  const html = doc.documentElement;
  const prevOverscroll = html.style.overscrollBehavior;
  html.style.overscrollBehavior = 'none';
  return () => {
    root.removeEventListener('touchstart', onTouch);
    root.removeEventListener('touchmove', onTouch);
    root.removeEventListener('contextmenu', prevent);
    doc.removeEventListener('gesturestart', prevent);
    doc.removeEventListener('gesturechange', prevent);
    doc.removeEventListener('dblclick', prevent);
    doc.removeEventListener('selectstart', prevent);
    html.style.overscrollBehavior = prevOverscroll;
  };
}
