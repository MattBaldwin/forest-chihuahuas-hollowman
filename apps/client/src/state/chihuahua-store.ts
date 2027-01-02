/**
 * What the chihuahua HUD shows (#64): the local player's party, the wild chihuahuas the authority
 * has told us about (their type arrives with their barks), the trial in progress, the cue for a
 * bark or a growl, and a short notice ("Needs 2 Marshmallow, you have 1"). Everything arrives as
 * events; buttons only send intents (bible Non-Negotiable #3).
 *
 * Names come from players. They are only ever drawn as React text, never as markup.
 */
import { ChihuahuaType, ItemType, resolveText, type ChihuahuaDef } from '@fch/content';
import type { EntityId, MissingItem, Party, RecruitRefusal, SimEvent } from '@fch/protocol';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import { gameContent } from '../content';
import { dispatchIntent, gameStore, onGameEvents } from './game-store';

export interface TrialView {
  dog: EntityId;
  challenge: string;
  /** 0–1, as the authority last said. */
  progress: number;
}

/** A sound with a direction: a bark carrying through the trees, or a growl at the player. */
export interface Cue {
  id: number;
  kind: 'BARK' | 'GROWL';
  /** Where it came from (world metres). */
  x: number;
  z: number;
  /** `performance.now()` when it arrived. */
  at: number;
}

/**
 * One of the player's own crew growls at a threat they cannot see (#465): who (its body and name),
 * at what (followed while the sign shows), the way it faced then, and when it arrived.
 */
export interface CrewGrowl {
  id: number;
  member: EntityId;
  threat: EntityId;
  name: string;
  dx: number;
  dz: number;
  /** `performance.now()` when it arrived. */
  at: number;
}

export interface ChihuahuaNotice {
  id: number;
  text: string;
  tone: 'GAIN' | 'REFUSED';
}

export interface ChihuahuaState {
  party: Party | null;
  /** Wild chihuahuas' types by entity, learnt from their barks. */
  wild: ReadonlyMap<EntityId, string>;
  /** Crew members' bodies in the world (#465), everyone's: their types by entity. */
  crew: ReadonlyMap<EntityId, string>;
  trial: TrialView | null;
  cue: Cue | null;
  /** The last crew growl (#465), for its sign and the member's pose. */
  growl: CrewGrowl | null;
  /** `performance.now()` when a rush at the local player last began (#482: the growl speaks again). */
  rushAt?: number;
  notice: ChihuahuaNotice | null;
  /** Party members whose naming prompt the player put away (it comes back from the party list). */
  skipped: ReadonlySet<string>;
  /**
   * The party is full and the player pressed a method on `dog`: the chooser of who goes home is
   * open. Choosing sends the recruitment with that member; nobody leaves unless it succeeds.
   */
  choosing: { dog: EntityId; method: number } | null;
}

export const INITIAL_CHIHUAHUA_STATE: ChihuahuaState = {
  party: null,
  wild: new Map(),
  crew: new Map(),
  trial: null,
  cue: null,
  growl: null,
  notice: null,
  skipped: new Set(),
  choosing: null,
};

export const chihuahuaStore = createStore<ChihuahuaState>()(() => INITIAL_CHIHUAHUA_STATE);

export function useChihuahuaState<T>(selector: (s: ChihuahuaState) => T): T {
  return useStore(chihuahuaStore, selector);
}

let seq = 0;
const now = () => (typeof performance === 'undefined' ? Date.now() : performance.now());

function notify(text: string, tone: ChihuahuaNotice['tone']): void {
  chihuahuaStore.setState({ notice: { id: ++seq, text, tone } });
}

function itemName(itemId: string): string {
  const def = gameContent().get(ItemType, itemId);
  return def ? resolveText(def.name) : itemId;
}

/** An item's name as a button says it: "MARSHMALLOW". */
export function itemLabel(itemId: string): string {
  return itemName(itemId).toUpperCase();
}

export function typeDef(chihuahuaId: string): ChihuahuaDef | undefined {
  return gameContent().get(ChihuahuaType, chihuahuaId);
}

/** "2 MARSHMALLOW, YOU HAVE 1 · 1 TORCH, YOU HAVE 0" (owner: a button says what's missing). */
export function missingText(missing: readonly MissingItem[]): string {
  return missing.map((m) => `${m.needed} ${itemLabel(m.itemId)}, YOU HAVE ${m.have}`).join(' · ');
}

const CHALLENGE_TEXT: Readonly<Record<string, string>> = {
  DUEL: 'Duel it: it yields when beaten',
  DEFEND: 'Defend it from the forest',
  ENDURE_DARK: 'Stay near it, out of the light',
  FOLLOW: 'Follow it: keep it in sight',
};

export function challengeText(challenge: string): string {
  return CHALLENGE_TEXT[challenge] ?? challenge;
}

/** A player-facing line for a refused recruitment or name. */
export function recruitRefusalText(
  reason: RecruitRefusal | string,
  missing?: MissingItem[],
): string {
  switch (reason as RecruitRefusal) {
    case 'MISSING_ITEMS':
      return missing && missing.length
        ? `Needs ${missingText(missing)}`
        : 'You’re missing something';
    case 'PARTY_FULL':
      return 'Your party is full: choose one to send home';
    case 'ALREADY_CLAIMED':
      return 'Someone else got there first';
    case 'NOT_LISTENING':
      return 'It won’t listen now';
    case 'BUSY':
      return 'Finish your trial first';
    case 'WRONG_OFFER':
      return 'It growls: that isn’t what it wants';
    case 'NEEDS_DARK':
      return 'It waits for the dark';
    case 'OUT_OF_RANGE':
      return 'Get closer';
    case 'EMPTY':
      return 'Give it a name';
    case 'TOO_LONG':
      return 'That name is too long';
    case 'CHARACTERS':
      return 'Letters, numbers, spaces and ’ - . only, starting with a letter';
    case 'DUPLICATE':
      return 'Another of yours has that name';
    case 'BLOCKED':
      return 'Choose another name';
    default:
      return 'Can’t do that now';
  }
}

/** Apply the authority's events (exported for tests; installed on the game store below). */
export function receiveChihuahuaEvents(events: readonly SimEvent[]): void {
  const me = gameStore.getState().localEntityId;
  const myId = gameStore.getState().localPlayerId;
  let { party, wild, crew, trial, cue, growl, choosing } = chihuahuaStore.getState();
  let changed = false;
  const learn = (eid: EntityId, chihuahuaId: string) => {
    if (wild.get(eid) === chihuahuaId) return;
    wild = new Map(wild).set(eid, chihuahuaId);
    changed = true;
  };
  for (const e of events) {
    switch (e.type) {
      case 'WILD_CHIHUAHUAS':
        if (e.full) {
          wild = new Map();
          changed = true;
        }
        for (const c of e.chihuahuas) learn(c.entity, c.chihuahuaId);
        break;
      case 'CREW_MEMBERS': {
        // A member's body is nobody's to recruit, even on an id a wild one had (#465).
        const taken = e.members.filter((m) => wild.has(m.entity));
        if (taken.length > 0) {
          wild = new Map(wild);
          for (const m of taken) (wild as Map<EntityId, string>).delete(m.entity);
        }
        const next = new Map(e.full ? [] : crew);
        for (const m of e.members) next.set(m.entity, m.chihuahuaId);
        crew = next;
        changed = true;
        break;
      }
      case 'PARTY_CHANGED':
        party = e.party;
        changed = true;
        break;
      case 'CHIHUAHUA_BARKED':
        learn(e.entityId, e.chihuahuaId);
        cue = { id: ++seq, kind: 'BARK', x: e.x, z: e.z, at: now() };
        changed = true;
        break;
      case 'CREATURE_WARNED': {
        if (e.targetId !== me) break;
        const at = gameStore.getState().entities[e.entityId]?.transform;
        if (at) {
          cue = { id: ++seq, kind: 'GROWL', x: at.x, z: at.z, at: now() };
          changed = true;
        }
        notify(`It growls: back off for ${Math.round(e.seconds * 10) / 10} s`, 'REFUSED');
        break;
      }
      case 'RUSH_STARTED': {
        if (me !== null && e.targetId === me && !e.answer) {
          chihuahuaStore.setState({ rushAt: now() });
        }
        break;
      }
      case 'CREW_GROWLED': {
        // Private to the owner: it is ours.
        const name = party?.members.find((m) => m.instanceId === e.instanceId)?.name ?? 'Your crew';
        growl = {
          id: ++seq,
          member: e.entityId,
          threat: e.threat,
          name,
          dx: e.dx,
          dz: e.dz,
          at: now(),
        };
        changed = true;
        break;
      }
      case 'CHIHUAHUA_RECRUITED': {
        if (wild.has(e.chihuahuaEntity)) {
          wild = new Map(wild);
          (wild as Map<EntityId, string>).delete(e.chihuahuaEntity);
          changed = true;
        }
        const type = typeDef(e.chihuahuaId);
        const what = type ? resolveText(type.name) : 'a chihuahua';
        if (e.playerId === myId) notify(`${what} joins your party`, 'GAIN');
        else {
          const who = gameStore.getState().entities[e.entityId]?.player?.displayName ?? 'Someone';
          notify(`${who} recruited ${what}`, 'GAIN');
        }
        if (choosing?.dog === e.chihuahuaEntity) choosing = null;
        break;
      }
      case 'RECRUIT_REFUSED':
        if (e.entityId !== me) break;
        if (e.reason === 'PARTY_FULL') break; // the chooser says it
        notify(recruitRefusalText(e.reason, e.missing), 'REFUSED');
        break;
      case 'TRIAL_STARTED':
        if (e.entityId !== me) break;
        trial = { dog: e.chihuahuaEntity, challenge: e.challenge, progress: 0 };
        notify(challengeText(e.challenge), 'GAIN');
        changed = true;
        break;
      case 'TRIAL_PROGRESS':
        if (trial && e.chihuahuaEntity === trial.dog) {
          trial = { ...trial, progress: e.progress };
          changed = true;
        }
        break;
      case 'TRIAL_ENDED':
        if (e.entityId !== me) break;
        trial = null;
        changed = true;
        if (e.outcome === 'FAILED') notify('The trial is lost: it leaves for today', 'REFUSED');
        break;
      case 'NAME_REJECTED':
        notify(recruitRefusalText(e.reason), 'REFUSED');
        break;
      default:
        break;
    }
  }
  if (changed) chihuahuaStore.setState({ party, wild, crew, trial, cue, growl, choosing });
}

/** Press a recruitment method on a wild one: send it, or open the chooser if the party is full. */
export function pressMethod(dog: EntityId, method: number, partySize: number, max: number): void {
  if (partySize >= max) {
    chihuahuaStore.setState({ choosing: { dog, method } });
    return;
  }
  dispatchIntent({ type: 'RECRUIT', targetEntity: dog, method });
}

/** The chooser: send `instanceId` home if (only if) this recruitment works; null: leave it. */
export function chooseSendHome(instanceId: string | null): void {
  const { choosing } = chihuahuaStore.getState();
  chihuahuaStore.setState({ choosing: null });
  if (!choosing || instanceId === null) return;
  dispatchIntent({
    type: 'RECRUIT',
    targetEntity: choosing.dog,
    method: choosing.method,
    sendHome: instanceId,
  });
}

export function submitName(instanceId: string, name: string): void {
  dispatchIntent({ type: 'NAME_CHIHUAHUA', instanceId, name });
}

/** Put a naming prompt away for now (naming is never required). */
export function skipNaming(instanceId: string): void {
  const skipped = new Set(chihuahuaStore.getState().skipped);
  skipped.add(instanceId);
  chihuahuaStore.setState({ skipped });
}

/** Bring the naming prompt back for a member (from the party list). */
export function reopenNaming(instanceId: string): void {
  const skipped = new Set(chihuahuaStore.getState().skipped);
  skipped.delete(instanceId);
  chihuahuaStore.setState({ skipped });
}

/** Forget everything (leaving a game). */
export function resetChihuahuaState(): void {
  chihuahuaStore.setState(INITIAL_CHIHUAHUA_STATE, true);
}

onGameEvents(receiveChihuahuaEvents);
