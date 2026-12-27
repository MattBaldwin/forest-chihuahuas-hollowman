import { resolveText, type ChihuahuaDef, type ChihuahuaEncounters } from '@fch/content';
import {
  MAX_PARTY_SIZE,
  type InteractionRefusal,
  type MissingItem,
  type RecruitRefusal,
  type TrialOutcome,
} from '@fch/protocol';
import type { EventBus } from '../events';
import type { IntentHandlers, IntentOutcome } from '../intents';
import type { InteractionProvider } from '../interaction/interaction';
import type { Encounters } from './encounters';
import { checkName, type NameFilter } from './names';
import type { PartyStore } from './party';

/*
 * Recruiting a wild chihuahua (#64): the methods are data (each type's `recruitment`), and the
 * sim decides every outcome. No content id is special.
 *
 * OFFERING: the `RECRUIT` intent starts an interaction channel (`CHIHUAHUA` target); the items
 *   are checked again and taken, all at once, only when it completes. Two players: whoever
 *   completes first wins, the other keeps their items. Moving, being hurt or leaving interrupts
 *   it and nothing is taken.
 * TRIAL: one player owns it (by playerId); others nearby may help, and each one counted when it
 *   starts scales it by data (`recruit.coop`), so it works solo and in co-op.
 *   DUEL: it fights its player and yields at its floor; yielding is winning. It is never beaten.
 *   DEFEND: the forest's `defend.attacker`s come for it; keep it from being driven off until the
 *     time is up.
 *   ENDURE_DARK: stay near it and out of all light for the time.
 *   FOLLOW: it runs ahead a stretch at a time, waiting while its player falls behind; keep it in
 *     sight for the whole run.
 *   A trial fails if its player goes down or walks off, or its own rule breaks: it then leaves
 *   for the day (no bite: a failed trial is not an insult). A player who leaves the game simply
 *   abandons it.
 * PURIFY: never on a wild one; a Hollowed chihuahua's (#71).
 *
 * A full party: the player picks a member to send home first, and it leaves only as the new one
 * joins, in the same step. Nothing is taken, and no trial starts, unless the new one would fit.
 * The recruit joins under its type's name at once; the player names it when they like.
 */

type Recruit = ChihuahuaEncounters['recruit'];

/** How a trial is going. */
interface Trial {
  readonly dog: number;
  readonly owner: string;
  readonly ownerEid: number;
  readonly def: ChihuahuaDef;
  readonly challenge: string;
  readonly sendHome: string | undefined;
  /** Players counted for co-op scaling. */
  readonly players: number;
  /** Seconds of the trial's own work needed (timed trials, FOLLOW). */
  readonly seconds: number;
  /** Ticks of work done so far. */
  done: number;
  /** Ticks in a row its rule has been broken (ENDURE_DARK, FOLLOW). */
  breaking: number;
  /** DEFEND: the attackers. */
  readonly attackers: number[];
  /** FOLLOW: where it is running to. */
  leg: { x: number; z: number } | null;
  lastProgress: number;
}

export interface RecruitmentDeps {
  readonly events: EventBus;
  readonly tick: () => number;
  readonly dt: number;
  readonly config: () => Recruit;
  readonly yieldShare: () => number;
  readonly types: ReadonlyMap<string, ChihuahuaDef>;
  readonly encounters: Encounters;
  readonly party: PartyStore;
  readonly names: NameFilter;
  readonly day: () => number;
  /** The acting player's id, or undefined for anything else. */
  playerIdOf(eid: number): string | undefined;
  /** A connected player's entity, or undefined. */
  entityOf(playerId: string): number | undefined;
  /** Connected, standing players: id, entity, place. */
  players(): readonly { id: string; eid: number; x: number; z: number }[];
  position(eid: number): { x: number; y: number; z: number } | null;
  /** Whether a fighter is up (not down or defeated). */
  up(eid: number): boolean;
  yielded(eid: number): boolean;
  /** Health now and at most; `setHealth` raises both (co-op DUEL) and moves the floor with them. */
  health(eid: number): { current: number; max: number };
  setHealth(eid: number, current: number, max: number): void;
  /** Whether an entity stands in light (any source, the sky included). */
  lit(eid: number): boolean;
  /** The players observing an entity (#45). */
  observedBy(eid: number): readonly string[];
  /** Start tracking who observes an entity (FOLLOW: its player must keep it in sight). */
  watch(eid: number): void;
  /** How many of `itemId` the player has, and take items (all or nothing). */
  count(eid: number, itemId: string): number;
  take(eid: number, items: readonly { itemId: string; count: number }[]): boolean;
  awardXp(eid: number, rarity: ChihuahuaDef['rarity']): void;
  /** Start an offering's channel (the interaction runtime's `begin`). */
  beginChannel(eid: number, dog: number): IntentOutcome;
  /** The entity `eid`'s running channel targets, if it is an offering's (a CHIHUAHUA). */
  channelDog(eid: number): number | undefined;
  ai: {
    provoke(eid: number, by: number): void;
    calm(eid: number): void;
    setHome(eid: number, x: number, z: number): void;
    expose(eid: number, on: boolean): void;
  };
  spawnEnemy(enemyId: string, at: { x: number; z: number }, yaw: number): number;
  walkable(x: number, z: number): boolean;
  rng: { next(): number };
}

export interface Recruitment {
  /** Run each tick before encounters update (a DUEL's yield is a win, not a retreat). */
  step(tick: number): void;
  /** The `CHIHUAHUA` interaction provider: an offering's channel. */
  readonly provider: InteractionProvider;
  readonly intents: IntentHandlers;
  /** The trial `playerId` is in, if any (tests, tools). */
  trialOf(playerId: string): { dog: number; challenge: string; progress: number } | undefined;
}

const refuse = (reason: RecruitRefusal): IntentOutcome => ({ ok: false, reason });
const isIndex = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const DOG_RADIUS = 0.18;

export function createRecruitment(deps: RecruitmentDeps): Recruitment {
  const { events } = deps;
  const ticks = (seconds: number) => Math.max(1, Math.round(seconds / deps.dt));
  const trials = new Map<number, Trial>();
  /** Offerings asked for and channelling, by player entity. */
  const offers = new Map<number, { dog: number; method: number; sendHome?: string }>();
  /** The player entity whose `RECRUIT` is starting its channel right now (else none). */
  let starting: number | undefined;

  const typeOf = (dog: number) => {
    const id = deps.encounters.typeOf(dog);
    return id === undefined ? undefined : deps.types.get(id);
  };

  const refused = (
    eid: number,
    dog: number,
    reason: RecruitRefusal,
    missing?: MissingItem[],
  ): IntentOutcome => {
    const playerId = deps.playerIdOf(eid);
    events.emit({
      type: 'RECRUIT_REFUSED',
      tick: deps.tick(),
      ...(playerId !== undefined ? { audience: playerId } : {}),
      entityId: eid,
      chihuahuaEntity: dog,
      reason,
      ...(missing ? { missing } : {}),
    });
    return refuse(reason);
  };

  const missingFor = (eid: number, items: readonly { item: string; count: number }[]) =>
    items
      .map((i) => ({ itemId: i.item, needed: i.count, have: deps.count(eid, i.item) }))
      .filter((m) => m.have < m.needed);

  const within = (eid: number, dog: number, radius: number): boolean => {
    const a = deps.position(eid);
    const b = deps.position(dog);
    return !!a && !!b && Math.hypot(a.x - b.x, a.z - b.z) <= radius;
  };

  /** Whether the party has room for one more, counting the member sent home. */
  const room = (playerId: string, sendHome: string | undefined): RecruitRefusal | null => {
    if (sendHome !== undefined && !deps.party.member(playerId, sendHome)) return 'NO_SUCH_MEMBER';
    const after = deps.party.size(playerId) - (sendHome !== undefined ? 1 : 0);
    return after >= MAX_PARTY_SIZE ? 'PARTY_FULL' : null;
  };

  /** It joins `eid`'s party: the record, the XP, the announcement; the wild one leaves. */
  const join = (eid: number, dog: number, def: ChihuahuaDef, sendHome?: string): boolean => {
    const playerId = deps.playerIdOf(eid);
    if (playerId === undefined) return false;
    const name = resolveText(def.name);
    const record = deps.party.add(
      playerId,
      { chihuahuaId: def.id, name, day: deps.day() },
      sendHome,
    );
    if (!record) return false;
    deps.awardXp(eid, def.rarity);
    deps.encounters.recruited(dog, playerId, deps.tick());
    events.emit({
      type: 'CHIHUAHUA_RECRUITED',
      tick: deps.tick(),
      entityId: eid,
      playerId,
      chihuahuaEntity: dog,
      chihuahuaId: def.id,
      rarity: def.rarity,
      instanceId: record.instanceId,
      name: record.name,
    });
    return true;
  };

  // --- Trials ---------------------------------------------------------------------------------

  const end = (t: Trial, outcome: TrialOutcome) => {
    trials.delete(t.dog);
    deps.encounters.engage(t.dog, false);
    deps.ai.expose(t.dog, false);
    deps.ai.calm(t.dog);
    events.emit({
      type: 'TRIAL_ENDED',
      tick: deps.tick(),
      entityId: t.ownerEid,
      playerId: t.owner,
      chihuahuaEntity: t.dog,
      outcome,
    });
    if (outcome === 'WON') {
      // It joins; if the party can't take it now (filled meanwhile), it stays, calm, to be asked.
      join(t.ownerEid, t.dog, t.def, t.sendHome);
    } else if (outcome === 'FAILED') {
      deps.encounters.leave(t.dog, t.owner, deps.tick());
    }
  };

  const progress = (t: Trial) => Math.min(1, t.done / ticks(t.seconds));

  const nextLeg = (t: Trial, from: { x: number; z: number }, owner: { x: number; z: number }) => {
    const away = Math.atan2(from.z - owner.z, from.x - owner.x);
    const { legMetres } = deps.config().follow;
    for (let i = 0; i < 12; i++) {
      // Onwards, away from its player, turning a little more each try.
      const a = away + (deps.rng.next() - 0.5) * (0.6 + i * 0.25);
      const x = from.x + Math.cos(a) * legMetres;
      const z = from.z + Math.sin(a) * legMetres;
      if (deps.walkable(x, z)) return { x, z };
    }
    return null;
  };

  /** One tick of a trial: its rule, then whether it is done. */
  const advance = (t: Trial, tick: number) => {
    const cfg = deps.config();
    const ownerEid = deps.entityOf(t.owner);
    const dogAt = deps.position(t.dog);
    if (ownerEid === undefined || ownerEid !== t.ownerEid) return end(t, 'ABANDONED');
    if (!dogAt) return end(t, 'ABANDONED');
    if (!deps.up(ownerEid) || !within(ownerEid, t.dog, cfg.leaveRadius)) return end(t, 'FAILED');
    const owner = deps.position(ownerEid)!;
    switch (t.challenge) {
      case 'DUEL':
        // Yielding to its player's side is the win; it fights back the whole time.
        if (deps.yielded(t.dog)) return end(t, 'WON');
        deps.ai.provoke(t.dog, ownerEid);
        return;
      case 'DEFEND':
        if (deps.yielded(t.dog)) return end(t, 'FAILED');
        t.done++;
        break;
      case 'ENDURE_DARK': {
        const near = within(ownerEid, t.dog, cfg.endureDark.radius);
        if (near && !deps.lit(ownerEid)) {
          t.done++;
          t.breaking = 0;
        } else if (++t.breaking > ticks(cfg.endureDark.graceSeconds)) return end(t, 'FAILED');
        break;
      }
      case 'FOLLOW': {
        const gap = Math.hypot(owner.x - dogAt.x, owner.z - dogAt.z);
        const seen = deps.observedBy(t.dog).includes(t.owner);
        if (gap <= cfg.follow.radius && seen) t.breaking = 0;
        else if (++t.breaking > ticks(cfg.follow.loseSeconds)) return end(t, 'FAILED');
        // It runs only while its player keeps up: then the run counts.
        if (gap <= cfg.follow.waitDistance) {
          t.done++;
          if (!t.leg || Math.hypot(t.leg.x - dogAt.x, t.leg.z - dogAt.z) < 1.5) {
            t.leg = nextLeg(t, dogAt, owner);
            if (t.leg) deps.ai.setHome(t.dog, t.leg.x, t.leg.z);
          }
        } else if (t.leg) {
          // Wait where it stands.
          t.leg = null;
          deps.ai.setHome(t.dog, dogAt.x, dogAt.z);
        }
        break;
      }
      default:
        return end(t, 'ABANDONED');
    }
    if (t.done >= ticks(t.seconds)) return end(t, 'WON');
    if (tick - t.lastProgress >= ticks(1)) {
      t.lastProgress = tick;
      events.emit({
        type: 'TRIAL_PROGRESS',
        tick,
        audience: t.owner,
        entityId: t.ownerEid,
        chihuahuaEntity: t.dog,
        progress: progress(t),
      });
    }
  };

  const startTrial = (
    eid: number,
    playerId: string,
    dog: number,
    def: ChihuahuaDef,
    method: Extract<ChihuahuaDef['recruitment'][number], { kind: 'TRIAL' }>,
    sendHome: string | undefined,
  ): IntentOutcome => {
    const cfg = deps.config();
    if (method.challenge === 'ENDURE_DARK' && deps.lit(eid)) return refused(eid, dog, 'NEEDS_DARK');
    const helpers = deps.players().filter((p) => within(p.eid, dog, cfg.helpRadius)).length;
    const players = Math.max(1, helpers);
    const extra = players - 1;
    const base = method.durationSeconds ?? cfg.defaultSeconds;
    const t: Trial = {
      dog,
      owner: playerId,
      ownerEid: eid,
      def,
      challenge: method.challenge,
      sendHome,
      players,
      seconds: base * (1 + cfg.coop.seconds * extra),
      done: 0,
      breaking: 0,
      attackers: [],
      leg: null,
      lastProgress: deps.tick(),
    };
    trials.set(dog, t);
    deps.encounters.engage(dog, true);
    const tick = deps.tick();
    events.emit({
      type: 'TRIAL_STARTED',
      tick,
      entityId: eid,
      playerId,
      chihuahuaEntity: dog,
      challenge: method.challenge,
      ...(method.challenge === 'DUEL' ? {} : { seconds: t.seconds }),
      players,
    });
    if (method.challenge === 'DUEL') {
      const h = deps.health(dog);
      const scale = 1 + cfg.coop.duelHealth * extra;
      if (scale !== 1) deps.setHealth(dog, h.current * scale, h.max * scale);
      deps.ai.provoke(dog, eid);
    } else if (method.challenge === 'FOLLOW') {
      deps.watch(dog);
    } else if (method.challenge === 'DEFEND') {
      deps.ai.expose(dog, true);
      const at = deps.position(dog)!;
      const n = Math.round(cfg.defend.attackers * (1 + cfg.coop.attackers * extra));
      for (let i = 0; i < n; i++) {
        for (let tries = 0; tries < 8; tries++) {
          const a = deps.rng.next() * 2 * Math.PI;
          const x = at.x + Math.cos(a) * cfg.defend.distance;
          const z = at.z + Math.sin(a) * cfg.defend.distance;
          if (!deps.walkable(x, z)) continue;
          t.attackers.push(
            deps.spawnEnemy(cfg.defend.attacker, { x, z }, Math.atan2(x - at.x, z - at.z)),
          );
          break;
        }
      }
    }
    return { ok: true };
  };

  // --- Intents ----------------------------------------------------------------------------------

  const intents: IntentHandlers = {
    RECRUIT(eid, intent) {
      const { targetEntity: dog, method: index, sendHome, items } = intent;
      if (!isIndex(dog) || !isIndex(index)) return refuse('INVALID_INTENT');
      if (sendHome !== undefined && typeof sendHome !== 'string') return refuse('INVALID_INTENT');
      if (items !== undefined && !Array.isArray(items)) return refuse('INVALID_INTENT');
      const playerId = deps.playerIdOf(eid);
      if (playerId === undefined) return refuse('INVALID_INTENT');
      const def = typeOf(dog);
      if (!def) return refuse('NO_TARGET');
      const method = def.recruitment[index];
      if (!method || method.kind === 'PURIFY') return refuse('NO_SUCH_METHOD');
      const cfg = deps.config();
      if (!within(eid, dog, cfg.reach)) return refuse('OUT_OF_RANGE');
      if (trials.has(dog)) return refused(eid, dog, 'ALREADY_CLAIMED');
      if (!deps.encounters.listening(dog) || deps.yielded(dog))
        return refused(eid, dog, 'NOT_LISTENING');
      if ([...trials.values()].some((t) => t.owner === playerId)) return refused(eid, dog, 'BUSY');
      const full = room(playerId, sendHome);
      if (full) return refused(eid, dog, full);
      if (method.kind === 'TRIAL') return startTrial(eid, playerId, dog, def, method, sendHome);
      // An offering. Something other than its ask: it growls.
      if (items !== undefined) {
        const offered = new Map<string, number>();
        for (const i of items as unknown[]) {
          const it = i as { itemId?: unknown; count?: unknown };
          if (typeof it?.itemId !== 'string' || !isIndex(it.count)) return refuse('INVALID_INTENT');
          offered.set(it.itemId, (offered.get(it.itemId) ?? 0) + it.count);
        }
        const asked = new Map(method.items.map((i) => [i.item as string, i.count]));
        const same =
          offered.size === asked.size && [...asked].every(([id, n]) => offered.get(id) === n);
        if (!same) {
          deps.encounters.warn(dog, eid, deps.tick());
          return refused(eid, dog, 'WRONG_OFFER');
        }
      }
      const missing = missingFor(eid, method.items);
      if (missing.length > 0) return refused(eid, dog, 'MISSING_ITEMS', missing);
      // A second tap must not lose an offer already held out: the new one replaces it only if
      // its channel really starts (starting it gives up the old channel).
      const running = offers.get(eid);
      offers.set(eid, { dog, method: index, ...(sendHome !== undefined ? { sendHome } : {}) });
      starting = eid;
      let begun: IntentOutcome;
      try {
        begun = deps.beginChannel(eid, dog);
      } finally {
        starting = undefined;
      }
      if (!begun.ok) {
        if (running) offers.set(eid, running);
        else offers.delete(eid);
      }
      return begun;
    },
    NAME_CHIHUAHUA(eid, intent) {
      const playerId = deps.playerIdOf(eid);
      if (playerId === undefined || typeof intent.instanceId !== 'string') {
        return refuse('INVALID_INTENT');
      }
      if (!deps.party.member(playerId, intent.instanceId)) return refuse('NO_SUCH_MEMBER');
      const others = deps.party
        .get(playerId)
        .members.filter((m) => m.instanceId !== intent.instanceId && m.named)
        .map((m) => m.name);
      const checked = checkName(intent.name, deps.names, others);
      if (!checked.ok) {
        events.emit({
          type: 'NAME_REJECTED',
          tick: deps.tick(),
          audience: playerId,
          instanceId: intent.instanceId,
          reason: checked.reason,
        });
        return refuse(checked.reason);
      }
      deps.party.rename(playerId, intent.instanceId, checked.name);
      return { ok: true };
    },
    PARTY_SEND_HOME(eid, intent) {
      const playerId = deps.playerIdOf(eid);
      if (playerId === undefined || typeof intent.instanceId !== 'string') {
        return refuse('INVALID_INTENT');
      }
      return deps.party.sendHome(playerId, intent.instanceId)
        ? { ok: true }
        : refuse('NO_SUCH_MEMBER');
    },
  };

  // --- The offering's channel -------------------------------------------------------------------

  const provider: InteractionProvider = {
    kind: 'CHIHUAHUA',
    locate(dog) {
      const at = typeOf(dog) ? deps.position(dog) : null;
      return at ? { ...at, radius: DOG_RADIUS } : null;
    },
    begin(eid, dog): ReturnType<InteractionProvider['begin']> {
      // Only through `RECRUIT`, which checked the ask: a bare BEGIN_INTERACTION offers nothing,
      // even with an offer left over from an interrupted channel.
      const offer = offers.get(eid);
      if (starting !== eid || !offer || offer.dog !== dog) {
        return { ok: false, reason: 'INVALID_INTENT' };
      }
      return { ok: true, seconds: deps.config().offerSeconds };
    },
    blocked(dog): InteractionRefusal | null {
      if (!typeOf(dog)) return 'NO_TARGET';
      if (trials.has(dog) || !deps.encounters.listening(dog)) return 'IN_USE';
      return null;
    },
    complete(eid, dog) {
      const offer = offers.get(eid);
      offers.delete(eid);
      if (!offer || offer.dog !== dog) return;
      const playerId = deps.playerIdOf(eid);
      const def = typeOf(dog);
      // Someone else's offering completed first this tick: theirs it is, and these items stay.
      if (!def || playerId === undefined) return void refused(eid, dog, 'ALREADY_CLAIMED');
      const method = def.recruitment[offer.method];
      if (method?.kind !== 'OFFERING') return void refused(eid, dog, 'NO_SUCH_METHOD');
      const full = room(playerId, offer.sendHome);
      if (full) return void refused(eid, dog, full);
      // All or nothing: if items were dropped or used while it was held out, none are taken.
      const ask = method.items.map((i) => ({ itemId: i.item, count: i.count }));
      if (!deps.take(eid, ask)) {
        return void refused(eid, dog, 'MISSING_ITEMS', missingFor(eid, method.items));
      }
      join(eid, dog, def, offer.sendHome);
    },
  };

  return {
    step(tick) {
      for (const t of [...trials.values()]) advance(t, tick);
      // An offer lives only as long as its channel: interrupted, cancelled or gone, it is dropped.
      for (const [eid, o] of offers) {
        if (!typeOf(o.dog) || deps.channelDog(eid) !== o.dog) offers.delete(eid);
      }
    },
    provider,
    intents,
    trialOf(playerId) {
      for (const t of trials.values()) {
        if (t.owner === playerId)
          return { dog: t.dog, challenge: t.challenge, progress: progress(t) };
      }
      return undefined;
    },
  };
}
