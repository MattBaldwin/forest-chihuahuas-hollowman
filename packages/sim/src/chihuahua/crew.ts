import type { ChihuahuaDef, StatModifier } from '@fch/content';
import type { IntentHandlers, IntentOutcome } from '../intents';
import type { PartyStore } from './party';

/*
 * What a crew gives its owner, and sending a member back to the forest (#458).
 *
 * - **Passives.** Every member's content passive is added to its owner's stats through the
 *   equipment stat pipeline (`ModifierSource`), only while it is in the party and not taken. The
 *   owner's stats are always recomputed from scratch, so a passive never counts twice: not after a
 *   reconnect, a respawn or a rejoin. Two members with the same passive each give theirs.
 * - **Dismissing.** The member leaves the party (its passive ends that tick) and a wild one of its
 *   type appears beside the owner, walking off; it keeps away from that owner until tomorrow.
 *
 * Generic: everything comes from the member's type in content.
 */

export interface CrewDeps {
  readonly party: PartyStore;
  readonly types: ReadonlyMap<string, ChihuahuaDef>;
  readonly playerIdOf: (eid: number) => string | undefined;
  /** The crew rules (`session-preset.chihuahuaEncounters.crew`). */
  readonly rules: () => { readonly samePassive: 'EACH' | 'ONCE' };
  /**
   * Whether a chihuahua's body may stand at (x, z), reached from `from` (its owner): walkable
   * ground, no prop, wall or other body in the way, not in the fire.
   */
  readonly clear: (x: number, z: number, from: { x: number; z: number }) => boolean;
  /** Where the owner stands, or null when they have no body in the world. */
  readonly positionOf: (eid: number) => { x: number; z: number; yaw: number } | null;
  /** Put a wild chihuahua of `type` in the world and send it off, keeping away from `owner`. */
  readonly release: (
    type: ChihuahuaDef,
    at: { x: number; z: number },
    yaw: number,
    owner: string,
    from: { x: number; z: number },
  ) => void;
  /**
   * Take a member's body out of the world (#465), if it has one: where it stood and faced. The
   * wild one it becomes walks off from there.
   */
  readonly takeBody?: (
    playerId: string,
    instanceId: string,
  ) => { x: number; z: number; yaw: number } | null;
}

export interface Crew {
  /** The passives of `eid`'s party that count now (none for a non-player). */
  modifiers(eid: number): readonly StatModifier[];
  readonly intents: IntentHandlers;
}

/** How far beside its owner a dismissed chihuahua appears, in metres. */
export const DISMISS_DISTANCE = 1.5;
/** How much room a dismissed one needs from the fire's edge and from any other body, metres. */
export const DISMISS_BODY_ROOM = 0.7;

const refuse = (reason: string): IntentOutcome => ({ ok: false, reason });

/**
 * The first clear spot `DISMISS_DISTANCE` from the owner: their left, then their right, behind,
 * and the diagonals, never in front of them. Null when none is clear.
 */
export function spotBeside(
  at: { x: number; z: number; yaw: number },
  clear: CrewDeps['clear'],
): { x: number; z: number } | null {
  // Facing yaw looks along (-sin yaw, -cos yaw); its left is (-cos yaw, sin yaw).
  const lx = -Math.cos(at.yaw);
  const lz = Math.sin(at.yaw);
  const bx = Math.sin(at.yaw);
  const bz = Math.cos(at.yaw);
  const ways: readonly [number, number][] = [
    [lx, lz],
    [-lx, -lz],
    [bx, bz],
    [lx + bx, lz + bz],
    [-lx + bx, -lz + bz],
    [lx - bx, lz - bz],
    [-lx - bx, -lz - bz],
  ];
  for (const [wx, wz] of ways) {
    const len = Math.hypot(wx, wz);
    const x = at.x + (wx / len) * DISMISS_DISTANCE;
    const z = at.z + (wz / len) * DISMISS_DISTANCE;
    if (clear(x, z, at)) return { x, z };
  }
  return null;
}

export function createCrew(deps: CrewDeps): Crew {
  return {
    modifiers(eid) {
      const playerId = deps.playerIdOf(eid);
      if (playerId === undefined) return [];
      const once = deps.rules().samePassive === 'ONCE';
      const seen = new Set<string>();
      const out: StatModifier[] = [];
      for (const m of deps.party.get(playerId).members) {
        if (m.taken) continue;
        // The same passive is the same type's.
        if (once && seen.has(m.chihuahuaId)) continue;
        seen.add(m.chihuahuaId);
        const passive = deps.types.get(m.chihuahuaId)?.passive;
        if (passive) out.push(...passive.modifiers);
      }
      return out;
    },
    intents: {
      PARTY_DISMISS(eid, intent) {
        const playerId = deps.playerIdOf(eid);
        if (playerId === undefined || typeof intent.instanceId !== 'string') {
          return refuse('INVALID_INTENT');
        }
        const gone = deps.party.dismiss(playerId, intent.instanceId);
        if (!gone) return refuse('NO_SUCH_MEMBER');
        const type = deps.types.get(gone.chihuahuaId);
        const at = deps.positionOf(eid);
        // Its body, if it walked beside them, goes now; the wild one takes its place.
        const body = deps.takeBody?.(playerId, intent.instanceId) ?? null;
        const spot =
          at && (body && deps.clear(body.x, body.z, at) ? body : spotBeside(at, deps.clear));
        // With nowhere clear beside its owner, no body: it just goes.
        if (type && at && spot) deps.release(type, spot, at.yaw, playerId, at);
        return { ok: true };
      },
    },
  };
}
