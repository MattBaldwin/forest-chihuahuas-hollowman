import { setGuideFireGround } from '../../ui/guide/guide-point';
import {
  CampfireType,
  ContainerType,
  ItemType,
  ResourceNodeType,
  type ContentRegistry,
} from '@fch/content';
import { setGuideSites } from '../../ui/guide/guide-point';
import type { AssetManager } from '../../assets/asset-manager';
import { INTERACTION_REACH, type EntityId } from '@fch/protocol';
import type { ContainerSite } from '@fch/sim/loot-sites';
import type { ResourceNodeSite } from '@fch/worldgen';
import type { Group } from 'three';
import { DEBUG_HANDLES } from '../../debug';
import { gameStore, type StashView } from '../../state/game-store';
import { interactionStore, setAhead, setPromptTarget } from '../../state/interaction-store';
import { guideMarker } from '../../ui/guide/guide-point';
import { aheadBesideGuide } from './ahead';
import { viewStore } from '../../state/view-store';
import type { FloraMaterials } from '../flora/materials';
import { createContainerView, type ContainerView } from './container-view';
import { fireKey, firePrompt, type FireUse } from './fire-prompt';
import {
  InteractionTargets,
  type DownedLook,
  type LookState,
  type TargetBounds,
  type PackLook,
} from './interaction-targets';
import { createResourceNodeView, type ResourceNodeView } from './resource-node-view';
import {
  createWorldItemsView,
  type LiesOn,
  type WorldItemSource,
  type WorldItemsView,
} from './world-items-view';

export interface GatheringLayerOptions {
  nodes: readonly ResourceNodeSite[];
  /** Lootable containers at points of interest (#37). */
  containers?: readonly ContainerSite[];
  content: ContentRegistry;
  materials: FloraMaterials;
  /** Loads items' own models for what lies on the ground (#37). Without it, sacks. */
  assets?: AssetManager;
  session: WorldItemSource;
  drawDistance?: number;
  shadows?: boolean;
  /** Thin things drawn thick enough to hold from a distance (#315). */
  stout?: boolean;
}

/**
 * Everything the game scene draws and decides for gathering (#34): the resource nodes, items
 * lying in the world, lootable containers (#37), and which of them the local player is looking at (the prompt). Outcomes
 * come from the authority through the interaction store.
 */
export interface GatheringLayer {
  readonly nodes: ResourceNodeView;
  readonly items: WorldItemsView;
  readonly containers: ContainerView;
  /** Add every view to the scene through this group. */
  readonly roots: readonly Group[];
  /** Set where the drawn ground is finer than the simulation's (#315): how much higher it lies. */
  lift: (x: number, z: number) => number;
  /** The same for what was dropped: the simulation lays that on its triangles, not between them. */
  dropsOn: LiesOn;
  /**
   * On where the drawn ground is soft underfoot (#315): containers stand a little into it, and one
   * ahead of the player is named before it is in reach.
   */
  settled: boolean;
  /** Entities appeared or went away (world items). */
  sync(changes: { added: Iterable<EntityId>; removed: Iterable<EntityId> }): void;
  /** Where the target the prompt names stands (null: none), as of the last `update`. */
  targetBounds(): Readonly<TargetBounds> | null;
  /** Per frame: refresh what is drawn near the camera, and the prompt for the local player. */
  update(
    camera: { x: number; z: number },
    player: { x: number; z: number } | null,
    yaw: number,
    /** The guide's marks, out of a fight only (#397): a marked node in reach, not faced, wins. */
    marked?: readonly { x: number; z: number; radius: number }[],
  ): void;
  dispose(): void;
}

const NO_MARKS: readonly { x: number; z: number; radius: number }[] = [];

/** Past this gap from the stash's edge its view closes: the authority's reach plus its slack. */
const STASH_CLOSE_GAP = INTERACTION_REACH + 0.6;

/** How deep a container sits in soft ground, metres. */
const SETTLED = 0.05;

/** Downed teammates for the picker (#42), into `out` (reused each frame). */
function downedLook(source: WorldItemSource, local: EntityId | null, out: DownedLook[]): void {
  out.length = 0;
  for (const id of source.mirror.ids()) {
    if (id === local) continue;
    const e = source.mirror.get(id);
    if (!e?.player?.downed || !e.transform) continue;
    out.push({
      id,
      x: e.transform.x,
      y: e.transform.y,
      z: e.transform.z,
      name: e.player.displayName,
    });
  }
}

/** The packs the local player may take (#42): theirs, or shared since dawn. */
function packsLook(out: PackLook[]): void {
  out.length = 0;
  const { packs, localPlayerId } = gameStore.getState();
  for (const pack of Object.values(packs)) {
    const mine = pack.ownerId === localPlayerId;
    if (!mine && !pack.shared) continue;
    out.push({
      id: pack.packId,
      x: pack.x,
      y: pack.y,
      z: pack.z,
      name: mine ? 'Your pack' : `${pack.ownerName}’s pack`,
      mine,
    });
  }
}

/** The stash's place for the picker, reusing `prev` while it has not moved. */
function stashLook(stash: StashView | null, prev: LookState['stash']): LookState['stash'] {
  if (!stash) return null;
  const { x, y, z } = stash.position;
  if (prev && prev.id === stash.id && prev.x === x && prev.y === y && prev.z === z) return prev;
  return { id: stash.id, x, y, z, radius: stash.radius };
}

export function createGatheringLayer(opts: GatheringLayerOptions): GatheringLayer {
  const defs = opts.content.all(ResourceNodeType);
  // The guide points at the nearest node that yields what its step asks for (#393).
  setGuideSites(opts.nodes, opts.containers ?? []);
  // The camp fire's prompt (#52): what items do for a fire, and the ring Use is measured from.
  const fireUse: FireUse = (id) => opts.content.get(ItemType, id)?.fire;
  const ringRadius = opts.content.all(CampfireType)[0]?.ringRadius ?? 0.9;
  setGuideFireGround(ringRadius);
  let fireCache: { key: string; look: NonNullable<LookState['fire']> } | null = null;
  const fireLook = (): LookState['fire'] => {
    const fire = interactionStore.getState().campfire;
    if (!fire) return (fireCache = null);
    const prompt = firePrompt(fire, gameStore.getState().inventory, fireUse);
    const key = `${fireKey(prompt)}@${fire.x},${fire.z}`;
    if (fireCache?.key !== key) {
      const y = opts.session.mirror.get(fire.entityId)?.transform?.y;
      fireCache = {
        key,
        look: {
          id: fire.entityId,
          x: fire.x,
          z: fire.z,
          radius: ringRadius,
          prompt,
          ...(y === undefined ? {} : { y }),
        },
      };
    }
    return fireCache.look;
  };
  // Review captures (#34) record a gather's channel here and show it again held halfway.
  if (DEBUG_HANDLES && typeof window !== 'undefined')
    Object.assign(window, { __FCH_INTERACTION__: interactionStore });
  const on = {
    lift: (_x: number, _z: number) => 0,
    drops: { lift: () => 0 } as LiesOn,
    settled: false,
  };
  const lift = (x: number, z: number) => on.lift(x, z);
  const nodes = createResourceNodeView({
    lift,
    stout: opts.stout ?? false,
    nodes: opts.nodes,
    defs,
    materials: opts.materials,
    ...(opts.drawDistance === undefined ? {} : { drawDistance: opts.drawDistance }),
    ...(opts.shadows === undefined ? {} : { shadows: opts.shadows }),
  });
  const items = createWorldItemsView(
    opts.session,
    opts.materials,
    opts.assets ? { assets: opts.assets, content: opts.content } : undefined,
    {
      lift: (x, z) => on.drops.lift(x, z),
      get drawnAt() {
        return on.drops.drawnAt;
      },
    },
  );
  const containerSites = opts.containers ?? [];
  const containerDefs = opts.content.all(ContainerType);
  const containers = createContainerView({
    lift: (x, z) => on.lift(x, z) - (on.settled ? SETTLED : 0),
    sites: containerSites,
    defs: containerDefs,
    materials: opts.materials,
    ...(opts.drawDistance === undefined ? {} : { drawDistance: opts.drawDistance }),
    ...(opts.shadows === undefined ? {} : { shadows: opts.shadows }),
  });
  const targets = new InteractionTargets({
    nodes: opts.nodes,
    content: opts.content,
    nodeDefs: defs,
    containers: containerSites,
    containerDefs,
    nodeShape: (id) => nodes.shapeOf(id),
    containerShape: (form) => containers.shapeOf(form),
  });
  const look = {
    x: 0,
    z: 0,
    yaw: 0,
    depleted: interactionStore.getState().depleted,
    mainHand: undefined as string | undefined,
    items: [] as Iterable<EntityId>,
    item: (id: EntityId) => opts.session.mirror.get(id),
    stash: null as LookState['stash'],
    fire: null as LookState['fire'],
    downed: [] as DownedLook[],
    packs: [] as PackLook[],
    searched: interactionStore.getState().searched,
    containerCount: interactionStore.getState().containerCount,
    marked: NO_MARKS as LookState['marked'],
  };
  return {
    nodes,
    items,
    containers,
    roots: [nodes.root, items.root, containers.root],
    get lift() {
      return on.lift;
    },
    set lift(by) {
      on.lift = by;
    },
    get dropsOn() {
      return on.drops;
    },
    set dropsOn(ground) {
      on.drops = ground;
    },
    get settled() {
      return on.settled;
    },
    set settled(yes) {
      on.settled = yes;
    },
    sync: (changes) => items.sync(changes),
    targetBounds: () => (interactionStore.getState().prompt ? targets.bounds() : null),
    update(camera, player, yaw, marked) {
      const { depleted, searched, containerCount } = interactionStore.getState();
      nodes.update(camera, depleted);
      items.update(performance.now() / 1000);
      containers.update(camera, searched, containerCount);
      // A downed player can do nothing but crawl (#42): no prompt to offer.
      const { localEntityId, entities } = gameStore.getState();
      const down = localEntityId !== null && entities[localEntityId]?.player?.downed;
      if (!player || down) {
        setPromptTarget(null);
        setAhead(null);
        return;
      }
      look.x = player.x;
      look.z = player.z;
      look.yaw = yaw;
      look.depleted = depleted;
      look.searched = searched;
      look.containerCount = containerCount;
      look.marked = marked ?? NO_MARKS;
      look.mainHand = gameStore.getState().equipment?.MAIN_HAND?.itemId;
      look.items = items.ids();
      look.stash = stashLook(gameStore.getState().stash, look.stash);
      look.fire = fireLook();
      downedLook(opts.session, gameStore.getState().localEntityId, look.downed);
      packsLook(look.packs);
      setPromptTarget(targets.pick(look));
      if (on.settled)
        setAhead(aheadBesideGuide(targets.notice(look), guideMarker()?.look?.name ?? null));
      // Walking away from the camp stash closes it (the authority would refuse anyway, #38).
      if (look.stash && viewStore.getState().stashOpen) {
        const gap =
          Math.hypot(player.x - look.stash.x, player.z - look.stash.z) - look.stash.radius;
        if (gap > STASH_CLOSE_GAP) viewStore.setState({ stashOpen: false });
      }
    },
    dispose() {
      setPromptTarget(null);
      setAhead(null);
      nodes.dispose();
      items.dispose();
      containers.dispose();
    },
  };
}
