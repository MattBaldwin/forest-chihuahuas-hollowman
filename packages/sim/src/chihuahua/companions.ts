import type { ChihuahuaDef, ChihuahuaRole, CrewTactic, EnemyDef } from '@fch/content';
import {
  CREW_STATES,
  type CrewCommandRefusal,
  type CrewMemberState,
  type CrewState,
  type SimEvent,
} from '@fch/protocol';
import { COMMANDED_LEASH, type CrewFollow, type CrewOrder } from '../ai/brain';
import type { IntentHandlers } from '../intents';
import type { LookoutRules } from '../ai/lookout';
import type { CrewDeps } from './crew';
import { wildBody } from './encounters';
import { growlDue, pickGrowl, type GrowlRules } from './growl';
import type { PartyStore } from './party';

/*
 * A crew in the world (#465): every member not taken walks beside its owner as a body.
 *
 * - **Bodies.** Kept in step with the parties every tick: a member gets one body while its owner
 *   is in the game with a body of their own, beside them where they do not look; it goes when
 *   they leave, when it is dismissed (the wild one of #458 walks off in its place) or taken. One
 *   member never has two: bodies are keyed by owner and `instanceId`.
 * - **Following.** Its mind is the AI runtime's (`FOLLOW`), its home is its owner.
 * - **Placed back.** Left behind (too far, or no nearer for a while), it is put beside its owner
 *   again, behind them, out of their view.
 * - **Warning.** It growls toward a threat it perceives that its owner cannot see (growl.ts).
 *
 * Generic: the body is the preset's chihuahua body with the type's own numbers, on the players'
 * side. Off unless the preset's `crew.inWorld.enabled`.
 */

/** The preset's `chihuahuaEncounters.crew.inWorld`. */
export interface InWorldRules {
  readonly enabled: boolean;
  readonly followRadius: number;
  readonly runBeyond: number;
  readonly placeBackDistance: number;
  readonly placeBackSeconds: number;
  /** How each role fights. */
  readonly roles: Readonly<Record<ChihuahuaRole, CrewTactic>>;
  /** The warning (growl.ts). */
  readonly growl: GrowlRules;
  /** The lookout over its owner's back (ai/lookout.ts). */
  readonly lookout: LookoutRules;
}

/** A player who may have a crew in the world. */
export interface CrewOwner {
  readonly playerId: string;
  readonly eid: number;
  /** Where they stand and face, or null while they have no body in the world. */
  readonly at: { x: number; z: number; yaw: number } | null;
}

export interface CompanionDeps {
  readonly party: PartyStore;
  readonly types: ReadonlyMap<string, ChihuahuaDef>;
  readonly rules: () => InWorldRules;
  /** Seconds per tick. */
  readonly dt: number;
  /** Players in the game, in a fixed order. */
  readonly owners: () => readonly CrewOwner[];
  readonly clear: CrewDeps['clear'];
  /** Put a member's body in the world: its entity. */
  readonly spawn: (type: ChihuahuaDef, at: { x: number; z: number }, yaw: number) => number;
  readonly despawn: (eid: number) => void;
  /** Move a body to (x, z) at once. */
  readonly place: (eid: number, x: number, z: number, yaw: number) => void;
  /** Which way a body faces. */
  readonly yaw: (eid: number) => number;
  /** Whether a body is fighting (going for or striking a foe): it is not left behind then. */
  readonly fighting: (eid: number) => boolean;
  /** Where a body stands, or null if it is gone. */
  readonly position: (eid: number) => { x: number; z: number } | null;
  /** Send an event to everyone. */
  readonly emit: (event: SimEvent) => void;
  /** The foes a body is alert to now, by id. */
  readonly alertTo: (eid: number) => readonly number[];
  /** Foes its lookout has glanced at (#465): only its growl warns of them. */
  readonly glimpsed: (eid: number) => readonly number[];
  /** The foe a member stands guard against at the light's edge (#482): it growls at it, seen or not. */
  readonly edgeWatch?: (eid: number) => number | null;
  /** Whether player `owner` (their entity) could see fighter `eid` now. */
  readonly ownerSees: (owner: number, eid: number) => boolean;
  /** Make a body follow its owner (`AiRuntime.lead`). */
  readonly lead: (eid: number, owner: number, follow: CrewFollow) => void;
  /** Give a body its owner's command (`AiRuntime.order`; #465). Null: it follows again. */
  readonly order?: (eid: number, order: CrewOrder | null) => void;
  /** The camp fire's safe ground while it burns, or null (#465: where the crew guards). */
  readonly camp?: () => { x: number; z: number; radius: number } | null;
  /** Whether `foe` is a threat to player `owner` (their entity): a foe, not yet beaten. */
  readonly isThreat?: (owner: number, foe: number) => boolean;
  /** Which player an entity is, if it is one. */
  readonly playerIdOf?: (eid: number) => string | undefined;
}

/**
 * Commands (#465): a member told to hold keeps to where it stood and takes on foes within
 * `HOLD_RADIUS` of it; one sent back to camp walks to its place round the fire (`CAMP_PLACE` from
 * it) and, there, guards: it takes on foes on the fire's safe ground. Metres.
 */
export const HOLD_RADIUS = 5;
export const CAMP_PLACE = 3.5;
/** Near enough its place round the fire to be guarding it, metres. */
const AT_CAMP = 1.5;

/** One member's body. */
interface Body {
  readonly eid: number;
  readonly owner: string;
  readonly instanceId: string;
  readonly chihuahuaId: string;
  state: CrewState;
  /** It shows its owner what it is alert to (its role's `reveal`), and what it last showed. */
  readonly reveals: boolean;
  shown: string;
  /** The nearest it has come to its owner since it last gained ground, and when that was. */
  nearest: number;
  nearestAt: number;
  /** When it last growled (-Infinity: never). */
  growledAt: number;
  /** Its command now, as the AI has it (null: following). */
  order: CrewOrder | null;
}

export interface CrewMember {
  readonly eid: number;
  readonly owner: string;
  readonly instanceId: string;
  readonly chihuahuaId: string;
  readonly state: CrewState;
}

export interface Companions {
  /** Once a tick, before the AI thinks. */
  step(tick: number): void;
  /** Every member's body, in owner and party order. */
  bodies(): readonly CrewMember[];
  /** The member a body is, if it is one. */
  memberOf(eid: number): CrewMember | undefined;
  /**
   * Take a member's body out of the world now (it was dismissed): where it stood and faced, or
   * null if it had none.
   */
  take(owner: string, instanceId: string): { x: number; z: number; yaw: number } | null;
  /** Every body, as a full `CREW_MEMBERS` for a joining client, not emitted. */
  sync(tick: number): SimEvent;
  /**
   * Command player `owner`'s crew (#465): all of it, or member `instanceId`. Null when done, else
   * why not.
   */
  command(
    owner: string,
    state: CrewState,
    instanceId?: string,
    target?: number,
  ): CrewCommandRefusal | null;
  /** `CREW_COMMAND` (#465). */
  readonly intents: IntentHandlers;
}

/**
 * Where a body comes out or is placed back round its owner, radians from straight behind: out of
 * their view, behind, then either side.
 */
export const CREW_SLOTS = [0, 0.75, -0.75, 1.5] as const;

/**
 * Where each member stands round its owner as it follows (#465), radians from straight behind: the
 * first two a little ahead on either side, the next two beside them. Where a phone held upright
 * shows them, above the thumbs' buttons; never between the camera and its owner.
 */
export const CREW_PLACES = [2.4, -2.4, 1.6, -1.6] as const;

/**
 * The first clear spot `radius` behind its owner, by the slot, then the slots beside it: out of
 * their view. Null when none is clear.
 */
export function spotBehind(
  at: { x: number; z: number; yaw: number },
  slot: number,
  radius: number,
  clear: CrewDeps['clear'],
): { x: number; z: number } | null {
  for (const turn of [0, 0.5, -0.5, 1, -1, 1.5, -1.5]) {
    // Facing yaw looks along (-sin yaw, -cos yaw): behind is (sin yaw, cos yaw).
    const a = at.yaw + slot + turn;
    const x = at.x + Math.sin(a) * radius;
    const z = at.z + Math.cos(a) * radius;
    if (clear(x, z, at)) return { x, z };
  }
  return null;
}

/**
 * Where a new body comes out: its own place behind its owner; else, where that is not clear (the
 * fire, a rock, another body), the other places behind and beside them; else the same out at the
 * follow radius. Null when none is clear: it comes on a later tick.
 */
export function spawnSpot(
  at: { x: number; z: number; yaw: number },
  own: number,
  followRadius: number,
  clear: CrewDeps['clear'],
): { x: number; z: number } | null {
  const slots = [own, ...CREW_SLOTS.filter((s) => s !== own)];
  for (const radius of [followRadius * 0.6, followRadius])
    for (const slot of slots) {
      const spot = spotBehind(at, slot, radius, clear);
      if (spot) return spot;
    }
  return null;
}

/**
 * A member's body: the preset's chihuahua `template` with the type's own numbers (as a wild one's),
 * on the players' side (`faction`), never running for its life, a hunter (not a guarded one), and a
 * body the enemies may go for.
 */
export function memberBody(
  template: EnemyDef,
  type: ChihuahuaDef,
  faction: string,
  damageShare = 1,
): EnemyDef {
  const body = wildBody(template, type, 0);
  const damage = body.stats.DAMAGE;
  // It fights for its owner, not only when provoked (a wild one is GUARDED): what it takes on, its
  // role decides (FOLLOW, `crewTarget`).
  return {
    ...body,
    // Its blows: `damageShare` of a wild one's (#465).
    stats: damage === undefined ? body.stats : { ...body.stats, DAMAGE: damage * damageShare },
    faction,
    ai: { ...body.ai, temperament: 'HUNTER', ignoredByEnemies: false },
  };
}

export function createCompanions(deps: CompanionDeps): Companions {
  /** By `owner:instanceId`, in the order they came. */
  const byKey = new Map<string, Body>();
  const byEid = new Map<number, Body>();
  /** A body came, went or changed what it does since everyone was last told. */
  let changed = false;
  const view = (b: Body): CrewMember => ({
    eid: b.eid,
    owner: b.owner,
    instanceId: b.instanceId,
    chihuahuaId: b.chihuahuaId,
    state: b.state,
  });
  const list = (): CrewMemberState[] =>
    [...byKey.values()].map((b) => ({
      entity: b.eid,
      owner: b.owner,
      instanceId: b.instanceId,
      chihuahuaId: b.chihuahuaId,
      state: b.state,
    }));
  const keyOf = (owner: string, instanceId: string) => `${owner}\u0000${instanceId}`;

  const remove = (key: string, body: Body) => {
    byKey.delete(key);
    byEid.delete(body.eid);
    deps.despawn(body.eid);
    changed = true;
  };

  const slotOf = (index: number) => CREW_SLOTS[index % CREW_SLOTS.length] as number;
  const followFor = (rules: InWorldRules, index: number, type: ChihuahuaDef): CrewFollow => ({
    radius: rules.followRadius,
    runBeyond: rules.runBeyond,
    slot: CREW_PLACES[index % CREW_PLACES.length] as number,
    tactic: rules.roles[type.role],
    lookout: rules.lookout.turnsDegrees.length > 0 ? rules.lookout : null,
  });

  return {
    step(tick) {
      const rules = deps.rules();
      const wanted = new Set<string>();
      if (rules.enabled) {
        for (const owner of deps.owners()) {
          if (!owner.at) continue;
          const members = deps.party.get(owner.playerId).members;
          for (let i = 0; i < members.length; i++) {
            const m = members[i]!;
            if (m.taken) continue;
            const type = deps.types.get(m.chihuahuaId);
            if (!type) continue;
            const key = keyOf(owner.playerId, m.instanceId);
            wanted.add(key);
            const had = byKey.get(key);
            // Gone without us (struck from the world some other way): it comes back.
            if (had && !deps.position(had.eid)) {
              byKey.delete(key);
              byEid.delete(had.eid);
              changed = true;
            }
            const body = byKey.get(key);
            if (!body) {
              const spot = spawnSpot(owner.at, slotOf(i), rules.followRadius, deps.clear);
              // Nowhere clear behind them: it comes on a later tick.
              if (!spot) continue;
              const eid = deps.spawn(type, spot, owner.at.yaw);
              const made: Body = {
                eid,
                owner: owner.playerId,
                instanceId: m.instanceId,
                chihuahuaId: type.id,
                state: 'FOLLOW',
                reveals: rules.roles[type.role].reveal,
                shown: '',
                nearest: Math.hypot(spot.x - owner.at.x, spot.z - owner.at.z),
                nearestAt: tick,
                growledAt: -Infinity,
                order: null,
              };
              byKey.set(key, made);
              byEid.set(eid, made);
              changed = true;
              deps.lead(eid, owner.eid, followFor(rules, i, type));
              continue;
            }
            keepOrder(body);
            // Placed back beside its owner only while it goes with them.
            if (body.order?.anchor == null) placeBack(body, owner.at, rules, i, tick);
            if (body.reveals) reveal(body, tick);
            if (growlDue(rules.growl, body.eid, tick, body.growledAt, deps.dt))
              growl(body, owner, rules, tick);
          }
        }
      }
      for (const [key, body] of [...byKey]) if (!wanted.has(key)) remove(key, body);
      // Everyone hears of a body that came, went or changed what it does, in the tick it did.
      if (changed) {
        changed = false;
        deps.emit({ type: 'CREW_MEMBERS', tick, full: true, members: list() });
      }
    },
    bodies() {
      return [...byKey.values()].map(view);
    },
    memberOf(eid) {
      const b = byEid.get(eid);
      return b && view(b);
    },
    take(owner, instanceId) {
      const key = keyOf(owner, instanceId);
      const body = byKey.get(key);
      if (!body) return null;
      const p = deps.position(body.eid);
      const yaw = deps.yaw(body.eid);
      remove(key, body);
      return p && { ...p, yaw };
    },
    sync(tick) {
      return { type: 'CREW_MEMBERS', tick, full: true, members: list() };
    },
    command,
    intents: {
      CREW_COMMAND(eid, intent) {
        const owner = deps.playerIdOf?.(eid);
        const state = intent.state as unknown;
        const target = intent.target as unknown;
        const instanceId = intent.instanceId as unknown;
        if (
          owner === undefined ||
          !CREW_STATES.includes(state as CrewState) ||
          (instanceId !== undefined && typeof instanceId !== 'string') ||
          (target !== undefined && !Number.isSafeInteger(target))
        )
          return { ok: false, reason: 'INVALID_INTENT' };
        const refused = command(
          owner,
          state as CrewState,
          instanceId as string | undefined,
          target as number | undefined,
        );
        return refused === null ? { ok: true } : { ok: false, reason: refused };
      },
    },
  };

  function command(
    owner: string,
    state: CrewState,
    instanceId?: string,
    target?: number,
  ): CrewCommandRefusal | null {
    const mine = [...byKey.values()].filter((b) => b.owner === owner);
    if (mine.length === 0) return 'NO_CREW';
    const told = instanceId === undefined ? mine : mine.filter((b) => b.instanceId === instanceId);
    if (told.length === 0) return 'NO_SUCH_MEMBER';
    const who = deps.owners().find((o) => o.playerId === owner);
    if (state === 'ATTACK_TARGET') {
      if (target === undefined || !who) return 'INVALID_INTENT';
      if (!(deps.isThreat?.(who.eid, target) ?? false)) return 'NOT_A_THREAT';
      if (!deps.ownerSees(who.eid, target)) return 'NOT_SEEN';
    }
    const camp = deps.camp?.() ?? null;
    if ((state === 'RETURN_TO_CAMP' || state === 'GUARD_CAMP') && !camp) return 'NO_CAMP';
    for (const body of told) {
      const index = mine.indexOf(body);
      const here = deps.position(body.eid);
      let order: CrewOrder | null = null;
      if (state === 'HOLD' && here) order = { anchor: here, radius: HOLD_RADIUS, target: null };
      else if (state === 'ATTACK_TARGET') order = { anchor: null, radius: 0, target: target! };
      else if ((state === 'RETURN_TO_CAMP' || state === 'GUARD_CAMP') && camp)
        order = { anchor: campPlace(camp, index), radius: camp.radius, target: null, camp };
      setOrder(body, state, order);
    }
    return null;
  }

  /** Its place round the camp fire: one of four, a quarter turn apart. */
  function campPlace(camp: { x: number; z: number }, index: number): { x: number; z: number } {
    const a = Math.PI / 4 + (index % 4) * (Math.PI / 2);
    return { x: camp.x + Math.sin(a) * CAMP_PLACE, z: camp.z + Math.cos(a) * CAMP_PLACE };
  }

  function setOrder(body: Body, state: CrewState, order: CrewOrder | null): void {
    body.order = order;
    deps.order?.(body.eid, order);
    if (body.state !== state) {
      body.state = state;
      changed = true;
    }
  }

  /** A command runs its course: sent back to camp, it guards once there; its foe gone, it follows. */
  function keepOrder(body: Body): void {
    const order = body.order;
    if (!order) return;
    if (body.state === 'RETURN_TO_CAMP' && order.anchor) {
      const p = deps.position(body.eid);
      if (p && Math.hypot(p.x - order.anchor.x, p.z - order.anchor.z) <= AT_CAMP) {
        body.state = 'GUARD_CAMP';
        changed = true;
      }
    }
    if (body.state === 'ATTACK_TARGET' && order.target !== null) {
      const who = deps.owners().find((o) => o.playerId === body.owner);
      const foe = deps.position(order.target);
      // Beaten, gone, or drawn off past `COMMANDED_LEASH` from its owner: it comes back.
      const far =
        !who?.at || !foe || Math.hypot(foe.x - who.at.x, foe.z - who.at.z) > COMMANDED_LEASH;
      if (!who || far || !(deps.isThreat?.(who.eid, order.target) ?? false))
        setOrder(body, 'FOLLOW', null);
    }
  }

  /** A revealing member shows its owner every foe it is alert to, when that changes. */
  function reveal(body: Body, tick: number): void {
    const threats: { entity: number; x: number; z: number }[] = [];
    for (const foe of deps.alertTo(body.eid)) {
      const p = deps.position(foe);
      if (p) threats.push({ entity: foe, x: p.x, z: p.z });
    }
    // Told again when what it is alert to changes, not as each foe moves.
    const said = threats.map((t) => t.entity).join(',');
    if (said === body.shown) return;
    body.shown = said;
    deps.emit({
      type: 'CREW_REVEALED',
      tick,
      audience: body.owner,
      entityId: body.eid,
      instanceId: body.instanceId,
      threats,
    });
  }

  /** The warning (growl.ts): to its owner only. */
  function growl(body: Body, owner: CrewOwner, rules: InWorldRules, tick: number): void {
    const me = deps.position(body.eid);
    if (!owner.at || !me) return;
    const foes = [...new Set([...deps.alertTo(body.eid), ...deps.glimpsed(body.eid)])];
    // At the light's edge it growls at the one out there it stands against, seen or not (#482).
    const guard = deps.edgeWatch?.(body.eid) ?? null;
    const g = pickGrowl(
      rules.growl,
      me,
      owner.at,
      guard !== null ? [guard] : foes,
      deps.position,
      (foe) => guard === null && deps.ownerSees(owner.eid, foe),
    );
    if (!g) return;
    body.growledAt = tick;
    deps.emit({
      type: 'CREW_GROWLED',
      tick,
      audience: body.owner,
      entityId: body.eid,
      instanceId: body.instanceId,
      threat: g.foe,
      dx: g.dx,
      dz: g.dz,
      strength: g.strength,
    });
  }

  /**
   * Left behind: too far, or (following) no nearer for `placeBackSeconds` while out of reach.
   */
  function placeBack(
    body: Body,
    at: { x: number; z: number; yaw: number },
    rules: InWorldRules,
    index: number,
    tick: number,
  ): void {
    const p = deps.position(body.eid);
    if (!p) return;
    const gap = Math.hypot(p.x - at.x, p.z - at.z);
    // Within reach, or closing in: it is on its way.
    if (gap <= rules.runBeyond || gap < body.nearest - 0.5) {
      body.nearest = gap;
      body.nearestAt = tick;
      return;
    }
    // Fighting near its owner it is where it means to be: only too far counts then.
    const fighting = deps.fighting(body.eid);
    if (fighting) {
      body.nearest = gap;
      body.nearestAt = tick;
    }
    const stuck = !fighting && (tick - body.nearestAt) * deps.dt >= rules.placeBackSeconds;
    if (gap < rules.placeBackDistance && !stuck) return;
    const slot = slotOf(index);
    const spot = spotBehind(at, slot, rules.followRadius * 0.6, deps.clear);
    if (!spot) return;
    deps.place(body.eid, spot.x, spot.z, at.yaw);
    body.nearest = Math.hypot(spot.x - at.x, spot.z - at.z);
    body.nearestAt = tick;
  }
}
