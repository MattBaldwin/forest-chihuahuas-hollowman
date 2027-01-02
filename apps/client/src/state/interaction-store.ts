/**
 * What the interaction prompt shows (#34): the target the local player is looking at, the
 * channel in progress, which resource nodes are spent, and a short notice ("+2 Wood", "Needs a
 * chopping tool"). The scene decides the target from what the player looks at; everything else
 * arrives from the authority as events. Pressing the prompt only sends an intent: nothing here
 * decides an outcome (bible Non-Negotiable #3).
 */
import { ItemType, resolveText } from '@fch/content';
import {
  sameTarget,
  type CampfireRefusal,
  type CampfireState,
  type Intent,
  type InteractionRefusal,
  type InteractionTarget,
  type ItemCount,
  type SimEvent,
} from '@fch/protocol';
import { useStore } from 'zustand';
import { createStore } from 'zustand/vanilla';
import { gameContent } from '../content';
import { dispatchIntent, gameStore, onGameEvents } from './game-store';

/** Something the local player can interact with right now. */
/**
 * What a prompt names: an interaction target the authority knows, or the camp fire (fed and lit
 * by intents of their own, not a channel: #52, the playable build).
 */
export type PromptRef = InteractionTarget | { kind: 'CAMPFIRE'; id: number };

/** Whether two prompt targets are the same one. */
export function sameRef(a: PromptRef, b: PromptRef): boolean {
  return a.kind === b.kind && a.id === b.id;
}

export interface PromptTarget {
  target: PromptRef;
  /**
   * Pressing Use sends this intent rather than starting a channel (the camp fire's `ADD_FUEL`
   * and `RELIGHT_FIRE`); or, with `refuse`, says why it can't (no fuel carried) and sends nothing.
   */
  act?: { intent: Intent } | { refuse: string };
  /**
   * A resource node's form (`RESOURCE_NODE_FORMS`), for Use's glyph (#397 blind review of
   * 2ec8df25: STRIP and GATHER shared the twig). Unset for anything else.
   */
  nodeForm?: string;
  /**
   * The tool kind a resource node cannot be worked without (CHOPPING), for Use's glyph: it draws
   * that tool. Unset when the node is worked by hand (a tool that only speeds it up included).
   */
  nodeTool?: string;
  /** "Gather", "Chop", "Pick up". */
  verb: string;
  /** A pack that is the local player's own (#397 rule 3: the one thing besides a revive Use offers in a fight). */
  own?: boolean;
  /** "Deadfall Pile". */
  name: string;
  /**
   * A short state after the name ("13 min left" at the camp fire, #393). Kept whole: on a phone
   * the tag gives it a line of its own rather than breaking it mid-phrase.
   */
  detail?: string;
  /** A tool kind the target needs in the main hand that the player is not holding. */
  missingTool?: string;
}

export interface ActiveChannel {
  target: InteractionTarget;
  /** What the prompt says while it runs ("Gathering Deadfall Pile"). */
  label: string;
  /** `performance.now()` when the authority's start arrived. */
  startedAt: number;
  durationMs: number;
  /** The item it makes, drawn inside the ring (a craft, #362). */
  itemId?: string;
}

export interface Notice {
  /** Changes with every notice, so the same text shown twice still restarts its fade. */
  id: number;
  text: string;
  /** `MADE`: a craft finished; shown with the item's picture on a dark backing (#362). */
  tone: 'GAIN' | 'REFUSED' | 'MADE';
  /** The item to picture beside the text. */
  itemId?: string;
}

/** Recipes just learnt (#362): said on their own, away from the prompt and its progress. */
export interface Learnt {
  id: number;
  count: number;
}

export interface InteractionState {
  /** The camp fire as the authority last sent it (#52; null: this game has none). */
  campfire: CampfireState | null;
  prompt: PromptTarget | null;
  /** What lies ahead to be searched, still out of reach: its name (#315). */
  ahead: string | null;
  channel: ActiveChannel | null;
  /** Ids of resource nodes that are spent (drawn as gone; never prompted). */
  depleted: ReadonlySet<number>;
  /** Ids of containers that have been searched (drawn open; never prompted, #37). */
  searched: ReadonlySet<number>;
  /**
   * How many containers this game has (ids 0 to n − 1), as the authority's full sync says: 0 when
   * they are off (#37), and until the sync arrives. Only those are drawn and offered.
   */
  containerCount: number;
  notice: Notice | null;
  learnt: Learnt | null;
  /** Bumped when a craft puts something in the pack: the backpack button pulses (#362). */
  madeCount: number;
}

export const INITIAL_INTERACTION_STATE: InteractionState = {
  prompt: null,
  ahead: null,
  channel: null,
  depleted: new Set(),
  searched: new Set(),
  containerCount: 0,
  notice: null,
  learnt: null,
  madeCount: 0,
  campfire: null,
};

export const interactionStore = createStore<InteractionState>()(() => INITIAL_INTERACTION_STATE);

export function useInteractionState<T>(selector: (s: InteractionState) => T): T {
  return useStore(interactionStore, selector);
}

/** The request id of the newest `BEGIN_INTERACTION`, to explain its refusal. */
let pending: number | null = null;
/** The camp fire intent last sent from Use, to say why if it is refused. */
let fireRequest: number | null = null;
let noticeId = 0;
const now = () => (typeof performance === 'undefined' ? Date.now() : performance.now());

function notify(text: string, tone: Notice['tone'], itemId?: string): void {
  interactionStore.setState({
    notice: { id: ++noticeId, text, tone, ...(itemId ? { itemId } : {}) },
  });
}

/** Scene: the target under the player's look changed (null: nothing in reach). */
export function setPromptTarget(prompt: PromptTarget | null): void {
  const current = interactionStore.getState().prompt;
  if (
    current === prompt ||
    (current &&
      prompt &&
      sameRef(current.target, prompt.target) &&
      current.missingTool === prompt.missingTool &&
      current.act === prompt.act &&
      current.verb === prompt.verb &&
      current.name === prompt.name)
  ) {
    return;
  }
  interactionStore.setState({ prompt });
}

/** Scene: the name of what lies ahead to be searched, out of reach, or null. */
export function setAhead(ahead: string | null): void {
  if (interactionStore.getState().ahead !== ahead) interactionStore.setState({ ahead });
}

/**
 * The interact key or a tap on the prompt: stop the channel in progress, or ask to start one on
 * the target in view. Returns whether an intent was sent.
 */
export function pressInteract(): boolean {
  const { channel, prompt } = interactionStore.getState();
  if (channel) return dispatchIntent({ type: 'CANCEL_INTERACTION' }) !== null;
  if (!prompt) {
    // Something to search is named ahead, still out of reach (#315's `ahead`): say so, rather
    // than nothing (#393, the supervisor: at 2 to 3 m from the cooler Use did nothing).
    const { ahead } = interactionStore.getState() as { ahead?: string | null };
    if (ahead) notify(closerText(ahead), 'REFUSED');
    return false;
  }
  if (prompt.missingTool) {
    notify(refusalText('TOOL_REQUIRED', prompt), 'REFUSED');
    return false;
  }
  if (prompt.act) {
    if ('refuse' in prompt.act) {
      notify(prompt.act.refuse, 'REFUSED');
      return false;
    }
    fireRequest = dispatchIntent(prompt.act.intent);
    return fireRequest !== null;
  }
  if (prompt.target.kind === 'CAMPFIRE') return false;
  pending = dispatchIntent({ type: 'BEGIN_INTERACTION', target: { ...prompt.target } });
  return pending !== null;
}

/** Use pressed with something named ahead but out of reach. */
export function closerText(name: string): string {
  return `Walk closer to the ${name}`;
}

/** What the next channel of a kind is called, when it has no prompt (a craft, #307). */
let expected: { kind: InteractionTarget['kind']; label: string; itemId?: string } | null = null;

/**
 * A screen asked for a channel that has no prompt in the world (the crafting screen's Make, #307):
 * when the authority starts the next channel of this kind, the prompt calls it `label`.
 */
export function expectChannel(
  kind: InteractionTarget['kind'],
  label: string,
  itemId?: string,
): void {
  expected = { kind, label, ...(itemId ? { itemId } : {}) };
}

const TOOL_NAMES: Readonly<Record<string, string>> = {
  CHOPPING: 'an axe or maul',
  PRYING: 'a prying tool',
  DIGGING: 'a digging tool',
};

/** A player-facing line for a refusal or interruption. */
export function refusalText(reason: string, prompt?: PromptTarget | null): string {
  switch (reason as InteractionRefusal) {
    case 'TOOL_REQUIRED': {
      const tool = prompt?.missingTool;
      return `You need ${(tool && TOOL_NAMES[tool]) ?? 'a tool'} in hand`;
    }
    case 'DEPLETED':
      return 'Nothing left here';
    case 'OUT_OF_RANGE':
      return 'Too far away';
    case 'NOT_FACING':
      return 'Face it first';
    case 'OCCUPIED':
      return 'Not while fighting';
    case 'INVENTORY_FULL':
      return 'Your pack is full';
    case 'IN_USE':
      return 'Someone is already searching it';
    case 'MOVED':
      return 'Stopped: you moved';
    case 'DAMAGED':
      return 'Stopped: you were hurt';
    case 'NOT_YOURS':
      return 'Theirs until dawn';
    default:
      return 'Can’t do that now';
  }
}

function itemName(itemId: string): string {
  const def = gameContent().get(ItemType, itemId);
  return def ? resolveText(def.name) : itemId;
}

/** "+2 Wood · +1 Stick", and what fell on the ground. */
export function gainText(items: readonly ItemCount[], dropped: readonly ItemCount[]): string {
  const got = items.map((i) => `+${i.count} ${itemName(i.itemId)}`);
  const lost = dropped.map((i) => `${i.count} ${itemName(i.itemId)}`);
  if (lost.length) got.push(`Pack full: ${lost.join(', ')} dropped`);
  return got.length ? got.join(' · ') : 'Found nothing';
}

/** "2 Marshmallow, Hiking Boots". */
export function foundText(items: readonly ItemCount[]): string {
  return items
    .map((i) => (i.count > 1 ? `${i.count} ${itemName(i.itemId)}` : itemName(i.itemId)))
    .join(', ');
}

/** Apply the authority's events (exported for tests; installed on the game store below). */
export function receiveInteractionEvents(events: readonly SimEvent[]): void {
  const me = gameStore.getState().localEntityId;
  let { depleted, searched, channel, containerCount, learnt, madeCount } =
    interactionStore.getState();
  let changed = false;
  let campfire = interactionStore.getState().campfire;
  for (const e of events) {
    if (e.type === 'CAMPFIRE') {
      campfire = e;
      if (e.by === me && e.reason === 'FED' && e.itemId) {
        notify(`Fed the fire: ${itemName(e.itemId)}`, 'GAIN');
      }
      if (e.by === me && e.reason === 'RELIT') notify('The fire catches', 'GAIN');
      continue;
    }
    if (e.type === 'RESOURCE_NODES_CHANGED') {
      const next = new Set(e.full ? [] : depleted);
      for (const id of e.depleted) next.add(id);
      for (const id of e.respawned) next.delete(id);
      depleted = next;
      changed = true;
      continue;
    }
    if (e.type === 'CONTAINERS_CHANGED') {
      const next = new Set(e.full ? [] : searched);
      for (const id of e.searched) next.add(id);
      searched = next;
      if (e.full) containerCount = e.count ?? 0;
      changed = true;
      continue;
    }
    if (!('entityId' in e) || e.entityId !== me) continue;
    if (e.type === 'INTERACTION_STARTED') {
      const prompt = interactionStore.getState().prompt;
      const label =
        prompt && sameRef(prompt.target, e.target)
          ? `${progressive(prompt.verb)} ${prompt.name}`
          : expected?.kind === e.target.kind
            ? expected.label
            : e.target.kind === 'CHIHUAHUA'
              ? 'Offering…'
              : 'Working…';
      const itemId = expected?.kind === e.target.kind ? expected.itemId : undefined;
      expected = null;
      channel = {
        target: e.target,
        label,
        startedAt: now(),
        durationMs: e.durationMs,
        ...(itemId ? { itemId } : {}),
      };
      changed = true;
    } else if (e.type === 'INTERACTION_ENDED') {
      if (channel && sameTarget(channel.target, e.target)) channel = null;
      changed = true;
      if (e.outcome === 'INTERRUPTED' && e.reason) notify(refusalText(e.reason), 'REFUSED');
    } else if (e.type === 'RESOURCES_GATHERED') {
      notify(gainText(e.items, e.dropped), 'GAIN');
    } else if (e.type === 'CONTAINER_SEARCHED') {
      // The finds lie beside the container; say what is there to pick up.
      notify(e.items.length ? `Found ${foundText(e.items)}` : 'Empty', 'GAIN');
    } else if (e.type === 'ITEM_PICKED_UP') {
      notify(gainText([{ itemId: e.itemId, count: e.count }], []), 'GAIN');
    } else if (e.type === 'CRAFTED') {
      const dropped = e.dropped.length ? ` · pack full, ${foundText(e.dropped)} on the ground` : '';
      notify(
        `${foundText(e.made) || 'Nothing'}${dropped}`,
        'MADE',
        (e.made[0] ?? e.dropped[0])?.itemId,
      );
      if (e.made.length) madeCount += 1;
    } else if (e.type === 'RECIPES_KNOWN' && !e.full && e.learned.length) {
      learnt = { id: ++noticeId, count: e.learned.length };
    }
  }
  const state = interactionStore.getState();
  if (
    changed ||
    learnt !== state.learnt ||
    madeCount !== state.madeCount ||
    campfire !== state.campfire
  ) {
    interactionStore.setState({
      depleted,
      searched,
      channel,
      containerCount,
      learnt,
      madeCount,
      campfire,
    });
  }
}

/** "Gather" → "Gathering", "Strip" → "Stripping", "Pick up" → "Picking up". */
export function progressive(verb: string): string {
  const [head = verb, ...rest] = verb.split(' ');
  const lower = head.toLowerCase();
  let ing: string;
  if (lower.endsWith('e') && !lower.endsWith('ee')) ing = `${head.slice(0, -1)}ing`;
  else if (/[^aeiou][aeiou][bdgmnpt]$/i.test(lower)) ing = `${head}${head.slice(-1)}ing`;
  else ing = `${head}ing`;
  return [ing, ...rest].join(' ');
}

/** Forget everything (leaving a game). */
export function resetInteractionState(): void {
  pending = null;
  fireRequest = null;
  expected = null;
  interactionStore.setState(INITIAL_INTERACTION_STATE, true);
}

onGameEvents(receiveInteractionEvents);
gameStore.subscribe((s, prev) => {
  const refusal = s.lastRefusal;
  if (!refusal || refusal === prev.lastRefusal) return;
  if (refusal.requestId === fireRequest) {
    fireRequest = null;
    notify(fireRefusalText(refusal.reason ?? ''), 'REFUSED');
    return;
  }
  if (refusal.requestId !== pending) return;
  pending = null;
  notify(refusalText(refusal.reason ?? '', interactionStore.getState().prompt), 'REFUSED');
});

/** A player-facing line for a refused `ADD_FUEL` or `RELIGHT_FIRE` (#52). */
export function fireRefusalText(reason: string): string {
  switch (reason as CampfireRefusal) {
    case 'OUT_OF_REACH':
      return 'Get closer to the fire';
    case 'FULL':
      return 'The fire can take no more';
    case 'NO_ITEM':
      return 'You don’t have that any more';
    case 'NO_FUEL':
      return 'Feed it first: it has nothing to burn';
    case 'ALREADY_LIT':
      return 'It’s already burning';
    case 'NO_FIRE':
      return 'There is no fire to tend';
    default:
      return 'Can’t do that now';
  }
}
