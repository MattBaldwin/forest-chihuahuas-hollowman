import { ContainerType, resolveText, ResourceNodeType, type GuidePoint } from '@fch/content';
import type { ResourceNodeSite } from '@fch/worldgen';
import type { MarkerEntry } from '../../comms/ping-markers';
import { gameContent } from '../../content';
import {
  CONTAINER_GROUND_RADIUS,
  CONTAINER_HEIGHT,
  FIRE_FLAME_TOP,
  nodeHeight,
} from '../../scenes/gathering/target-heights';
import { gameStore } from '../../state/game-store';
import { interactionStore } from '../../state/interaction-store';
import { markerShown } from '../../comms/named-hold';

/**
 * Where the guide points while its step shows (#393, the supervisor: "point the way", a small
 * marker with the distance, like the pack's): the nearest resource node that yields the step's
 * item and is not emptied, or the camp fire. Presentation only: it reads the world's sites, the
 * authority's emptied nodes and fire, and the local player's place.
 */

/** Its marker's id, clear of pings and of the status markers' ids. */
export const GUIDE_MARKER_ID = 2_000_000;
/** The guide's colour: the flame, as the guide line's mark. */
const GUIDE_COLOR = '#ffc45c';
/** How high the marker floats, metres: over a deadfall's top. */
const GUIDE_RISE = 1.6;
const FIRE_NAME = 'Camp fire';
/** The fire's ring on the ground, metres: the camp fire's own ring radius (its content). */
let fireGround = 0.9;
/** The camp fire's ring radius, from its content (the gathering layer hands it in). */
export function setGuideFireGround(radius: number): void {
  fireGround = radius;
}

/**
 * A chosen target stays until it is used up (searched, emptied) or another of its kind is much
 * nearer (#393, the supervisor: the marker said "Supply crate 9 m" while the line said cooler, and
 * it switched every few steps): nearer than this share of its distance...
 */
export const SWITCH_RATIO = 0.5;
/** ...and by at least this much, metres. */
export const SWITCH_MIN_M = 8;

let point: GuidePoint | null = null;
/** What the guide points at now, and its name, kept from frame to frame. */
interface Target {
  readonly key: string;
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly name: string;
  /** How tall it is drawn, metres: its marker's stem ends at its top (#397 rule 4). */
  readonly top: number;
  /** How wide it is on the ground, metres: ringed there while in view (#397 rule 7). */
  readonly ground: number;
}
let chosen: Target | null = null;
const listeners = new Set<() => void>();
let sites: readonly ResourceNodeSite[] = [];
/** What the guide reads of a container's site (the world's, handed in by the gathering layer). */
export interface GuideContainerSite {
  readonly id: number;
  readonly container: string;
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

let containers: readonly GuideContainerSite[] = [];

/**
 * The guide line: what the step on screen points at (null: none, or no step shows). Its target is
 * chosen at once, not at the next drawn frame, so a new step's words name it from the first
 * paint (the 16 states: at dawn the search step showed "the container" for a frame).
 */
export function setGuidePoint(next: GuidePoint | null): void {
  point = next;
  if (next) guideMarker();
}

/** The gathering layer: the world's resource nodes and containers. */
export function setGuideSites(
  next: readonly ResourceNodeSite[],
  nextContainers: readonly GuideContainerSite[] = [],
): void {
  sites = next;
  containers = nextContainers;
}

/** The nearest container not yet searched, from (x, z); null if none. */
export function nearestUnsearched(
  all: readonly GuideContainerSite[],
  searched: ReadonlySet<number>,
  x: number,
  z: number,
): GuideContainerSite | null {
  let best: GuideContainerSite | null = null;
  let bestD = Infinity;
  for (const c of all) {
    if (searched.has(c.id)) continue;
    const d = (c.x - x) ** 2 + (c.z - z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

/**
 * The target to keep: `current` (still valid, or null) unless `nearest` is much nearer from
 * (x, z) (see `SWITCH_RATIO`, `SWITCH_MIN_M`).
 */
export function stickyPick<T extends { readonly x: number; readonly z: number }>(
  current: T | null,
  nearest: T | null,
  x: number,
  z: number,
): T | null {
  if (!current || !nearest) return current ?? nearest;
  const dc = Math.hypot(current.x - x, current.z - z);
  const dn = Math.hypot(nearest.x - x, nearest.z - z);
  return dn < dc * SWITCH_RATIO && dc - dn >= SWITCH_MIN_M ? nearest : current;
}

/**
 * The name of what the guide points at for step point `p` (null: nothing chosen for it yet), for
 * the line's words.
 */
export function guideTargetName(p: GuidePoint | undefined): string | null {
  return p && chosen?.key === JSON.stringify(p) ? chosen.name : null;
}

/** Calls `listener` when the guide's target changes. */
export function subscribeGuideTarget(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function choose(next: Target | null): void {
  if (next?.key === chosen?.key && next?.id === chosen?.id) return;
  chosen = next;
  for (const l of listeners) l();
}

/** Whether node content `nodeId` yields `item`. */
function yields(nodeId: string, item: string): boolean {
  return (
    gameContent()
      .get(ResourceNodeType, nodeId)
      ?.yields.some((y) => y.item === item) ?? false
  );
}

/** The nearest site that yields `item` and is not emptied, from (x, z); null if none. */
export function nearestYielding(
  all: readonly ResourceNodeSite[],
  item: string,
  depleted: ReadonlySet<number>,
  x: number,
  z: number,
  yieldsItem: (nodeId: string, item: string) => boolean = yields,
): ResourceNodeSite | null {
  let best: ResourceNodeSite | null = null;
  let bestD = Infinity;
  for (const s of all) {
    if (depleted.has(s.id) || !yieldsItem(s.node, item)) continue;
    const d = (s.x - x) ** 2 + (s.z - z) ** 2;
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  return best;
}

/**
 * What the guide points at from (x, z), chosen once and kept (see `stickyPick`): for a node or
 * container step, by site id; the camp fire is one thing.
 */
function target(p: GuidePoint, x: number, z: number, y: number): Target | null {
  const key = JSON.stringify(p);
  const kept = chosen?.key === key ? chosen : null;
  const { entities } = gameStore.getState();
  const { depleted, searched, campfire } = interactionStore.getState();
  if (p.kind === 'NODE') {
    const valid = (id: number) => !depleted.has(id);
    const current = kept && valid(kept.id) ? (sites.find((s) => s.id === kept.id) ?? null) : null;
    const site = stickyPick(current, nearestYielding(sites, p.item, depleted, x, z), x, z);
    const def = site && gameContent().get(ResourceNodeType, site.node);
    return site && def
      ? {
          key,
          id: site.id,
          x: site.x,
          y: site.y,
          z: site.z,
          name: resolveText(def.name),
          top: nodeHeight(site.size, def.form),
          ground: site.size / 2,
        }
      : null;
  }
  if (p.kind === 'CONTAINER') {
    const current =
      kept && !searched.has(kept.id) ? (containers.find((c) => c.id === kept.id) ?? null) : null;
    const site = stickyPick(current, nearestUnsearched(containers, searched, x, z), x, z);
    const def = site && gameContent().get(ContainerType, site.container);
    return site && def
      ? {
          key,
          id: site.id,
          x: site.x,
          y: site.y,
          z: site.z,
          name: resolveText(def.name),
          top: CONTAINER_HEIGHT,
          ground: CONTAINER_GROUND_RADIUS,
        }
      : null;
  }
  if (!campfire) return null;
  const fy = entities[campfire.entityId]?.transform?.y;
  return {
    key,
    id: campfire.entityId,
    x: campfire.x,
    y: fy ?? y,
    z: campfire.z,
    name: FIRE_NAME,
    top: FIRE_FLAME_TOP,
    ground: fireGround,
  };
}

/** The guide's marker now, or null. Also keeps the guide's target (and its name) current. */
export function guideMarker(now = performance.now()): MarkerEntry | null {
  if (!point) return null;
  const { entities, localEntityId } = gameStore.getState();
  const me = localEntityId === null ? undefined : entities[localEntityId];
  if (!me?.transform) return null;
  const { x, z } = me.transform;
  const at = target(point, x, z, me.transform.y);
  choose(at);
  if (me.player?.downed) return null;
  if (!at) return null;
  // Once Use names it, the button says it: no floating marker over it too (#397 blind review).
  // Only then: no distance of its own, so there is never a spot where neither shows (#397,
  // the supervisor: 2.5 m from the cooler, behind the player, no marker and Use dark).
  const named = interactionStore.getState().prompt?.target;
  const kind = { NODE: 'RESOURCE_NODE', CONTAINER: 'CONTAINER', CAMPFIRE: 'CAMPFIRE' }[point.kind];
  const usesIt = named !== undefined && named !== null && named.kind === kind && named.id === at.id;
  if (!markerShown(`guide:${kind}:${at.id}`, usesIt, now)) return null;
  return {
    pingId: GUIDE_MARKER_ID,
    playerId: '',
    entityId: null,
    pingType: 'status.guide',
    x: at.x,
    y: at.y,
    z: at.z,
    remainingMs: 0,
    expiresAt: Number.POSITIVE_INFINITY,
    receivedAt: 0,
    look: {
      icon: 'WAYPOINT',
      name: at.name,
      color: GUIDE_COLOR,
      who: '',
      rise: GUIDE_RISE,
      top: at.top,
      ground: at.ground,
      untilUsed: true,
    },
  };
}
