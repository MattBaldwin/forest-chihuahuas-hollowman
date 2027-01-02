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
import { useIcon, type TouchIcon } from '../../input/touch/touch-layout';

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
  /** The glyph Use shows for it: its marker's disc shows it on the screen edge (follow-up 3). */
  readonly glyph: TouchIcon;
}
let chosen: Target | null = null;
/** Since when the chosen target has been out of the picture, ms (null: in it, or no view). */
let outSince: number | null = null;
/** Since when it has been back in the picture, ms (null: out of it). */
let inSince: number | null = null;
/** Where the words say it is (null: in view, or nowhere said). */
let where: GuideWhere | null = null;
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
 * What the scene's camera sees (#397 follow-up 1): the guide names the crate in view, else says
 * where its target is. Handed in by the scene, which owns the camera (the guide draws nothing).
 */
export interface GuideView {
  /** Whether a world point is inside the picture. */
  inFrame(x: number, y: number, z: number): boolean;
  /** The camera's forward on the ground (need not be unit length). */
  forward(): { readonly x: number; readonly z: number };
  /** Half the picture's width as an angle, degrees: a thing off it beyond this is to a side. */
  halfWidthDeg(): number;
}
let view: GuideView | null = null;
/** The scene: its camera's view (null when it goes). */
export function setGuideView(next: GuideView | null): void {
  view = next;
}

/**
 * A crate in view is named rather than the nearest one when it is no farther than this many
 * times the nearest's distance...
 */
export const VIEW_PREFER_RATIO = 2;
/** ...or than this many metres past it, whichever is more. */
export const VIEW_PREFER_M = 10;
/**
 * How long the target must stay out of the picture (or in it) before the words say where it is
 * (or stop), and before a crate in view takes over from it, ms: a turn of the camera past it
 * changes nothing.
 */
export const OUT_OF_VIEW_MS = 600;

/**
 * The nearest container in the picture that is not yet searched, if it is near enough to name
 * instead of the nearest of all, `nearest` (see `VIEW_PREFER_RATIO`, `VIEW_PREFER_M`); else null.
 */
export function nearestInView<T extends GuideContainerSite>(
  all: readonly T[],
  searched: ReadonlySet<number>,
  x: number,
  z: number,
  nearest: T | null,
  inFrame: (c: T) => boolean,
): T | null {
  if (!nearest) return null;
  const dn = Math.hypot(nearest.x - x, nearest.z - z);
  const reach = Math.max(dn * VIEW_PREFER_RATIO, dn + VIEW_PREFER_M);
  let best: T | null = null;
  let bestD = Infinity;
  for (const c of all) {
    if (searched.has(c.id)) continue;
    const d = Math.hypot(c.x - x, c.z - z);
    if (d <= reach && d < bestD && inFrame(c)) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

/** Which way a thing lies, said after its name: from the player, by the camera's forward. */
export type GuideWhere = 'ahead' | 'to your left' | 'to your right' | 'behind you';

/**
 * Which way (dx, dz) lies from the camera's ground forward (fx, fz): ahead within the picture's
 * half width (`aheadDeg`: out of the picture only above or below it, or hidden), past 130 degrees
 * behind, else to a side (three.js: right is forward × up). Upright the picture is narrow: a crate
 * just off its side edge is to that side, not "ahead" (caught on the follow-up's own test).
 */
export function whereFrom(
  fx: number,
  fz: number,
  dx: number,
  dz: number,
  aheadDeg = 40,
): GuideWhere {
  const right = -dx * fz + dz * fx;
  const ahead = dx * fx + dz * fz;
  const deg = Math.abs((Math.atan2(right, ahead) * 180) / Math.PI);
  if (deg <= aheadDeg) return 'ahead';
  if (deg >= 130) return 'behind you';
  return right > 0 ? 'to your right' : 'to your left';
}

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

/**
 * Where the guide's target for step point `p` lies, when it has been out of the picture a while
 * (#397 follow-up 1: "the supply crate behind you"); null while in view or unknown.
 */
export function guideTargetWhere(p: GuidePoint | undefined): GuideWhere | null {
  return p && chosen?.key === JSON.stringify(p) ? where : null;
}

/** Calls `listener` when the guide's target changes, or where the words say it is. */
export function subscribeGuideTarget(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function choose(next: Target | null): void {
  if (next?.key === chosen?.key && next?.id === chosen?.id) return;
  chosen = next;
  outSince = null;
  inSince = null;
  where = null;
  for (const l of listeners) l();
}

/** Whether a container is in the picture (its middle). */
function containerInFrame(c: { readonly x: number; readonly y: number; readonly z: number }) {
  return view?.inFrame(c.x, c.y + CONTAINER_HEIGHT / 2, c.z) ?? false;
}

/**
 * Keeps, frame by frame, whether the chosen target is in the picture and where the words say it
 * is: said once it has been out `OUT_OF_VIEW_MS`, dropped once back in as long.
 */
function watchView(at: Target, px: number, pz: number, now: number): void {
  if (!view) return;
  const inFrame = view.inFrame(at.x, at.y + at.top / 2, at.z);
  let next = where;
  if (inFrame) {
    outSince = null;
    inSince ??= now;
    if (now - inSince >= OUT_OF_VIEW_MS) next = null;
  } else {
    inSince = null;
    outSince ??= now;
    if (now - outSince >= OUT_OF_VIEW_MS) {
      const f = view.forward();
      next = whereFrom(f.x, f.z, at.x - px, at.z - pz, view.halfWidthDeg());
    }
  }
  if (next === where) return;
  where = next;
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
function target(p: GuidePoint, x: number, z: number, y: number, now: number): Target | null {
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
          glyph: useIcon('RESOURCE_NODE', def.form, def.tool?.required ? def.tool.kind : undefined),
        }
      : null;
  }
  if (p.kind === 'CONTAINER') {
    const current =
      kept && !searched.has(kept.id) ? (containers.find((c) => c.id === kept.id) ?? null) : null;
    const nearest = nearestUnsearched(containers, searched, x, z);
    let site = stickyPick(current, nearest, x, z);
    // The crate in view is the one named (#397 follow-up 1): over the nearest when it is not much
    // farther, and over the kept one once that has been out of the picture a while.
    const seen = view ? nearestInView(containers, searched, x, z, nearest, containerInFrame) : null;
    const keptOut = current !== null && outSince !== null && now - outSince >= OUT_OF_VIEW_MS;
    if (seen && seen.id !== site?.id && (current === null || keptOut)) site = seen;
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
          glyph: useIcon('CONTAINER'),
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
    glyph: useIcon('CAMPFIRE'),
  };
}

/** The guide's marker now, or null. Also keeps the guide's target (and its name) current. */
export function guideMarker(now = performance.now()): MarkerEntry | null {
  if (!point) return null;
  const { entities, localEntityId } = gameStore.getState();
  const me = localEntityId === null ? undefined : entities[localEntityId];
  if (!me?.transform) return null;
  const { x, z } = me.transform;
  const at = target(point, x, z, me.transform.y, now);
  choose(at);
  if (at) watchView(at, x, z, now);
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
      edgeGlyph: at.glyph,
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
