import { ResourceNodeType } from '@fch/content';
import type { ResourceNodeSite } from '@fch/worldgen';
import { describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import { InteractionTargets } from '../src/scenes/gathering/interaction-targets';

/**
 * #397, the supervisor's CHECK 3: with the guide asking for fiber, and dry reeds and loose stones
 * side by side in reach, which one does Use take? The answer, pinned here: the one the player
 * faces. The pick knows nothing of the guide; it scores what is in reach by how squarely it is
 * faced (then how near), and keeps the current target unless another is clearly better aimed at
 * (`SWITCH_MARGIN`). The guide leads the player by its marker on the reeds, not by the button.
 */
const content = gameContent();
const nodeDefs = content.all(ResourceNodeType);
const site = (id: number, node: string, x: number, z: number): ResourceNodeSite => ({
  id,
  node,
  ring: 1,
  x,
  y: 0,
  z,
  yaw: 0,
  size: 1,
});
// Side by side, 1.5 m ahead of a player facing -z (yaw 0), 1.2 m apart.
const reeds = site(0, 'resource-node.dry-reeds', -0.6, -1.4);
const stones = site(1, 'resource-node.loose-stones', 0.6, -1.4);
const look = (yaw: number) => ({
  x: 0,
  z: 0,
  yaw,
  depleted: new Set<number>(),
  mainHand: undefined,
  items: [],
  item: () => undefined,
});
const name = (t: InteractionTargets, yaw: number) => t.pick(look(yaw))?.name ?? null;

describe('reeds and stones side by side, the guide asking for fiber (#397 CHECK 3)', () => {
  it('both are real nodes the guide and Use know', () => {
    expect(nodeDefs.map((d) => d.id)).toEqual(
      expect.arrayContaining(['resource-node.dry-reeds', 'resource-node.loose-stones']),
    );
  });

  it('Use takes the one faced, not the one the guide asks for', () => {
    // Turned a little toward the stones (forward is (-sin yaw, -cos yaw)): the stones.
    const toStones = new InteractionTargets({ nodes: [reeds, stones], content, nodeDefs });
    expect(name(toStones, -0.3)).toBe('Loose stones');
    // A little toward the reeds: the reeds.
    const toReeds = new InteractionTargets({ nodes: [reeds, stones], content, nodeDefs });
    expect(name(toReeds, 0.3)).toBe('Dry reeds');
  });

  it('once named, a target holds until another is clearly better aimed at', () => {
    const t = new InteractionTargets({ nodes: [reeds, stones], content, nodeDefs });
    expect(name(t, -0.3)).toBe('Loose stones');
    // Straight between them: still the stones, held.
    expect(name(t, 0)).toBe('Loose stones');
    // Well round toward the reeds: the reeds.
    expect(name(t, 0.5)).toBe('Dry reeds');
  });
});
