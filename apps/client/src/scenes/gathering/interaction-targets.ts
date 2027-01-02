import {
  ItemType,
  resolveText,
  type ContainerDef,
  type ContentRegistry,
  type ResourceNodeDef,
} from '@fch/content';
import {
  INTERACTION_FACING_FREE_DISTANCE,
  INTERACTION_FACING_HALF_ANGLE,
  INTERACTION_REACH,
  type EntityId,
  type EntityState,
} from '@fch/protocol';
import type { ContainerSite } from '@fch/sim/loot-sites';
import type { ResourceNodeSite } from '@fch/worldgen';
import type { PromptTarget } from '../../state/interaction-store';
import type { DrawnShape } from './drawn-shape';
import { CONTAINER_HEIGHT, FIRE_HEIGHT, nodeHeight } from './target-heights';

/**
 * The prompt shows a little inside what the authority accepts, so a target that shows a prompt
 * is not refused for a few centimetres or degrees of prediction error.
 */
const REACH = INTERACTION_REACH - 0.15;
const HALF_ANGLE = INTERACTION_FACING_HALF_ANGLE - (10 * Math.PI) / 180;
/** How big an item on the ground is, for reach (as the sim's). */
const ITEM_RADIUS = 0.25;
/** How tall an item lying on the ground is drawn, about (m). */
const ITEM_HEIGHT = 0.3;
/** How tall the camp stash's crate is drawn, about (m). */
const STASH_HEIGHT = 0.6;

/**
 * Where the picked target stands, for keeping the prompt off it (#296): a cylinder on the ground
 * at (x, y, z) of `radius`, `height` tall.
 */
export interface TargetBounds {
  x: number;
  y: number;
  z: number;
  radius: number;
  height: number;
  /**
   * Its model's drawn outline (#296 round 3), turned by `yaw` and scaled by `scale`: the tag sits
   * above what is drawn. Without one, the cylinder.
   */
  shape?: DrawnShape | undefined;
  yaw?: number;
  scale?: number;
}

/**
 * A new target must look this much better (radians off the look, as `targetScore`) to take the
 * prompt from the one it names now (#296 round 3): with things close together only one is marked,
 * and the choice does not flicker as the camera sways.
 */
export const SWITCH_MARGIN = 0.12;

/** How big a downed player and a pack are, for reach (as the sim's, #42). */
const DOWNED_RADIUS = 0.4;
/**
 * How far from a downed teammate's middle REVIVE is offered whatever the look (`reachScore`),
 * metres. Past it their marker names them (#397): within it the REVIVE button does.
 */
export const REVIVE_REACH_M = INTERACTION_REACH - 0.15 + DOWNED_RADIUS;
const PACK_RADIUS = 0.35;
/** How tall a downed player lying down and a pack are drawn, about (m), for the tag (#296). */
const DOWNED_HEIGHT = 0.5;
const PACK_HEIGHT = 0.4;

/** A downed teammate the local player could revive (#42). */
export interface DownedLook {
  id: EntityId;
  x: number;
  /** Ground height, m (#296: the ring sits on it). Default 0. */
  y?: number;
  z: number;
  name: string;
}

/** A pack the local player may take (#42): theirs, or shared since dawn. */
export interface PackLook {
  id: EntityId;
  x: number;
  /** Ground height, m (#296: the ring sits on it). Default 0. */
  y?: number;
  z: number;
  /** "Your pack", "Ana's pack". */
  name: string;
  /** The local player's own pack (#397 rule 3). */
  mine?: boolean;
}

/** How big a container is, for reach (as the sim's, #37). */
const CONTAINER_RADIUS = 0.35;

/**
 * How well a player at (px, pz) looking along `yaw` is aimed at a target at (x, z) of `radius`:
 * the angle off their look (radians) plus a little for distance, lower is better; Infinity when
 * it is out of reach or outside the look cone. Forward is (−sin yaw, −cos yaw), as in the sim.
 */
export function targetScore(
  px: number,
  pz: number,
  yaw: number,
  x: number,
  z: number,
  radius: number,
): number {
  const dx = x - px;
  const dz = z - pz;
  const d = Math.hypot(dx, dz);
  if (d - radius > REACH) return Infinity;
  if (d <= INTERACTION_FACING_FREE_DISTANCE) return d * 0.05;
  const cos = Math.max(-1, Math.min(1, (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / d));
  const angle = Math.acos(cos);
  return angle > HALF_ANGLE ? Infinity : angle + d * 0.05;
}

/**
 * The camp fire's score: like any target when faced; in reach but not faced, still offered (the
 * authority asks only reach to feed it, and a player standing at the fire has it by the knee, not
 * in view), behind anything that is faced.
 */
export function fireScore(
  px: number,
  pz: number,
  yaw: number,
  x: number,
  z: number,
  radius: number,
): number {
  const faced = targetScore(px, pz, yaw, x, z, radius);
  if (Number.isFinite(faced)) return faced;
  const gap = Math.hypot(x - px, z - pz) - radius;
  return gap > REACH ? Infinity : HALF_ANGLE + 1 + gap * 0.05;
}

/**
 * A target taken whatever the look within reach (#397 blind review: a downed teammate at one's
 * feet or behind, one's own pack on the ground; the authority asks only reach for them): faced,
 * scored as any target; in reach but not faced, after every faced one, nearer first.
 */
export function reachScore(
  px: number,
  pz: number,
  yaw: number,
  x: number,
  z: number,
  radius: number,
): number {
  const faced = targetScore(px, pz, yaw, x, z, radius);
  if (Number.isFinite(faced)) return faced;
  const gap = Math.hypot(x - px, z - pz) - radius;
  return gap > REACH ? Infinity : HALF_ANGLE + 1 + gap * 0.05;
}

/**
 * Loose loot's score (#397 blind review of 2ec8df25, must 5: a bone at the player's heels took Use
 * from the deadfall they faced, and the ring and button disagreed with the guide's line). Faced,
 * as any target; at one's feet but not faced, still offered, after everything faced.
 */
export function itemScore(
  px: number,
  pz: number,
  yaw: number,
  x: number,
  z: number,
  radius: number,
): number {
  const d = Math.hypot(x - px, z - pz);
  if (d - radius > REACH) return Infinity;
  const faced = d > 1e-6 && facedAngle(px, pz, yaw, x, z) <= HALF_ANGLE;
  if (faced || d > INTERACTION_FACING_FREE_DISTANCE) return targetScore(px, pz, yaw, x, z, radius);
  return HALF_ANGLE + 1 + d * 0.05;
}

/**
 * A resource node's score (#397, the owner's fiber step: reeds at the heels, behind the look, gave
 * Use nothing; the authority now works a node in reach facing any way and turns the body to it).
 * Faced, as any target, and what is faced always wins. In reach but not faced: the guide's marked
 * node next (`marked`), before the other things taken whatever the look; any other node last.
 */
export function nodeScore(
  px: number,
  pz: number,
  yaw: number,
  x: number,
  z: number,
  radius: number,
  marked = false,
): number {
  const d = Math.hypot(x - px, z - pz);
  if (d - radius > REACH) return Infinity;
  // Faced means in the look's cone, even at the heels (where the authority asks no facing): a
  // node behind at 0.8 m never takes Use from one faced at 1.5 m.
  const faced = d > 1e-6 && facedAngle(px, pz, yaw, x, z) <= HALF_ANGLE;
  if (faced) return targetScore(px, pz, yaw, x, z, radius);
  return HALF_ANGLE + (marked ? 0.5 : 2) + (d - radius) * 0.05;
}

/** The angle between a player's look and a point (radians). */
function facedAngle(px: number, pz: number, yaw: number, x: number, z: number): number {
  const dx = x - px;
  const dz = z - pz;
  const d = Math.hypot(dx, dz);
  return Math.acos(Math.max(-1, Math.min(1, (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / d)));
}

export interface InteractionTargetsOptions {
  nodes: readonly ResourceNodeSite[];
  content: ContentRegistry;
  nodeDefs: readonly ResourceNodeDef[];
  /** Lootable containers (#37) and their content. */
  containers?: readonly ContainerSite[];
  containerDefs?: readonly ContainerDef[];
  /** Drawn outlines, for the tag (#296 round 3): a node kind's, and a container form's. */
  nodeShape?: (nodeId: string) => DrawnShape | undefined;
  containerShape?: (form: string) => DrawnShape | undefined;
}

type PickKind = 'NODE' | 'CONTAINER' | 'ITEM' | 'STASH' | 'DOWNED' | 'PACK' | 'FIRE';

/** Everything the picker reads each frame. */
export interface LookState {
  x: number;
  z: number;
  yaw: number;
  /** Spent nodes (never offered). */
  depleted: ReadonlySet<number>;
  /** The item held in the main hand, if any (to tell the player a tool is missing). */
  mainHand: string | undefined;
  /** Items lying in the world, by entity id. */
  items: Iterable<EntityId>;
  item: (id: EntityId) => EntityState | undefined;
  /** The camp stash (#38), once the authority has said where it is. */
  stash?: { id: EntityId; x: number; y?: number; z: number; radius: number } | null;
  /** Downed teammates (#42). */
  downed?: readonly DownedLook[];
  /** Packs the player may take (#42). */
  packs?: readonly PackLook[];
  /**
   * Where the guide's marks stand, out of a fight only (#397): a marked node in reach comes before
   * the other things not faced.
   */
  marked?: readonly { x: number; z: number; radius: number }[];
  /** Searched containers (never offered, #37). */
  searched?: ReadonlySet<number>;
  /** How many containers this game has (#37): ids at or above are never offered. Default 0. */
  containerCount?: number;
  /**
   * The camp fire, when this game simulates one (#52): where it burns, its ring's radius, and the
   * prompt Use gives there (`firePrompt`).
   */
  fire?: {
    id: EntityId;
    x: number;
    y?: number;
    z: number;
    radius: number;
    prompt: PromptTarget;
  } | null;
}

/** The camp stash's prompt (#38). Its id comes from the authority. */

const STASH_PROMPT = { verb: 'Open', name: 'Camp stash' } as const;

/** A guide mark this near a node's middle (or inside the mark's ring) is on that node. */
const MARK_MATCH_M = 0.5;

/** From how far, and how far off the look, something to search is named before it is in reach. */
const NOTICE_RANGE = 5;
const NOTICE_COS = Math.cos((50 * Math.PI) / 180);

/**
 * Decides what the local player is looking at (#34): the resource node, container, item or camp stash in reach whose
 * direction is closest to their look. Only decides what the prompt offers; the authority checks
 * reach and facing again when asked. Prompt objects are cached, so a frame allocates nothing
 * while the target stays the same.
 */
export class InteractionTargets {
  private readonly nodes: readonly ResourceNodeSite[];
  private readonly defs: Map<string, ResourceNodeDef>;
  private readonly content: ContentRegistry;
  private readonly prompts = new Map<string, PromptTarget>();
  private readonly picked: TargetBounds = { x: 0, y: 0, z: 0, radius: 0, height: 0 };
  private hasPicked = false;
  private readonly containers: readonly ContainerSite[];
  private readonly containerDefs: Map<string, ContainerDef>;
  private readonly nodeShape: (nodeId: string) => DrawnShape | undefined;
  private readonly containerShape: (form: string) => DrawnShape | undefined;
  /** What the last `pick` chose, for hysteresis (`SWITCH_MARGIN`). */
  private current: { kind: PickKind; id: number } | null = null;

  constructor(opts: InteractionTargetsOptions) {
    this.nodes = opts.nodes;
    this.content = opts.content;
    this.defs = new Map(opts.nodeDefs.map((d) => [d.id as string, d]));
    this.containers = opts.containers ?? [];
    this.containerDefs = new Map((opts.containerDefs ?? []).map((d) => [d.id as string, d]));
    this.nodeShape = opts.nodeShape ?? (() => undefined);
    this.containerShape = opts.containerShape ?? (() => undefined);
  }

  pick(look: LookState): PromptTarget | null {
    let best = Infinity;
    let kind: PickKind | null = null;
    let pickedId = -1;
    // The current target's score this frame (Infinity once it is out of reach or gone).
    let held = Infinity;
    const cur = this.current;
    const consider = (k: PickKind, id: number, score: number) => {
      if (cur && cur.kind === k && cur.id === id) held = score;
      if (score < best) {
        best = score;
        kind = k;
        pickedId = id;
      }
    };
    for (const n of this.nodes) {
      // Cheap reject before the trig.
      if (Math.abs(n.x - look.x) > 4 || Math.abs(n.z - look.z) > 4) continue;
      if (look.depleted.has(n.id)) continue;
      const marked = look.marked?.some(
        (m) => Math.hypot(m.x - n.x, m.z - n.z) <= Math.max(MARK_MATCH_M, m.radius),
      );
      consider('NODE', n.id, nodeScore(look.x, look.z, look.yaw, n.x, n.z, n.size / 2, marked));
    }
    for (const k of this.containers) {
      if (Math.abs(k.x - look.x) > 4 || Math.abs(k.z - look.z) > 4) continue;
      if (k.id >= (look.containerCount ?? 0) || look.searched?.has(k.id)) continue;
      consider(
        'CONTAINER',
        k.id,
        targetScore(look.x, look.z, look.yaw, k.x, k.z, CONTAINER_RADIUS),
      );
    }
    for (const id of look.items) {
      const t = look.item(id)?.transform;
      if (!t) continue;
      consider('ITEM', id, itemScore(look.x, look.z, look.yaw, t.x, t.z, ITEM_RADIUS));
    }
    const fire = look.fire;
    if (fire) {
      // Unfaced only when Use can do something there (not at spawn with an empty pack, #393).
      const score = fire.prompt.act && 'intent' in fire.prompt.act ? fireScore : targetScore;
      consider('FIRE', fire.id, score(look.x, look.z, look.yaw, fire.x, fire.z, fire.radius));
    }
    const stash = look.stash;
    if (stash) {
      consider(
        'STASH',
        stash.id,
        targetScore(look.x, look.z, look.yaw, stash.x, stash.z, stash.radius),
      );
    }
    // Keep what is named now unless something else is clearly better aimed at.
    if (cur && Number.isFinite(held) && held - SWITCH_MARGIN <= best) {
      kind = cur.kind;
      pickedId = cur.id;
    }
    // Within reach, whatever the look (#397 blind review): a downed teammate first, getting them
    // up is what matters (#42); then a pack one may take, before anything else. Among several of
    // a kind, the best aimed at, held the same way.
    const first = (
      k: 'DOWNED' | 'PACK',
      places: readonly { id: number; x: number; z: number }[],
      radius: number,
    ): boolean => {
      let top = Infinity;
      let topHeld = Infinity;
      let topId = -1;
      for (const t of places) {
        const score = reachScore(look.x, look.z, look.yaw, t.x, t.z, radius);
        if (cur && cur.kind === k && cur.id === t.id) topHeld = score;
        if (score < top) {
          top = score;
          topId = t.id;
        }
      }
      if (topId < 0) return false;
      kind = k;
      pickedId = Number.isFinite(topHeld) && topHeld - SWITCH_MARGIN <= top ? cur!.id : topId;
      return true;
    };
    if (!first('DOWNED', look.downed ?? [], DOWNED_RADIUS))
      first('PACK', look.packs ?? [], PACK_RADIUS);
    this.hasPicked = false;
    const prompt = kind === null ? null : this.promptFor(kind, pickedId, look);
    this.current = prompt && kind !== null ? { kind, id: pickedId } : null;
    return prompt;
  }

  private promptFor(kind: PickKind, id: number, look: LookState): PromptTarget | null {
    switch (kind) {
      case 'STASH': {
        const stash = look.stash!;
        this.setPicked(stash.x, stash.y ?? 0, stash.z, stash.radius, STASH_HEIGHT);
        return this.stashPrompt(stash.id);
      }
      case 'FIRE': {
        const fire = look.fire;
        if (!fire) return null;
        this.setPicked(fire.x, fire.y ?? 0, fire.z, fire.radius, FIRE_HEIGHT);
        return fire.prompt;
      }
      case 'ITEM': {
        const t = look.item(id)?.transform;
        if (t) this.setPicked(t.x, t.y, t.z, ITEM_RADIUS, ITEM_HEIGHT);
        return this.itemPrompt(id, look.item(id));
      }
      case 'CONTAINER': {
        const k = this.containers[id];
        if (k) {
          const form = this.containerDefs.get(k.container)?.form;
          const shape = form ? this.containerShape(form) : undefined;
          this.setPicked(k.x, k.y, k.z, CONTAINER_RADIUS, CONTAINER_HEIGHT, shape, k.yaw, 1);
        }
        return this.containerPrompt(id);
      }
      case 'DOWNED': {
        const d = look.downed?.find((x) => x.id === id);
        if (!d) return null;
        this.setPicked(d.x, d.y ?? 0, d.z, DOWNED_RADIUS, DOWNED_HEIGHT);
        return this.namedPrompt('DOWNED_PLAYER', d.id, 'Revive', d.name);
      }
      case 'PACK': {
        const p = look.packs?.find((x) => x.id === id);
        if (!p) return null;
        this.setPicked(p.x, p.y ?? 0, p.z, PACK_RADIUS, PACK_HEIGHT);
        return this.namedPrompt('PACK', p.id, 'Take', p.name, p.mine === true);
      }
      case 'NODE': {
        const n = this.nodes[id];
        if (n) {
          const shape = this.nodeShape(n.node);
          const height = nodeHeight(n.size);
          this.setPicked(n.x, n.y, n.z, n.size / 2, height, shape, n.yaw, n.size);
        }
        return this.nodePrompt(id, look.mainHand);
      }
    }
  }

  /** Where the target the last `pick` chose stands (null when it chose none). Reused object. */
  bounds(): Readonly<TargetBounds> | null {
    return this.hasPicked ? this.picked : null;
  }

  private setPicked(
    x: number,
    y: number,
    z: number,
    radius: number,
    height: number,
    shape?: DrawnShape,
    yaw = 0,
    scale = 1,
  ): void {
    this.picked.x = x;
    this.picked.y = y;
    this.picked.z = z;
    // A drawn outline gives the body's own size (the marker ring and the tag follow it).
    this.picked.radius = shape ? shape.radius * scale : radius;
    this.picked.height = shape ? shape.height * scale : height;
    this.picked.shape = shape;
    this.picked.yaw = yaw;
    this.picked.scale = scale;
    this.hasPicked = true;
  }

  /**
   * The name of the nearest unsearched container ahead of the player but out of reach, or null
   * (#315): walking past, it says there is something to search before the prompt can.
   */
  notice(look: LookState): string | null {
    let best = NOTICE_RANGE;
    let name: string | null = null;
    for (const k of this.containers) {
      const dx = k.x - look.x;
      const dz = k.z - look.z;
      const d = Math.hypot(dx, dz);
      if (d >= best || k.id >= (look.containerCount ?? 0) || look.searched?.has(k.id)) continue;
      if (-Math.sin(look.yaw) * dx - Math.cos(look.yaw) * dz < NOTICE_COS * d) continue;
      best = d;
      name = this.containerPrompt(k.id)?.name ?? null;
    }
    return name;
  }

  private nodePrompt(id: number, mainHand: string | undefined): PromptTarget | null {
    const site = this.nodes[id];
    const def = site && this.defs.get(site.node);
    if (!def) return null;
    let missingTool: string | undefined;
    if (def.tool?.required) {
      const kinds: readonly string[] =
        (mainHand && this.content.get(ItemType, mainHand)?.toolKinds) || [];
      if (!kinds.includes(def.tool.kind)) missingTool = def.tool.kind;
    }
    const key = `n${id}:${missingTool ?? ''}`;
    let prompt = this.prompts.get(key);
    if (!prompt) {
      prompt = {
        target: { kind: 'RESOURCE_NODE', id },
        nodeForm: def.form,
        ...(def.tool?.required ? { nodeTool: def.tool.kind } : {}),
        verb: resolveText(def.verb),
        name: resolveText(def.name),
        ...(missingTool ? { missingTool } : {}),
      };
      this.prompts.set(key, prompt);
    }
    return prompt;
  }

  /** A prompt for a target the authority names by entity id (a downed teammate, a pack). */
  private namedPrompt(
    kind: 'DOWNED_PLAYER' | 'PACK',
    id: EntityId,
    verb: string,
    name: string,
    own = false,
  ): PromptTarget {
    const key = `${kind}:${id}:${name}:${own}`;
    let prompt = this.prompts.get(key);
    if (!prompt) {
      prompt = { target: { kind, id }, verb, name, ...(own ? { own } : {}) };
      this.prompts.set(key, prompt);
    }
    return prompt;
  }

  private containerPrompt(id: number): PromptTarget | null {
    const site = this.containers[id];
    const def = site && this.containerDefs.get(site.container);
    if (!def) return null;
    const key = `c${id}`;
    let prompt = this.prompts.get(key);
    if (!prompt) {
      prompt = {
        target: { kind: 'CONTAINER', id },
        verb: resolveText(def.verb),
        name: resolveText(def.name),
      };
      this.prompts.set(key, prompt);
    }
    return prompt;
  }

  private stashPrompt(id: EntityId): PromptTarget {
    const key = `s${id}`;
    let prompt = this.prompts.get(key);
    if (!prompt) {
      prompt = { target: { kind: 'STASH', id }, ...STASH_PROMPT };
      this.prompts.set(key, prompt);
    }
    return prompt;
  }

  private itemPrompt(id: EntityId, e: EntityState | undefined): PromptTarget | null {
    if (!e?.item) return null;
    const key = `i${id}:${e.item.itemId}:${e.item.count}`;
    let prompt = this.prompts.get(key);
    if (!prompt) {
      const def = this.content.get(ItemType, e.item.itemId);
      const name = def ? resolveText(def.name) : e.item.itemId;
      prompt = {
        target: { kind: 'WORLD_ITEM', id },
        verb: 'Pick up',
        // A no-break space: a wrapped name never leaves its count alone on a line (#296 round 6).
        name: e.item.count > 1 ? `${name}\u00a0×${e.item.count}` : name,
      };
      this.prompts.set(key, prompt);
    }
    return prompt;
  }
}
