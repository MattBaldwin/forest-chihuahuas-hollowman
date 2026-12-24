import { ResourceNodeType, type ContentRegistry } from '@fch/content';
import { INTERACTION_REACH, type EntityId } from '@fch/protocol';
import type { ResourceNodeSite } from '@fch/worldgen';
import type { Group } from 'three';
import { DEBUG_HANDLES } from '../../debug';
import { gameStore, type StashView } from '../../state/game-store';
import { interactionStore, setPromptTarget } from '../../state/interaction-store';
import { viewStore } from '../../state/view-store';
import type { FloraMaterials } from '../flora/materials';
import { InteractionTargets, type LookState, type TargetBounds } from './interaction-targets';
import { createResourceNodeView, type ResourceNodeView } from './resource-node-view';
import {
  createWorldItemsView,
  type WorldItemSource,
  type WorldItemsView,
} from './world-items-view';

export interface GatheringLayerOptions {
  nodes: readonly ResourceNodeSite[];
  content: ContentRegistry;
  materials: FloraMaterials;
  session: WorldItemSource;
  drawDistance?: number;
  shadows?: boolean;
}

/**
 * Everything the game scene draws and decides for gathering (#34): the resource nodes, items
 * lying in the world, and which of them the local player is looking at (the prompt). Outcomes
 * come from the authority through the interaction store.
 */
export interface GatheringLayer {
  readonly nodes: ResourceNodeView;
  readonly items: WorldItemsView;
  /** Add both views to the scene through this group. */
  readonly roots: readonly Group[];
  /** Entities appeared or went away (world items). */
  sync(changes: { added: Iterable<EntityId>; removed: Iterable<EntityId> }): void;
  /** Where the target the prompt names stands (null: none), as of the last `update`. */
  targetBounds(): Readonly<TargetBounds> | null;
  /** Per frame: refresh what is drawn near the camera, and the prompt for the local player. */
  update(
    camera: { x: number; z: number },
    player: { x: number; z: number } | null,
    yaw: number,
  ): void;
  dispose(): void;
}

/** Past this gap from the stash's edge its view closes: the authority's reach plus its slack. */
const STASH_CLOSE_GAP = INTERACTION_REACH + 0.6;

/** The stash's place for the picker, reusing `prev` while it has not moved. */
function stashLook(stash: StashView | null, prev: LookState['stash']): LookState['stash'] {
  if (!stash) return null;
  const { x, y, z } = stash.position;
  if (prev && prev.id === stash.id && prev.x === x && prev.y === y && prev.z === z) return prev;
  return { id: stash.id, x, y, z, radius: stash.radius };
}

export function createGatheringLayer(opts: GatheringLayerOptions): GatheringLayer {
  const defs = opts.content.all(ResourceNodeType);
  // Review captures (#34) record a gather's channel here and show it again held halfway.
  if (DEBUG_HANDLES && typeof window !== 'undefined')
    Object.assign(window, { __FCH_INTERACTION__: interactionStore });
  const nodes = createResourceNodeView({
    nodes: opts.nodes,
    defs,
    materials: opts.materials,
    ...(opts.drawDistance === undefined ? {} : { drawDistance: opts.drawDistance }),
    ...(opts.shadows === undefined ? {} : { shadows: opts.shadows }),
  });
  const items = createWorldItemsView(opts.session, opts.materials);
  const targets = new InteractionTargets({
    nodes: opts.nodes,
    content: opts.content,
    nodeDefs: defs,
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
  };
  return {
    nodes,
    items,
    roots: [nodes.root, items.root],
    sync: (changes) => items.sync(changes),
    targetBounds: () => (interactionStore.getState().prompt ? targets.bounds() : null),
    update(camera, player, yaw) {
      const { depleted } = interactionStore.getState();
      nodes.update(camera, depleted);
      if (!player) {
        setPromptTarget(null);
        return;
      }
      look.x = player.x;
      look.z = player.z;
      look.yaw = yaw;
      look.depleted = depleted;
      look.mainHand = gameStore.getState().equipment?.MAIN_HAND?.itemId;
      look.items = items.ids();
      look.stash = stashLook(gameStore.getState().stash, look.stash);
      setPromptTarget(targets.pick(look));
      // Walking away from the camp stash closes it (the authority would refuse anyway, #38).
      if (look.stash && viewStore.getState().stashOpen) {
        const gap =
          Math.hypot(player.x - look.stash.x, player.z - look.stash.z) - look.stash.radius;
        if (gap > STASH_CLOSE_GAP) viewStore.setState({ stashOpen: false });
      }
    },
    dispose() {
      setPromptTarget(null);
      nodes.dispose();
      items.dispose();
    },
  };
}
