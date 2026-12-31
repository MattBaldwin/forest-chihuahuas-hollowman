import type { EnemyDef } from '@fch/content';
import type { Brain } from './brain';
import type { NoiseField } from './noise';

/** What perception reads from the sim. */
export interface Senses {
  readonly tick: number;
  /** Seconds between two perceptions of one enemy. */
  readonly interval: number;
  /** Fighters it could notice: hostile and targetable, with where they stand. */
  readonly candidates: readonly Candidate[];
  readonly noises: NoiseField;
  /** Awareness a noise gives at its source. */
  readonly noiseAwareness: number;
  /** Light level (sky and sources, 0–1) at a point: lit targets are seen from further. */
  levelAt(x: number, y: number, z: number): number;
  /** Whether nothing static stands between the two points. */
  clear(ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean;
  /** Whether `a` and `b` fight on the same side (it ignores its friends' noises). */
  sameSide(a: number, b: number): boolean;
}

export interface Candidate {
  eid: number;
  x: number;
  y: number;
  z: number;
  /** Hit capsule height (`SEEN_HEIGHT` of it is where it is looked at). */
  height: number;
}

/** Where on a fighter eyes are, and what of it is looked at, as shares of its height. */
export const EYE_HEIGHT = 0.9;
export const CHEST_HEIGHT = 0.6;
/**
 * What of a target is looked for (#333): its shoulders, so a standing player shows over a 1.2 m wall
 * right in front of them (1.35 m) and a crouched one does not (1.01 m).
 */
export const SEEN_HEIGHT = 0.75;

/**
 * One perception of one enemy (#44): who it sees, what it hears, and its awareness of each.
 *
 * Sight: anything within its near sense; otherwise within its sight range (scaled by the light at
 * the target, from `darkSightFactor` in darkness to the full range in full light), inside its view
 * cone, with nothing static (trunks, rocks, the ground) on the line from its eyes to the target's
 * shoulders. Seeing raises awareness, faster up close; hearing a fighter's noise raises it by the
 * noise's strength there; awareness of anyone neither seen nor heard decays.
 */
export function perceive(
  b: Brain,
  me: { x: number; y: number; z: number; yaw: number },
  senses: Senses,
): void {
  const p = b.def.perception;
  const dt = senses.interval;
  const look = sight(b.def, me, senses);
  const touched = new Set<number>();

  for (const t of senses.candidates) {
    const strength = look(t);
    if (strength === 0) continue;
    const a = Math.min(1, (b.awareness.get(t.eid) ?? 0) + p.awarenessRise * strength * dt);
    b.awareness.set(t.eid, a);
    touched.add(t.eid);
    if (b.target === null || b.target === t.eid) {
      b.seenAt = senses.tick;
      b.lastKnown = { x: t.x, z: t.z };
      b.lastKnownAt = senses.tick;
    }
  }

  for (const n of senses.noises.since(b.heardUpTo)) {
    if (n.source === b.eid || (n.source !== null && senses.sameSide(n.source, b.eid))) continue;
    const reach = n.radius * p.hearing;
    const d = Math.hypot(n.x - me.x, n.z - me.z);
    if (!(d < reach)) continue;
    const strength = senses.noiseAwareness * (1 - d / reach);
    if (n.source !== null) {
      b.awareness.set(n.source, Math.min(1, (b.awareness.get(n.source) ?? 0) + strength));
      touched.add(n.source);
      if (b.target !== null && b.target !== n.source) continue;
    }
    // Worth a look: where the noise came from (not where its maker is now). A blow to its own body
    // came from where its attacker stood then.
    const from = n.struck?.eid === b.eid ? n.struck : n;
    b.lastKnown = { x: from.x, z: from.z };
    b.lastKnownAt = senses.tick;
  }
  b.heardUpTo = senses.noises.latest;

  for (const [eid, a] of b.awareness) {
    if (touched.has(eid)) continue;
    const next = a - p.awarenessDecay * dt;
    if (next <= 0) b.awareness.delete(eid);
    else b.awareness.set(eid, next);
  }
}

/**
 * Its sight from where it stands, facing `me.yaw` (perceive's): how plainly it sees a candidate, 1
 * within its near sense, from 1 to a half at the edge of its sight range, or 0 if it does not.
 */
function sight(
  def: EnemyDef,
  me: { x: number; y: number; z: number; yaw: number },
  senses: Senses,
): (t: Candidate) => number {
  const p = def.perception;
  const fx = -Math.sin(me.yaw);
  const fz = -Math.cos(me.yaw);
  const cosHalf = Math.cos((p.sightHalfAngleDegrees * Math.PI) / 180);
  const eyeY = me.y + def.body.height * EYE_HEIGHT;
  return (t) => {
    const dx = t.x - me.x;
    const dz = t.z - me.z;
    const d = Math.hypot(dx, dz);
    if (d <= p.nearSenseRadius) return 1;
    const chestY = t.y + t.height * SEEN_HEIGHT;
    const light = senses.levelAt(t.x, chestY, t.z);
    const range = p.sightRange * (p.darkSightFactor + (1 - p.darkSightFactor) * light);
    const seen =
      d <= range &&
      (fx * dx + fz * dz) / Math.max(d, 1e-6) >= cosHalf &&
      senses.clear(me.x, eyeY, me.z, t.x, chestY, t.z);
    // Plainly seen up close; half as fast at the edge of its sight.
    return seen ? 1 - 0.5 * (d / Math.max(range, 1e-6)) : 0;
  };
}

/**
 * A glance (#465, the lookout): its sight alone, facing `me.yaw`, into an awareness of its own
 * (`into`) that rises while it is `looking` aside and decays as perceive's does, and only
 * decays while it is not. What it glances at is not perceived: it
 * starts no fight and draws no state; the crew's growl reads it.
 */
export function glance(
  def: EnemyDef,
  me: { x: number; y: number; z: number; yaw: number },
  senses: Senses,
  into: Map<number, number>,
  looking: boolean,
): void {
  const p = def.perception;
  const dt = senses.interval;
  if (!looking && into.size === 0) return;
  const look = sight(def, me, senses);
  const touched = new Set<number>();
  // Only while it looks aside: otherwise what it glanced at fades.
  for (const t of looking ? senses.candidates : []) {
    const strength = look(t);
    if (strength === 0) continue;
    into.set(t.eid, Math.min(1, (into.get(t.eid) ?? 0) + p.awarenessRise * strength * dt));
    touched.add(t.eid);
  }
  for (const [eid, a] of into) {
    if (touched.has(eid)) continue;
    const next = a - p.awarenessDecay * dt;
    if (next <= 0) into.delete(eid);
    else into.set(eid, next);
  }
}
