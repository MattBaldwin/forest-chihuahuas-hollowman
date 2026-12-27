import type { GuideDeed, GuideState, GuideStepDef } from '@fch/content';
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
  /** States of the game that hold now (`while` steps): the fire out. */
  readonly states?: Readonly<Partial<Record<GuideState, boolean>>>;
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
export function withPosition(progress: GuideProgress, at: { x: number; z: number }): GuideProgress {
  if (!progress.start) return { ...progress, start: { x: at.x, z: at.z } };
  const d = Math.hypot(at.x - progress.start.x, at.z - progress.start.z);
  return d > progress.walked ? { ...progress, walked: d } : progress;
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

/** Whether `step` is done (a `while` step never is). */
export function isDone(step: GuideStepDef, p: GuideProgress): boolean {
  const done = step.done;
  if (!done) return false;
  switch (done.kind) {
    case 'WALKED':
      return p.walked >= done.meters;
    case 'DEED':
      return (p.deeds[done.deed] ?? 0) >= done.times;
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
  // A state that holds (the fire out) comes first, whatever the sequence says.
  const now = steps.find((s) => s.while !== undefined && p.states?.[s.while] === true);
  if (now) return now;
  const sequence = steps.filter((s) => s.while === undefined);
  let from = 0;
  sequence.forEach((s, i) => {
    if (s.done?.kind !== 'PHASE' && isDone(s, p)) from = i + 1;
  });
  return (
    sequence.slice(from).find((s) => !isDone(s, p) && !isSkipped(s, p) && isInSeason(s, p)) ?? null
  );
}

/** The line a step shows, in English (the game's only language so far). */
export function stepText(step: GuideStepDef): string {
  return typeof step.text === 'string' ? step.text : step.text.en;
}
