import { FIRE_LOW_SECONDS, type GuideDeed, type GuideState, type GuideStepDef } from '@fch/content';
import type { CampfireState } from '@fch/protocol';
import { PHASES, type EntityId, type Phase, type SimEvent } from '@fch/protocol';

/**
 * The first minutes' guide (#296, the owner's playable build): what the local player has done so
 * far, counted from the sim's own events to that player, and which step to show. Presentation
 * only: it reads what the authority already said and decides nothing in the game.
 */
export interface GuideProgress {
  /** Where the player first stood, once known. */
  readonly start: { x: number; z: number } | null;
  /** Farthest the player has been from `start`, metres. */
  readonly walked: number;
  readonly deeds: Readonly<Partial<Record<GuideDeed, number>>>;
  /** The game's phase and day, from the phase clock. */
  readonly phase: Phase | null;
  readonly day: number;
  /** Containers in this game, once a full sync said (`null` until then). */
  readonly containers: number | null;
  /** States of the game that hold now (`while` steps): the fire out, its embers, its healing. */
  readonly states?: Readonly<Partial<Record<GuideState, boolean>>>;
  /** What the pack holds, by item id (`HAS` steps, #397). */
  readonly has?: Readonly<Record<string, number>>;
  /** Something is in the main hand (`HOLDING` steps, #397). */
  readonly holding?: boolean;
  /** The item in the main hand, by id (#397: a stick already in hand is "one more stick"). */
  readonly held?: string | null;
}

/**
 * Progress with the pack's contents and the main hand as the authority last sent them (#397).
 * The same object when nothing the guide reads changed.
 */
export function withPack(
  progress: GuideProgress,
  slots: readonly ({ itemId: string; count: number } | null)[] | null,
  holding: boolean,
  held: string | null = null,
): GuideProgress {
  const has: Record<string, number> = {};
  for (const s of slots ?? []) if (s) has[s.itemId] = (has[s.itemId] ?? 0) + s.count;
  const before = progress.has ?? {};
  const keys = new Set([...Object.keys(before), ...Object.keys(has)]);
  const same = [...keys].every((k) => (before[k] ?? 0) === (has[k] ?? 0));
  if (same && (progress.holding ?? false) === holding && (progress.held ?? null) === held)
    return progress;
  return { ...progress, has: same ? before : has, holding, held };
}

/**
 * Steps with each `HAS` step's count taken from its recipe, where it names one (#397: "the fiber
 * the torch needs"). `need` gives how many of an item a recipe takes (0 if none).
 */
export function withRecipeCounts(
  steps: readonly GuideStepDef[],
  need: (recipe: string, item: string) => number,
): GuideStepDef[] {
  return steps.map((s) => {
    const d = s.done;
    if (d?.kind !== 'HAS' || d.recipe === undefined) return s;
    const count = need(String(d.recipe), String(d.item));
    return count > 0 ? { ...s, done: { ...d, count } } : s;
  });
}

export const NO_PROGRESS: GuideProgress = {
  start: null,
  walked: 0,
  deeds: {},
  phase: null,
  day: 0,
  containers: null,
};

/** The deed an event counts as for player entity `me`, if any. */
export function deedOf(event: SimEvent, me: EntityId): GuideDeed | null {
  switch (event.type) {
    case 'CONTAINER_SEARCHED':
      return event.entityId === me ? 'CONTAINER_SEARCHED' : null;
    case 'RESOURCES_GATHERED':
      return event.entityId === me ? 'RESOURCES_GATHERED' : null;
    case 'CRAFTED':
      return event.entityId === me ? 'CRAFTED' : null;
    case 'EQUIPMENT_CHANGED':
      return event.entityId === me && event.reason === 'EQUIPPED' && event.equipment.MAIN_HAND
        ? 'EQUIPPED'
        : null;
    case 'CAMPFIRE':
      return event.by === me && (event.reason === 'FED' || event.reason === 'RELIT')
        ? 'FIRE_FED'
        : null;
    case 'ENTITY_DEFEATED':
      return event.sourceId === me && event.entityId !== me ? 'FOE_DEFEATED' : null;
    default:
      return null;
  }
}

/** Progress after `events` reached player entity `me`. */
export function withEvents(
  progress: GuideProgress,
  events: readonly SimEvent[],
  me: EntityId | null,
): GuideProgress {
  let next = progress;
  for (const e of events) {
    if (e.type === 'CONTAINERS_CHANGED' && e.full && e.count !== undefined) {
      next = { ...next, containers: e.count };
      continue;
    }
    if (me === null) continue;
    const deed = deedOf(e, me);
    if (deed) next = { ...next, deeds: { ...next.deeds, [deed]: (next.deeds[deed] ?? 0) + 1 } };
  }
  return next;
}

/** Progress with the player now at `at`. */
export function withPosition(
  progress: GuideProgress,
  at: { x: number; z: number },
  upTo = Number.POSITIVE_INFINITY,
): GuideProgress {
  if (!progress.start) return { ...progress, start: { x: at.x, z: at.z } };
  const d = Math.hypot(at.x - progress.start.x, at.z - progress.start.z);
  // In whole steps, and no further than any step asks: running on changes nothing the guide shows,
  // so it must not change the progress either (#393: see `trackWalk`).
  const walked = Math.min(upTo, Math.floor(d / WALK_STEP) * WALK_STEP);
  return walked > progress.walked ? { ...progress, walked } : progress;
}

/** How finely the distance walked is kept, metres. */
export const WALK_STEP = 0.5;

/** The farthest any step asks the player to walk, metres (0: none asks). */
export function walkTarget(steps: readonly GuideStepDef[]): number {
  let most = 0;
  for (const s of steps) if (s.done?.kind === 'WALKED') most = Math.max(most, s.done.meters);
  return most;
}

/**
 * Follows the player's position, snapshot by snapshot, and calls `changed` only when the walk the
 * guide counts changes: a few times in a game, not 20 times a second while they run (#393: a
 * React state set on every snapshot, on a slow or stalled main thread, reached React's limit of
 * 50 nested updates and the whole HUD went, error #185).
 */
export function trackWalk(
  upTo: number,
  changed: (walk: Pick<GuideProgress, 'start' | 'walked'>) => void,
): (at: { x: number; z: number }) => void {
  let mine: GuideProgress = NO_PROGRESS;
  return (at) => {
    const next = withPosition(mine, at, upTo);
    if (next === mine) return;
    mine = next;
    changed({ start: next.start, walked: next.walked });
  };
}

/** `progress` with the walk from `trackWalk`. */
export function withWalk(
  progress: GuideProgress,
  walk: Pick<GuideProgress, 'start' | 'walked'>,
): GuideProgress {
  if (progress.start === walk.start && progress.walked >= walk.walked) return progress;
  return { ...progress, start: walk.start, walked: Math.max(progress.walked, walk.walked) };
}

/** Progress with the phase clock at `phase` on `day`. */
export function withPhase(progress: GuideProgress, phase: Phase, day: number): GuideProgress {
  return progress.phase === phase && progress.day === day ? progress : { ...progress, phase, day };
}

/** Progress with `state` now holding or not. */
export function withState(progress: GuideProgress, state: GuideState, on: boolean): GuideProgress {
  if ((progress.states?.[state] ?? false) === on) return progress;
  return { ...progress, states: { ...progress.states, [state]: on } };
}

/** Whether `step` is a `while` step whose every state holds now. */
export function holds(step: GuideStepDef, p: GuideProgress): boolean {
  if (step.while === undefined) return false;
  const all: readonly GuideState[] = typeof step.while === 'string' ? [step.while] : step.while;
  return all.every((s) => p.states?.[s] === true);
}

/** Whether `step` is done (a `while` step never is). */
export function isDone(step: GuideStepDef, p: GuideProgress): boolean {
  const done = step.done;
  if (!done) return false;
  switch (done.kind) {
    case 'WALKED':
      return p.walked >= done.meters;
    case 'DEED':
      return (p.deeds[done.deed] ?? 0) >= done.times;
    case 'HAS':
      return (p.has?.[String(done.item)] ?? 0) >= done.count;
    case 'HOLDING':
      return p.holding === true;
    case 'PHASE':
      if (p.phase === null) return false;
      return (
        p.day > done.day ||
        (p.day === done.day && PHASES.indexOf(p.phase) >= PHASES.indexOf(done.phase))
      );
  }
}

/** Whether `step` does not apply to this game. */
export function isSkipped(step: GuideStepDef, p: GuideProgress): boolean {
  return step.skip === 'NO_CONTAINERS' && p.containers === 0;
}

/** Whether `step` shows at this time of day (its `during`; every part before the clock is known). */
export function isInSeason(step: GuideStepDef, p: GuideProgress): boolean {
  return !step.during || p.phase === null || step.during.includes(p.phase);
}

/**
 * The step to show: the first, in order, after the last step done, that is not done or skipped
 * and shows at this time of day.
 * `null` once all are.
 */
export function currentStep(steps: readonly GuideStepDef[], p: GuideProgress): GuideStepDef | null {
  // A step the player went past (never searched the crate, but has made a torch) no longer holds
  // the line: only steps after the last one done are shown (the playable build's walk, #393).
  // A step done by the clock (the first night) passes nothing over: the day's steps come back.
  // Nor does one done by what the pack or the hand holds (#397): a material used up or put in
  // the hand before its recipe is made brings its step back; only a deed or a walk passes over.
  // A state that holds (the fire out) comes first, whatever the sequence says.
  const now = steps.find((s) => holds(s, p));
  if (now) return now;
  const sequence = steps.filter((s) => s.while === undefined);
  let from = 0;
  sequence.forEach((s, i) => {
    const kind = s.done?.kind;
    if ((kind === 'DEED' || kind === 'WALKED') && isDone(s, p)) from = i + 1;
  });
  return (
    sequence.slice(from).find((s) => !isDone(s, p) && !isSkipped(s, p) && isInSeason(s, p)) ?? null
  );
}

/** What Use acts on, by the kind a step's `point` names (the interaction target's kind). */
const POINT_TARGET = {
  NODE: 'RESOURCE_NODE',
  CONTAINER: 'CONTAINER',
  CAMPFIRE: 'CAMPFIRE',
} as const;

/** Walked this far, a step that points at nothing gives way to the lit thing's (#397), metres. */
export const LIT_AFTER_WALK_M = 2;
/** Standing still this long with the walk line up, Search or Gather lit takes over (#397), s. */
export const LIT_AFTER_IDLE_S = 8;
/** The kinds whose hint may take over from a player who has not moved at all (#397). */
const IDLE_LIT_KINDS: readonly string[] = ['CONTAINER', 'RESOURCE_NODE'];

/**
 * The step to show while Use names something (`litKind`, its target's kind; null: nothing lit).
 * Only the walking step (done by `WALKED`) gives way; any other step that points at nothing
 * (equip, craft) holds. The walking step stays the first line at spawn: a new player learns
 * to walk first (#397, the supervisor). It gives way to a later step that points at the lit
 * thing's kind, not yet done, once they have walked `LIT_AFTER_WALK_M` or done something with Use;
 * or, while they have stood still (`idle`), when what is lit is something to search or gather.
 * Any other step stays.
 */
export function litStep(
  steps: readonly GuideStepDef[],
  p: GuideProgress,
  step: GuideStepDef | null,
  litKind: string | null,
  idle = false,
): GuideStepDef | null {
  if (!step || !litKind || step.point !== undefined || step.urgent === true) return step;
  if (step.while !== undefined) return step;
  // Only the walking step gives way (the supervisor's play of 7: after the stick, "Put the stick
  // in your main hand" gave way to "Strip the reeds" while the deadfall stayed lit). A step done
  // by something else (holding, crafting) is the thing to do now, whatever is lit.
  if (step.done?.kind !== 'WALKED') return step;
  const moved = p.walked >= LIT_AFTER_WALK_M || Object.keys(p.deeds).length > 0;
  if (!moved && !(idle && IDLE_LIT_KINDS.includes(litKind))) return step;
  const sequence = steps.filter((s) => s.while === undefined);
  const after = sequence.slice(sequence.indexOf(step) + 1);
  const lit = after.find(
    (s) =>
      s.point !== undefined &&
      POINT_TARGET[s.point.kind] === litKind &&
      !isDone(s, p) &&
      !isSkipped(s, p) &&
      isInSeason(s, p),
  );
  return lit ?? step;
}

/**
 * The kind Use is lit on, for the guide: none while it names a thing that needs a tool the player
 * lacks (#397, playing 13): Use cannot do it, so the guide never asks for it, nor names it.
 */
export function litPromptKind(
  prompt: { readonly target?: { readonly kind: string }; readonly missingTool?: string } | null,
): string | null {
  if (!prompt || prompt.missingTool) return null;
  return prompt.target?.kind ?? null;
}

/**
 * The line while Use is lit on something of another kind than the step points at (#397 blind
 * review of 2ec8df25, must 5: the line said "strip the reeds" while the ring and the button were
 * about a bone at the player's feet). The line names the button shown: "Pick up the bone ×5
 * first: press Pick up". Null when Use is lit on the step's own kind, on nothing, or the step
 * points at nothing, is a warning, or is done.
 */
export function offStepUse(
  step: GuideStepDef,
  done: boolean,
  lit: { readonly kind: string; readonly verb: string; readonly name: string } | null,
): string | null {
  if (!lit || done || step.point === undefined || step.urgent === true) return null;
  if (POINT_TARGET[step.point.kind] === lit.kind) return null;
  return `${lit.verb} ${litNoun(lit)} first: press ${lit.verb}`;
}

/** Kinds whose name is a person's: said as it is, with no article ("Revive Ana"). */
const PERSON_KINDS: ReadonlySet<string> = new Set(['DOWNED_PLAYER']);

/**
 * The lit thing's name inside a sentence: "the cooler", but "your pack" (the interim shots read
 * "Take the your pack first") and a person's name as it is.
 */
export function litNoun(lit: { readonly kind: string; readonly name: string }): string {
  if (PERSON_KINDS.has(lit.kind)) return lit.name;
  const name = lit.name.toLowerCase();
  return /^(your|my|our|their|the|a|an)\s/.test(name) ? name : `the ${name}`;
}

/** Whether the line about the player's light holds (`LIGHT_OFF_IN_DARK`), and whether it is dark. */
export interface LightHint {
  readonly dark: boolean;
  readonly holds: boolean;
}

export const NO_LIGHT_HINT: LightHint = { dark: false, holds: false };

/** How long the light's line holds at most, once said (s): then it lets the line go (#397). */
export const LIGHT_HINT_S = 15;

/**
 * The light's line after the phase or the light changed (#397: the flashlight starts off by day).
 * Said once each time it gets dark (dusk or night) with the light off: from that moment until the
 * light goes on or `LIGHT_HINT_S` pass (`expired`), never again before the next dark. Light on
 * when it gets dark: nothing to say.
 */
export function nextLightHint(
  h: LightHint,
  phase: Phase | null,
  on: boolean,
  expired = false,
): LightHint {
  const dark = phase === 'DUSK' || phase === 'NIGHT';
  if (!dark) return h.dark || h.holds ? NO_LIGHT_HINT : h;
  const holds = h.dark ? h.holds && !on && !expired : !on;
  return h.dark && h.holds === holds ? h : { dark: true, holds };
}

/** The line a step shows, in English (the game's only language so far); `again`: its `again`. */
export function stepText(
  step: GuideStepDef,
  again = false,
  litKind: string | null | undefined = undefined,
): string {
  const line =
    again && step.again !== undefined
      ? step.again
      : litKind !== undefined && farFrom(step, litKind) && step.far !== undefined
        ? step.far
        : step.text;
  return typeof line === 'string' ? line : line.en;
}

/**
 * Whether Use does not yet name what `step` points at (#397 rule 6: "press Search" beside a grey
 * Use): its words then say what to do from there (`far`), and name the button once it says it.
 * By the kind of thing, never by which thing.
 */
export function farFrom(step: GuideStepDef, litKind: string | null): boolean {
  if (step.point === undefined) return false;
  return POINT_TARGET[step.point.kind] !== litKind;
}

/**
 * Where the step's thing lies, as its words say it (#397 follow-up 1), or null once it is at
 * hand: Use names the step's kind of thing. At hand, "Search the supply crate behind you: press
 * Search" read wrong (the supervisor's gate run, upright); the words then name it alone.
 */
export function whereWords<W>(
  step: GuideStepDef,
  done: boolean,
  lit: { readonly kind: string } | null | undefined,
  where: W | null,
): W | null {
  if (!done && lit && !farFrom(step, lit.kind)) return null;
  return where;
}

/**
 * Whether `step` is back after a later step of the sequence was done (#397: the stick asked for
 * again once the first is in the hand, for the torch).
 */
export function isAgain(
  steps: readonly GuideStepDef[],
  step: GuideStepDef,
  p: GuideProgress,
): boolean {
  if (step.again === undefined || step.while !== undefined) return false;
  // The item a `HAS` step asks for is already in the hand (#397, playable 10, a midway start
  // with a stick equipped read "Gather a stick"): this one is "one more".
  if (step.done?.kind === 'HAS' && p.held != null && p.held === String(step.done.item)) return true;
  const sequence = steps.filter((s) => s.while === undefined);
  const at = sequence.indexOf(step);
  return at >= 0 && sequence.slice(at + 1).some((s) => isDone(s, p));
}

/**
 * A step's words with what it points at (#393: the line said cooler while the marker named a
 * supply crate): `{target|word}` becomes the target's name, in lower case mid-sentence ("the
 * supply crate"), or `word` until one is chosen.
 */
export function withTarget(text: string, name: string | null, where: string | null = null): string {
  // Where it lies follows its name when it is out of the picture (#397 follow-up 1: "Go to the
  // supply crate behind you to search it").
  return text.replace(/\{target(?:\|([^}]*))?\}/g, (_, fallback: string | undefined) =>
    name ? (where ? `${name.toLowerCase()} ${where}` : name.toLowerCase()) : (fallback ?? ''),
  );
}

/** The fire's `while` states as the authority last sent them (#393, #394). */
export interface FireStates {
  /** It is out. */
  readonly out: boolean;
  /** Its light heals in this game. */
  readonly heals: boolean;
  /** How long its embers still glow from when this was sent, ms (0: cold, or lit). */
  readonly embersMs: number;
  /** It is lit with `FIRE_LOW_SECONDS` of fuel or less left. */
  readonly low: boolean;
  /** While lit and not yet low: how long until it is, from when this was sent, ms (else 0). */
  readonly lowInMs: number;
}

/** The fire's states from its last sent state (none: no fire, nothing holds). */
export function fireStates(
  fire:
    | (Pick<CampfireState, 'lit' | 'embersLeft' | 'healPerSecond'> &
        Partial<Pick<CampfireState, 'fuel' | 'burnPerSecond'>>)
    | null,
): FireStates {
  if (!fire) return { out: false, heals: false, embersMs: 0, low: false, lowInMs: 0 };
  // Seconds of fuel left at the rate it burns (none while out, or a fire that does not burn).
  const burn = fire.burnPerSecond ?? 0;
  const left = fire.lit && burn > 0 ? (fire.fuel ?? 0) / burn : Infinity;
  const low = fire.lit && left <= FIRE_LOW_SECONDS;
  return {
    out: !fire.lit,
    heals: (fire.healPerSecond ?? 0) > 0,
    // Optional (#396 sends it; without it the plain "fire out" line shows).
    embersMs: fire.lit ? 0 : Math.max(0, (fire.embersLeft ?? 0) * 1000),
    low,
    lowInMs: fire.lit && !low && Number.isFinite(left) ? (left - FIRE_LOW_SECONDS) * 1000 : 0,
  };
}

/** `progress` with the fire's states set from `f` (embers as glowing now). */
export function withFire(progress: GuideProgress, f: FireStates): GuideProgress {
  const p = withState(withState(progress, 'FIRE_OUT', f.out), 'FIRE_HEALS', f.heals);
  return withState(withState(p, 'FIRE_EMBERS', f.embersMs > 0), 'FIRE_LOW', f.low);
}

/** Why the line may step aside now. */
export interface LineAside {
  /** Someone is down. */
  readonly down: boolean;
  /** The waking card shows (one card in that place). */
  readonly woke: boolean;
  /** The HUD hides it (a screen over the game). */
  readonly hidden: boolean;
  /** A fight is on. */
  readonly fight: boolean;
  /** The prompt to name a recruit is up, at the top (#397 follow-up, item 9). */
  readonly naming?: boolean;
}

/**
 * Whether `step` shows now (#393): never while someone is down, the waking card shows or the HUD
 * hides it; in a fight only an `urgent` step or an `inFight` one (#397: how to take up the stick)
 * (the fire low or out: the fire is what ends the
 * siege), every other hint comes back when the fight is over.
 */
export function lineShows(step: GuideStepDef, aside: LineAside): boolean {
  if (aside.down || aside.woke || aside.hidden || aside.naming) return false;
  return !aside.fight || step.urgent === true || step.inFight === true;
}

/** How long a finished step stays on screen, ticked, before the next (ms). */
export const GUIDE_DONE_MS = 1200;

/** The step on screen, and whether it is shown as done (ticked). */
export type Shown = { step: GuideStepDef; done: boolean } | null;

/**
 * What the line shows next, given what it shows and the current step: a finished step stays,
 * ticked, for `GUIDE_DONE_MS` (or its `linger`) before the next (`then`). An urgent step (the
 * fire's warnings, #393) takes the line at once, with no tick before it: otherwise a warning that
 * came while the pack or the card after waking was open, or in a fight (where the ticked step is
 * not shown at all), waited behind a step nobody saw finish.
 */
export function shownAfter(
  shown: Shown,
  step: GuideStepDef | null,
): { now: Shown; then?: { ms: number; shown: Shown } } {
  const fresh: Shown = step ? { step, done: false } : null;
  if (step?.urgent === true && shown?.step.id !== step.id) return { now: fresh };
  if (shown && !shown.done && shown.step.id !== step?.id) {
    return { now: { step: shown.step, done: true } };
  }
  if (shown?.done) {
    const ms = shown.step.linger === undefined ? GUIDE_DONE_MS : shown.step.linger * 1000;
    return { now: shown, then: { ms, shown: fresh } };
  }
  if (!shown && step) return { now: fresh };
  return { now: shown };
}

/**
 * Whether the player's own pack lies out in the world, not yet taken back (`OWN_PACK_OUT`, #397:
 * the line spoke of the supply crate while YOUR PACK was the marker in view). A teammate's
 * pack, shared or not, does not count.
 */
export function ownPackOut(
  packs: Readonly<Record<string, { readonly ownerId: string }>>,
  localPlayerId: string | null,
): boolean {
  if (localPlayerId === null) return false;
  return Object.values(packs).some((p) => p.ownerId === localPlayerId);
}
