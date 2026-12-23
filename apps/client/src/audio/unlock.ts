/**
 * Browsers start Web Audio suspended until the player interacts with the page, and iOS Safari
 * is the strictest (#75; the owner plays on iPhone): the context must be resumed, and a sound
 * started, inside the handler of a real user gesture. `touchstart` does not count on iOS; a tap's
 * `touchend`, `pointerup` and `click` do, as does a key press. iOS also suspends ("interrupted")
 * the context when the app goes to the background or a call comes in, and needs another gesture
 * to get it back; so the listeners re-arm whenever the context stops running.
 */

/** The gestures that let a page start audio (WebKit's user-activation events). */
export const UNLOCK_EVENTS = ['touchend', 'pointerup', 'click', 'keydown'] as const;

/** Just what the unlock needs from an AudioContext (a fake in tests). */
export interface UnlockableContext {
  readonly state: string;
  resume(): Promise<void>;
  createBuffer(channels: number, length: number, sampleRate: number): AudioBuffer;
  createBufferSource(): AudioBufferSourceNode;
  readonly destination: AudioNode;
  addEventListener(type: 'statechange', listener: () => void): void;
  removeEventListener(type: 'statechange', listener: () => void): void;
}

/** iOS 17+: the audio session category. `playback` plays even with the ring/silent switch on. */
interface AudioSessionNavigator {
  audioSession?: { type: string };
}

export interface AudioUnlock {
  /** Resolves the first time the context is running. */
  readonly unlocked: Promise<void>;
  dispose(): void;
}

/**
 * Arm the unlock on `target` (the document). `getContext` creates the AudioContext on the first
 * gesture (iOS is most reliable when the context is born inside one) and returns the same one
 * after that.
 */
export function installAudioUnlock(
  target: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>,
  getContext: () => UnlockableContext | null,
  doc: Pick<Document, 'visibilityState' | 'addEventListener' | 'removeEventListener'> | null = null,
  nav: AudioSessionNavigator | null = typeof navigator === 'undefined'
    ? null
    : (navigator as AudioSessionNavigator),
): AudioUnlock {
  let armed = false;
  let watched: UnlockableContext | null = null;
  let resolve!: () => void;
  const unlocked = new Promise<void>((r) => (resolve = r));

  const onStateChange = () => {
    if (!watched) return;
    if (watched.state === 'running') {
      disarm();
      resolve();
    } else if (watched.state !== 'closed') arm();
  };

  const onGesture = () => {
    const ctx = getContext();
    if (!ctx) return;
    if (watched !== ctx) {
      watched?.removeEventListener('statechange', onStateChange);
      watched = ctx;
      ctx.addEventListener('statechange', onStateChange);
    }
    try {
      // Let the game be heard with the iPhone's silent switch on (a horror game with no sound
      // is no game); has no effect elsewhere.
      if (nav?.audioSession && nav.audioSession.type !== 'playback') {
        nav.audioSession.type = 'playback';
      }
    } catch {
      // Not settable here.
    }
    // Starting a sound inside the gesture is what WebKit counts: one silent sample.
    try {
      const source = ctx.createBufferSource();
      source.buffer = ctx.createBuffer(1, 1, 22050);
      source.connect(ctx.destination);
      source.start(0);
    } catch {
      // A closed or broken context: the next gesture tries again.
    }
    if (ctx.state !== 'running') {
      ctx.resume().then(onStateChange, () => {});
    } else onStateChange();
  };

  const onVisible = () => {
    // Back from the background: try at once (desktop browsers allow it); iOS waits for a tap.
    if (doc?.visibilityState === 'visible' && watched && watched.state !== 'running') {
      watched.resume().then(onStateChange, () => {});
    }
  };

  function arm() {
    if (armed) return;
    armed = true;
    for (const e of UNLOCK_EVENTS)
      target.addEventListener(e, onGesture, { capture: true, passive: true });
  }
  function disarm() {
    if (!armed) return;
    armed = false;
    for (const e of UNLOCK_EVENTS) target.removeEventListener(e, onGesture, { capture: true });
  }

  arm();
  doc?.addEventListener('visibilitychange', onVisible);
  return {
    unlocked,
    dispose() {
      disarm();
      watched?.removeEventListener('statechange', onStateChange);
      doc?.removeEventListener('visibilitychange', onVisible);
    },
  };
}
