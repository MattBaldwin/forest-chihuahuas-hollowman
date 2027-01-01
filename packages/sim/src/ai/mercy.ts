import type { DeathRulesDef, EnemyDef } from '@fch/content';
import type { EventBus } from '../events';
import type { AiRuntime } from './runtime';
import { wayOut } from './way-out';

/** Those who leave go this far past where they stood, metres from camp. */
const LEAVE_PAST = 60;
/** Unseen, and this far from every player, one that has left is gone, metres. */
const GONE_AT = 25;
/** Those who come this near to someone at peace turn off, metres: they never walk past them. */
const TURNS_OFF = 8;
/** ...looked at this often, seconds. */
const LOOKS = 0.5;

export interface MercyDeps {
  readonly rules: Pick<DeathRulesDef, 'peaceSeconds' | 'winnersLeave'>;
  readonly events: EventBus;
  readonly dt: number;
  readonly ai: AiRuntime;
  /** Where players wake. */
  readonly camp: { readonly x: number; readonly z: number };
  /** Whether it came for the players (the night's wave, the forest's own), not from a place it keeps. */
  readonly roams: (eid: number) => boolean;
  readonly enemy: (eid: number) => EnemyDef | undefined;
  /** Every connected player, up or down. */
  readonly players: () => readonly { x: number; z: number }[];
  readonly position: (eid: number) => { x: number; z: number } | null;
  readonly walkable: (x: number, z: number, maxDepth: number) => boolean;
  readonly watched: (x: number, z: number) => boolean;
  readonly despawn: (eid: number) => void;
  /** Told of each it sends away (#482: the night's wave replaces it). */
  readonly sentAway?: (eid: number, tick: number) => void;
}

/**
 * What keeps a beaten player from being beaten again at once (#394): whoever put them down goes
 * away, by day and by night, and they wake to a moment's peace, with nobody walking by. A spawner hook: it runs at the start
 * of every AI think.
 */
export function createMercy(deps: MercyDeps): (tick: number) => void {
  const { rules, ai, camp } = deps;
  const beaten: number[] = [];
  const woken: number[] = [];
  const atPeace = new Set<number>();
  const leaving = new Set<number>();
  const looks = Math.max(1, Math.round(LOOKS / deps.dt));
  deps.events.on('PLAYER_DOWNED', (e) => {
    if (rules.winnersLeave && e.reason === 'DOWNED') beaten.push(e.entityId);
  });
  deps.events.on('PLAYER_RESPAWNED', (e) => {
    if (rules.peaceSeconds > 0) woken.push(e.entityId);
  });

  const send = (eid: number, tick: number) => {
    const p = deps.position(eid);
    const def = deps.enemy(eid);
    if (!p || !def || !deps.roams(eid)) return;
    const far = Math.hypot(p.x - camp.x, p.z - camp.z) + LEAVE_PAST;
    const to = wayOut(camp, p, far, (x, z) => deps.walkable(x, z, def.ai.maxWadeDepth));
    ai.sendAway(eid, to.x, to.z);
    leaving.add(eid);
    deps.sentAway?.(eid, tick);
  };

  return (tick) => {
    for (const player of beaten.splice(0)) for (const eid of ai.after(player)) send(eid, tick);
    for (const player of woken.splice(0)) {
      ai.letBe(player, tick + Math.round(rules.peaceSeconds / deps.dt));
      atPeace.add(player);
    }
    if (atPeace.size > 0 && tick % looks === 0) {
      for (const player of atPeace) {
        if (!ai.atPeace(player)) atPeace.delete(player);
        else for (const eid of ai.after(player, TURNS_OFF)) send(eid, tick);
      }
    }
    if (leaving.size === 0) return;
    const players = deps.players();
    for (const eid of leaving) {
      const p = deps.position(eid);
      // Gone already, or struck on the way and back in the fight.
      if (!p || !ai.leaving(eid)) {
        leaving.delete(eid);
        continue;
      }
      if (players.some((q) => Math.hypot(q.x - p.x, q.z - p.z) < GONE_AT)) continue;
      if (deps.watched(p.x, p.z)) continue;
      leaving.delete(eid);
      deps.despawn(eid);
    }
  };
}
