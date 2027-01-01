/**
 * Recruiting wild chihuahuas, naming them, and each player's party (#64). The sim decides every
 * outcome: clients send the intents below and draw what the events say.
 *
 * Parties belong to players: a record names its owner by `playerId`, never by an entity id, so a
 * party survives reconnects and (later) saves. Records carry a `version` for those saves (#65 and
 * the save system add to them; they never change what a field means).
 *
 * Names are chosen by players and shown to other players. The server is the only judge of a
 * name, and every client draws names as plain text, never as markup.
 *
 * Extending: add fields, reasons and enum values; never rename or remove one in parallel mode.
 */
import type { EntityId } from './snapshot';

/** The version of `PartyRecord` and `Party` this build writes. */
export const PARTY_RECORD_VERSION = 1;

/** One recruited chihuahua. */
export interface PartyRecord {
  version: number;
  /** Stable for the life of the game: "send home" and "rename" refer to it. */
  instanceId: string;
  /** Its type, a `chihuahua` content id. */
  chihuahuaId: string;
  /** Its name: the player's choice, or the type's name until they choose one. */
  name: string;
  /** Whether the player has chosen its name yet (the naming prompt waits until then). */
  named: boolean;
  level: number;
  /** The in-game day it joined. */
  joinedDay: number;
  /**
   * Knocked out and not revived by dawn: taken (#71 sets it). A taken member stays in the party
   * but its passive does not count (#458). Absent means not taken.
   */
  taken?: boolean;
}

/** A player's party: at most `MAX_PARTY_SIZE` records, in the order they joined. */
export interface Party {
  version: number;
  /** The owner's `playerId`. */
  owner: string;
  members: PartyRecord[];
}

/** Why a party changed (in `PARTY_CHANGED`). */
export const PARTY_CHANGE_REASONS = [
  /** A chihuahua joined. */
  'RECRUITED',
  /** One was sent home (to make room for another, or later by choice). */
  'SENT_HOME',
  /** One was named. */
  'NAMED',
  /** Not a change: the whole party, sent on join, reconnect or reload. */
  'SYNC',
  /** One was dismissed by its owner and went back to the forest (#458). */
  'DISMISSED',
  /** One was taken (#71): it stays in the party, its passive does not count. */
  'TAKEN',
  /** A taken one was given back: its passive counts again. */
  'RETURNED',
] as const;
export type PartyChangeReason = (typeof PARTY_CHANGE_REASONS)[number];

/** How a trial ended (in `TRIAL_ENDED`). */
export const TRIAL_OUTCOMES = [
  /** Done: it joins the party. */
  'WON',
  /** The owner went down, walked off, lost it or let it be driven off: it leaves for the day. */
  'FAILED',
  /** The owner left the game: no harm done, and it may be tried again. */
  'ABANDONED',
] as const;
export type TrialOutcome = (typeof TRIAL_OUTCOMES)[number];

/**
 * Why a recruitment or a name was refused (`INTENT_RESULT.reason`, `RECRUIT_REFUSED.reason`,
 * `NAME_REJECTED.reason`).
 */
export const RECRUIT_REFUSALS = [
  /** The payload is malformed. */
  'INVALID_INTENT',
  /** No wild chihuahua there (or it left). */
  'NO_TARGET',
  /** Too far away. */
  'OUT_OF_RANGE',
  /** It has no such method, or the method cannot be used on a wild one (`PURIFY`). */
  'NO_SUCH_METHOD',
  /** An offering without everything it asks for: `RECRUIT_REFUSED.missing` says what. */
  'MISSING_ITEMS',
  /** The party is full and no member was chosen to send home. */
  'PARTY_FULL',
  /** The member chosen to send home is not in the party. */
  'NO_SUCH_MEMBER',
  /** Someone else got there first, or is already doing its trial. */
  'ALREADY_CLAIMED',
  /** It is provoked, warning, or yielding: it won't listen now. */
  'NOT_LISTENING',
  /** The player is already in a trial. */
  'BUSY',
  /** An offering other than what it asks for: it growls (a warning, then it bites). */
  'WRONG_OFFER',
  /** A trial of darkness while the player stands in light (by day, or by a fire): wait. */
  'NEEDS_DARK',
  /** Names: empty after trimming. */
  'EMPTY',
  /** Names: longer than `NAME_MAX_LENGTH`. */
  'TOO_LONG',
  /** Names: a character that is not allowed, or not starting with a letter. */
  'CHARACTERS',
  /** Names: another member of the party already has it. */
  'DUPLICATE',
  /** Names: the server's filter refused it. */
  'BLOCKED',
] as const;
export type RecruitRefusal = (typeof RECRUIT_REFUSALS)[number];

/** Names: the most characters (code points, after normalising). */
export const NAME_MAX_LENGTH = 16;

/** One item an offering lacks, and how many of it the player has. */
export interface MissingItem {
  itemId: string;
  needed: number;
  have: number;
}

declare module './intent' {
  interface IntentPayloads {
    /**
     * Try to recruit wild chihuahua `targetEntity` by its recruitment method `method` (an index
     * into the type's `recruitment`). An offering starts an interaction channel and the items are
     * taken, all at once, only when it completes; a trial starts the trial. With a full party,
     * `sendHome` names the member that makes room, and leaves only if the recruitment succeeds.
     * `items`, when given, is what the player offers: anything but the type's ask is a wrong
     * offer, and it growls.
     */
    RECRUIT: {
      targetEntity: EntityId;
      method: number;
      sendHome?: string;
      items?: { itemId: string; count: number }[];
    };
    /** Name party member `instanceId`. Answered `ok`, or refused with a name reason. */
    NAME_CHIHUAHUA: { instanceId: string; name: string };
    /** Send party member `instanceId` home now (it leaves the party). */
    PARTY_SEND_HOME: { instanceId: string };
    /**
     * Dismiss party member `instanceId` (#458): it leaves the party, its passive ends that tick,
     * and it goes back to the forest beside its owner, walking off. Refused with
     * `NO_SUCH_MEMBER` or `INVALID_INTENT`.
     */
    PARTY_DISMISS: { instanceId: string };
    /**
     * Command the crew in the world (#465): `state` for the whole party, or for member `instanceId`
     * alone. `ATTACK_TARGET` needs `target`, a foe its owner can see. Answered `ok`, or refused with
     * a `CREW_COMMAND_REFUSALS` reason. Both go to the owner only; the new state reaches everyone in
     * `CREW_MEMBERS`, as any change does.
     */
    CREW_COMMAND: { state: CrewState; instanceId?: string; target?: EntityId };
  }
}

/** Why a crew command was refused (`INTENT_RESULT.reason`, #465). */
export const CREW_COMMAND_REFUSALS = [
  /** The payload is malformed: an unknown state, or `ATTACK_TARGET` without a target. */
  'INVALID_INTENT',
  /** No member of the crew is in the world to command. */
  'NO_CREW',
  /** No member `instanceId` in the world. */
  'NO_SUCH_MEMBER',
  /** `ATTACK_TARGET`: its owner cannot see that target. */
  'NOT_SEEN',
  /** `ATTACK_TARGET`: that target is not a threat (not a foe, or already beaten). */
  'NOT_A_THREAT',
  /** `RETURN_TO_CAMP` or `GUARD_CAMP` with no camp fire lit. */
  'NO_CAMP',
] as const;
export type CrewCommandRefusal = (typeof CREW_COMMAND_REFUSALS)[number];

declare module './messages' {
  interface SimEventPayloads {
    /** The owner's whole party now. Private: `audience` is the owner. */
    PARTY_CHANGED: { reason: PartyChangeReason; party: Party; instanceId?: string };
    /**
     * `entityId` recruited a chihuahua: the room hears of it (public). `chihuahuaEntity` was the
     * wild one, which leaves the world.
     */
    CHIHUAHUA_RECRUITED: {
      entityId: EntityId;
      playerId: string;
      chihuahuaEntity: EntityId;
      chihuahuaId: string;
      rarity: string;
      instanceId: string;
      name: string;
    };
    /**
     * A recruitment didn't happen, for a reason the player should see (an offering that lacks
     * items, a full party, someone else first). Private: `audience` is the player.
     */
    RECRUIT_REFUSED: {
      entityId: EntityId;
      chihuahuaEntity: EntityId;
      reason: RecruitRefusal;
      missing?: MissingItem[];
    };
    /**
     * `entityId` began a trial with wild chihuahua `chihuahuaEntity`: `challenge` is the type's
     * trial challenge, lasting `seconds` when timed. Public, so helpers can see it.
     */
    TRIAL_STARTED: {
      entityId: EntityId;
      playerId: string;
      chihuahuaEntity: EntityId;
      challenge: string;
      seconds?: number;
      /** Players counted for co-op scaling, the owner included. */
      players: number;
    };
    /** How far a trial is: `progress` from 0 to 1. Private to the owner, about once a second. */
    TRIAL_PROGRESS: { entityId: EntityId; chihuahuaEntity: EntityId; progress: number };
    /** A trial ended. Public. */
    TRIAL_ENDED: {
      entityId: EntityId;
      playerId: string;
      chihuahuaEntity: EntityId;
      outcome: TrialOutcome;
    };
    /**
     * What type wild chihuahuas are (not in the snapshot): sent to everyone as each one appears,
     * and in `full` to a client that joins or reconnects. A gone one's id may be reused: a later
     * entry for the same id replaces it, and only `CHIHUAHUA` entities count.
     */
    WILD_CHIHUAHUAS: { full: boolean; chihuahuas: { entity: EntityId; chihuahuaId: string }[] };
    /** A name was refused: the prompt stays, with the reason. Private to the player. */
    NAME_REJECTED: { instanceId: string; reason: RecruitRefusal };
    /**
     * The crew in the world (#465): every party member's body, whose it is and what it is doing
     * (its health is in the snapshot, as any fighter's). Sent to everyone in `full` whenever a
     * body comes, goes or changes state, and to a client that joins or reconnects.
     */
    CREW_MEMBERS: { full: boolean; members: CrewMemberState[] };
    /**
     * What a revealing crew member (#465: a `SCOUT`) shows its owner: every foe it is alert to, and
     * where, each time that changes (empty once there are none). Private to the owner.
     */
    CREW_REVEALED: {
      entityId: EntityId;
      instanceId: string;
      threats: { entity: EntityId; x: number; z: number }[];
    };
    /**
     * A crew member growls toward a threat it perceives that its owner cannot see (#465), at most
     * once in the preset's `growl.everySeconds`. `dx`, `dz`: the way from the member to the threat then,
     * a unit vector; `strength`: 0 to 1, higher the nearer the threat is to its owner. No sound
     * yet (#66). Private to the owner.
     */
    CREW_GROWLED: {
      entityId: EntityId;
      instanceId: string;
      /** What it growls at: the client follows it while the sign shows. */
      threat: EntityId;
      dx: number;
      dz: number;
      strength: number;
    };
    /**
     * A following crew member turns its look aside for a while (#465, the lookout): `look` radians
     * added to its facing (positive: to its left), for `seconds`. To everyone, for its head.
     */
    CREW_LOOKED: { entityId: EntityId; look: number; seconds: number };
  }
}

/** What a party member in the world is doing, as its owner (or the server) last set it (#465). */
export const CREW_STATES = [
  'FOLLOW',
  'HOLD',
  'ATTACK_TARGET',
  'RETURN_TO_CAMP',
  'GUARD_CAMP',
] as const;
export type CrewState = (typeof CREW_STATES)[number];

/** One party member's body in the world (#465). */
export interface CrewMemberState {
  entity: EntityId;
  /** Its owner's `playerId`. */
  owner: string;
  /** Which of their party it is (`PartyRecord.instanceId`). */
  instanceId: string;
  /** Its type, for its look. */
  chihuahuaId: string;
  state: CrewState;
}
