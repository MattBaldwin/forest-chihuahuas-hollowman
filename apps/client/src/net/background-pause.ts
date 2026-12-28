import { setPauseReason } from '../state/game-store';

/** How long the world waits after the page comes back before it moves again, ms (#406). */
export const BREATH_MS = 1000;

/**
 * Single player pauses while the page is in the background (#406): hidden (`visibilitychange`),
 * or put away (`pagehide`). Without it the worker's world went on without the player, who came
 * back hurt or down. Coming back, the world holds still for `BREATH_MS` first, so nothing
 * strikes before the player can see. A pause the player set (the bag, the menu) is a separate
 * reason and stays. Multiplayer never pauses (`setPauseReason` does nothing there). Held touches
 * are let go by the touch controls themselves, and sound resumes in `audio/unlock`, on the
 * same events. Returns the uninstall.
 */
export function pauseInBackground(
  doc: Document = document,
  win: Pick<Window, 'addEventListener' | 'removeEventListener'> = window,
  breathMs = BREATH_MS,
): () => void {
  let breath: ReturnType<typeof setTimeout> | null = null;
  const endBreath = () => {
    if (breath !== null) clearTimeout(breath);
    breath = null;
  };
  const away = () => {
    endBreath();
    setPauseReason('BREATH', false);
    setPauseReason('HIDDEN', true);
  };
  const back = () => {
    endBreath();
    // Breath first, so there is no moment with neither reason held.
    setPauseReason('BREATH', true);
    setPauseReason('HIDDEN', false);
    breath = setTimeout(() => {
      breath = null;
      setPauseReason('BREATH', false);
    }, breathMs);
  };
  const onVisibility = () => (doc.visibilityState === 'hidden' ? away() : back());
  const onShow = () => {
    if (doc.visibilityState !== 'hidden') back();
  };
  doc.addEventListener('visibilitychange', onVisibility);
  win.addEventListener('pagehide', away);
  win.addEventListener('pageshow', onShow);
  if (doc.visibilityState === 'hidden') away();
  return () => {
    endBreath();
    doc.removeEventListener('visibilitychange', onVisibility);
    win.removeEventListener('pagehide', away);
    win.removeEventListener('pageshow', onShow);
    setPauseReason('HIDDEN', false);
    setPauseReason('BREATH', false);
  };
}
