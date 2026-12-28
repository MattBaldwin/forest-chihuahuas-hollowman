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

/**
 * The prompt shows a little inside what the authority accepts, so a target that shows a prompt
 * is not refused for a few centimetres or degrees of prediction error.
 */
const REACH = INTERACTION_REACH - 0.15;
const HALF_ANGLE = INTERACTION_FACING_HALF_ANGLE - (10 * Math.PI) / 180;
/** How big an item on the ground is, for reach (as the sim's). */
const ITEM_RADIUS = 0.25;
/** How big a downed player and a pack are, for reach (as the sim's, #42). */
const DOWNED_RADIUS = 0.4;
const PACK_RADIUS = 0.35;

/** A downed teammate the local player could revive (#42). */
export interface DownedLook {
  id: EntityId;
  x: number;
  z: number;
  name: string;
}

/** A pack the local player may take (#42): theirs, or shared since dawn. */
export interface PackLook {
  id: EntityId;
  x: number;
  z: number;
  /** "your pack", "Ana's pack". */
  name: string;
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

export interface InteractionTargetsOptions {
  nodes: readonly ResourceNodeSite[];
  content: ContentRegistry;
  nodeDefs: readonly ResourceNodeDef[];
  /** Lootable containers (#37) and their content. */
  containers?: readonly ContainerSite[];
  containerDefs?: readonly ContainerDef[];
}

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
  stash?: { id: EntityId; x: number; z: number; radius: number } | null;
  /** Downed teammates (#42). */
  downed?: readonly DownedLook[];
  /** Packs the player may take (#42). */
  packs?: readonly PackLook[];
  /** Searched containers (never offered, #37). */
  searched?: ReadonlySet<number>;
  /** How many containers this game has (#37): ids at or above are never offered. Default 0. */
  containerCount?: number;
}

/** The camp stash's prompt (#38). Its id comes from the authority. */
const STASH_PROMPT = { verb: 'Open', name: 'Camp stash' } as const;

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
  private readonly containers: readonly ContainerSite[];
  private readonly containerDefs: Map<string, ContainerDef>;

  constructor(opts: InteractionTargetsOptions) {
    this.nodes = opts.nodes;
    this.content = opts.content;
    this.defs = new Map(opts.nodeDefs.map((d) => [d.id as string, d]));
    this.containers = opts.containers ?? [];
    this.containerDefs = new Map((opts.containerDefs ?? []).map((d) => [d.id as string, d]));
  }

  pick(look: LookState): PromptTarget | null {
    let best = Infinity;
    let node = -1;
    for (const n of this.nodes) {
      // Cheap reject before the trig.
      if (Math.abs(n.x - look.x) > 4 || Math.abs(n.z - look.z) > 4) continue;
      if (look.depleted.has(n.id)) continue;
      const score = targetScore(look.x, look.z, look.yaw, n.x, n.z, n.size / 2);
      if (score < best) {
        best = score;
        node = n.id;
      }
    }
    let container = -1;
    for (const k of this.containers) {
      if (Math.abs(k.x - look.x) > 4 || Math.abs(k.z - look.z) > 4) continue;
      if (k.id >= (look.containerCount ?? 0) || look.searched?.has(k.id)) continue;
      const score = targetScore(look.x, look.z, look.yaw, k.x, k.z, CONTAINER_RADIUS);
      if (score < best) {
        best = score;
        container = k.id;
        node = -1;
      }
    }
    let item: EntityId | null = null;
    for (const id of look.items) {
      const t = look.item(id)?.transform;
      if (!t) continue;
      const score = targetScore(look.x, look.z, look.yaw, t.x, t.z, ITEM_RADIUS);
      if (score < best) {
        best = score;
        item = id;
      }
    }
    // A downed teammate comes first within reach: getting them up is what matters (#42).
    let downed: DownedLook | null = null;
    let downedBest = Infinity;
    for (const d of look.downed ?? []) {
      const score = targetScore(look.x, look.z, look.yaw, d.x, d.z, DOWNED_RADIUS);
      if (score < downedBest) {
        downedBest = score;
        downed = d;
      }
    }
    if (downed) return this.namedPrompt('DOWNED_PLAYER', downed.id, 'Revive', downed.name);
    let pack: PackLook | null = null;
    for (const p of look.packs ?? []) {
      const score = targetScore(look.x, look.z, look.yaw, p.x, p.z, PACK_RADIUS);
      if (score < best) {
        best = score;
        pack = p;
      }
    }
    const stash = look.stash;
    if (stash && targetScore(look.x, look.z, look.yaw, stash.x, stash.z, stash.radius) < best) {
      return this.stashPrompt(stash.id);
    }
    if (pack) return this.namedPrompt('PACK', pack.id, 'Take', pack.name);
    if (item !== null) return this.itemPrompt(item, look.item(item));
    if (container >= 0) return this.containerPrompt(container);
    if (node >= 0) return this.nodePrompt(node, look.mainHand);
    return null;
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
  ): PromptTarget {
    const key = `${kind}:${id}:${name}`;
    let prompt = this.prompts.get(key);
    if (!prompt) {
      prompt = { target: { kind, id }, verb, name };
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
        name: e.item.count > 1 ? `${name} ×${e.item.count}` : name,
      };
      this.prompts.set(key, prompt);
    }
    return prompt;
  }
}
