import { ResourceNodeType } from '@fch/content';
import type { ResourceNodeSite } from '@fch/worldgen';
import { describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import { InteractionTargets } from '../src/scenes/gathering/interaction-targets';

/**
 * #397, the supervisor's CHECK 3: with the guide asking for fiber, and dry reeds and loose stones
 * side by side in reach, which one does Use take? The answer, pinned here: the one the player
 * faces. The pick scores what is in reach by how squarely it is faced (then how near), and keeps
 * the current target unless another is clearly better aimed at (`SWITCH_MARGIN`). Only when nothing
 * is faced does the guide's mark count (#397 point 2): a node in reach can be worked facing any
 * way, and the marked one comes first.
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

describe('a node in reach, not faced (#397 point 2: the authority works it facing any way)', () => {
  const at = (yaw: number, marked?: { x: number; z: number; radius: number }[]) => ({
    ...look(yaw),
    ...(marked ? { marked } : {}),
  });

  it('what is faced wins: stones faced at 1.5 m beat reeds behind at 0.8 m', () => {
    const faced = site(0, 'resource-node.loose-stones', 0, -1.5);
    const behind = site(1, 'resource-node.dry-reeds', 0, 0.8);
    const t = new InteractionTargets({ nodes: [faced, behind], content, nodeDefs });
    expect(t.pick(at(0))?.name).toBe('Loose stones');
    // Even with the guide marking the reeds behind.
    const guided = new InteractionTargets({ nodes: [faced, behind], content, nodeDefs });
    expect(guided.pick(at(0, [{ x: 0, z: 0.8, radius: 0.5 }]))?.name).toBe('Loose stones');
  });

  it("nothing faced: the guide's marked node behind, before a nearer one", () => {
    const reedsBehind = site(0, 'resource-node.dry-reeds', 0.5, 1.2);
    const stonesBehind = site(1, 'resource-node.loose-stones', -0.4, 0.7);
    const t = new InteractionTargets({ nodes: [reedsBehind, stonesBehind], content, nodeDefs });
    expect(t.pick(at(0, [{ x: 0.5, z: 1.2, radius: 0.5 }]))?.name).toBe('Dry reeds');
    // Unmarked (or in a fight, where the scene passes no marks): the nearer one, still offered.
    const plain = new InteractionTargets({ nodes: [reedsBehind, stonesBehind], content, nodeDefs });
    expect(plain.pick(at(0))?.name).toBe('Loose stones');
  });

  it('out of reach behind is never offered', () => {
    const far = site(0, 'resource-node.dry-reeds', 0, 2.6);
    const t = new InteractionTargets({ nodes: [far], content, nodeDefs });
    expect(t.pick(at(0, [{ x: 0, z: 2.6, radius: 0.5 }]))).toBeNull();
  });
});
