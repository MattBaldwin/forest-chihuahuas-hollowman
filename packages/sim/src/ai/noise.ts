/**
 * What enemies can hear (#44): noises made in the last few ticks, each a point with the radius it
 * carries to, and who made it when someone did (a lure has no maker). Server-side only: noises
 * are never sent to clients. Systems and the sim add them; perception reads them.
 */
export interface Noise {
  x: number;
  y: number;
  z: number;
  radius: number;
  /** The entity that made it, or null (a lure, a thrown object). */
  source: number | null;
  tick: number;
  /** A blow: whom it struck, and where that one takes it to have come from (not its own feet). */
  struck?: { readonly eid: number; readonly x: number; readonly z: number };
}

/** A noise as the field keeps it: numbered in the order it was made. */
interface Heard extends Noise {
  seq: number;
}

export class NoiseField {
  private noises: Heard[] = [];
  private readonly keepTicks: number;
  private seq = 0;

  /** The number of the latest noise (a listener that has heard up to here has heard them all). */
  get latest(): number {
    return this.seq;
  }

  constructor(keepTicks: number) {
    this.keepTicks = keepTicks;
  }

  emit(noise: Noise): void {
    this.noises.push({ ...noise, seq: ++this.seq });
  }

  /** Forget noises older than the window (call once a tick). */
  expire(tick: number): void {
    const oldest = tick - this.keepTicks;
    if (this.noises.length > 0 && (this.noises[0] as Heard).tick <= oldest) {
      this.noises = this.noises.filter((n) => n.tick > oldest);
    }
  }

  /**
   * Noises made after number `since` (a listener keeps `latest` from its last listen, so it hears
   * each noise once, whatever tick it listens on and whenever in the tick the noise was made).
   */
  since(since: number): readonly Noise[] {
    const out: Noise[] = [];
    for (const n of this.noises) if (n.seq > since) out.push(n);
    return out;
  }
}
