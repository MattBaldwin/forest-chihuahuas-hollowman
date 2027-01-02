/**
 * The low-health heartbeat (#337): two soft, low thumps ("lub-dub"), drawn by the audio context
 * itself (no recording, so no asset to license). It plays on the UI bus, so the UI volume and the
 * master fader govern it, and does nothing before audio is unlocked by a first gesture.
 */
import type { AudioEngine } from './engine';

/** Seconds between the two thumps of one beat. */
const DUB_AFTER = 0.26;

function thump(ctx: AudioContext, out: AudioNode, at: number, peak: number, hz: number): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  // A thump falls in pitch as it fades: a drum, not a tone.
  osc.frequency.setValueAtTime(hz * 1.6, at);
  osc.frequency.exponentialRampToValueAtTime(hz, at + 0.08);
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(peak, at + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.22);
  osc.connect(gain);
  gain.connect(out);
  osc.start(at);
  osc.stop(at + 0.25);
  osc.onended = () => {
    osc.disconnect();
    gain.disconnect();
  };
}

/** One beat, now. Returns false when audio is not running yet. */
export function playHeartbeat(engine: AudioEngine | null, level = 0.45): boolean {
  if (!engine?.running) return false;
  const ctx = engine.ensureContext();
  const bus = engine.bus('UI');
  if (!ctx || !bus) return false;
  const t = ctx.currentTime + 0.01;
  thump(ctx, bus, t, level, 52);
  thump(ctx, bus, t + DUB_AFTER, level * 0.7, 46);
  return true;
}
