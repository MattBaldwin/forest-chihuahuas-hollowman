import { ContainerType, resolveText, ResourceNodeType, type GuidePoint } from '@fch/content';
import type { ResourceNodeSite } from '@fch/worldgen';
import type { MarkerEntry } from '../../comms/ping-markers';
import { gameContent } from '../../content';
import { gameStore } from '../../state/game-store';
import { interactionStore } from '../../state/interaction-store';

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
/** Within this, metres, the marker goes: the thing is at hand (its own tag and Use say it). */
export const GUIDE_AT_HAND = 3;
const FIRE_NAME = 'Camp fire';

let point: GuidePoint | null = null;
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

/** The guide line: what the step on screen points at (null: none, or no step shows). */
export function setGuidePoint(next: GuidePoint | null): void {
  point = next;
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

/** The guide's marker now, or null. */
export function guideMarker(): MarkerEntry | null {
  if (!point) return null;
  const { entities, localEntityId } = gameStore.getState();
  const me = localEntityId === null ? undefined : entities[localEntityId];
  if (!me?.transform || me.player?.downed) return null;
  const { x, z } = me.transform;
  let at: { x: number; y: number; z: number; name: string } | null = null;
  if (point.kind === 'NODE') {
    const site = nearestYielding(sites, point.item, interactionStore.getState().depleted, x, z);
    const def = site && gameContent().get(ResourceNodeType, site.node);
    if (site && def) at = { x: site.x, y: site.y, z: site.z, name: resolveText(def.name) };
  } else if (point.kind === 'CONTAINER') {
    const site = nearestUnsearched(containers, interactionStore.getState().searched, x, z);
    const def = site && gameContent().get(ContainerType, site.container);
    if (site && def) at = { x: site.x, y: site.y, z: site.z, name: resolveText(def.name) };
  } else {
    const fire = interactionStore.getState().campfire;
    const y = fire ? entities[fire.entityId]?.transform?.y : undefined;
    if (fire) at = { x: fire.x, y: y ?? me.transform.y, z: fire.z, name: FIRE_NAME };
  }
  if (!at || Math.hypot(at.x - x, at.z - z) < GUIDE_AT_HAND) return null;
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
    look: { icon: 'WAYPOINT', name: at.name, color: GUIDE_COLOR, who: '', rise: GUIDE_RISE },
  };
}
