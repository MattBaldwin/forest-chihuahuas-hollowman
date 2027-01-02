import { MathUtils, type Quaternion, type Vector3 } from 'three';

/**
 * "No jumps" (#326, #440): how far a body's parts go from one picture to the next against its hips, and
 * how far that may be. Nothing here knows a fight or a walk: who uses it leaves out the blows.
 */
export interface Pose {
  /** Seconds. */
  at: number;
  /** From the hips to each part, in the world's directions (m), and how each is turned in the world. */
  from: Readonly<Record<string, Vector3>>;
  turn: Readonly<Record<string, Quaternion>>;
}

export interface Limit {
  /** Metres and degrees in a thirtieth of a second. */
  far: number;
  turn: number;
}

/** Trunk, head, arms, hands and a light in one: more than this in a thirtieth of a second is a jump. */
export const STEADY: Limit = { far: 0.12, turn: 25 };
/** The far end of a stick 61 cm long goes that much further with the hand that turns it. */
export const TIP: Limit = { far: 0.24, turn: 25 };
/** And the head of a flashlight, 20 cm on from the fist. */
export const LAMP: Limit = { far: 0.16, turn: 25 };

const EVERY = 1 / 30;

/**
 * What jumps, and where: one line for each part and picture. Faster pictures than thirty a second are
 * measured over a thirtieth, slower ones against as much more as they last longer.
 */
export function jumps(seen: readonly Pose[], limit: (part: string) => Limit): string[] {
  const faults: string[] = [];
  for (let i = 1; i < seen.length; i++) {
    const b = seen[i]!;
    let j = i - 1;
    while (j > 0 && b.at - seen[j]!.at < EVERY - 1e-4) j--;
    const a = seen[j]!;
    const long = Math.max(1, (b.at - a.at) / EVERY);
    for (const part of Object.keys(b.from)) {
      const far = a.from[part]!.distanceTo(b.from[part]!);
      const turn = MathUtils.radToDeg(a.turn[part]!.angleTo(b.turn[part]!));
      const most = limit(part);
      if (far > most.far * long || turn > most.turn * long)
        faults.push(
          `${part} at picture ${i}: ${(far * 100).toFixed(0)} cm, ${turn.toFixed(0)} degrees`,
        );
    }
  }
  return faults;
}

/** The most each part does of itself in a gait, a thirtieth of a second for a thirtieth. */
export function most(seen: readonly Pose[]): Record<string, Limit> {
  const own: Record<string, Limit> = {};
  const note = (part: string, far: number, turn: number) => {
    const o = (own[part] ??= { far: 0, turn: 0 });
    o.far = Math.max(o.far, far);
    o.turn = Math.max(o.turn, turn);
  };
  for (let i = 1; i < seen.length; i++) {
    const b = seen[i]!;
    let j = i - 1;
    while (j > 0 && b.at - seen[j]!.at < EVERY - 1e-4) j--;
    const a = seen[j]!;
    const long = Math.max(1, (b.at - a.at) / EVERY);
    for (const part of Object.keys(b.from))
      note(
        part,
        a.from[part]!.distanceTo(b.from[part]!) / long,
        MathUtils.radToDeg(a.turn[part]!.angleTo(b.turn[part]!)) / long,
      );
  }
  return own;
}
