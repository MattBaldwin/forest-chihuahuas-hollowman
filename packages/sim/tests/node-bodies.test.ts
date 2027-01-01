import { ResourceNodeType, loadGameContent } from '@fch/content';
import { INPUT_BUTTON, type InputCommand } from '@fch/protocol';
import type { ResourceNodeSite } from '@fch/worldgen';
import { describe, expect, it } from 'vitest';
import { nodeBody } from '../src/gathering/node-bodies';
import { FLAT_GROUND } from '../src/physics/static-world';
import { Predictor } from '../src/prediction';
import { createSim } from '../src/sim';

const CONTENT = loadGameContent();
const defs = CONTENT.all(ResourceNodeType);
const solid = defs.filter((d) => d.body);

/** One node 3 m ahead of the first player, who stands at (2, 0) and looks down -Z. */
const site = (node: string, size: number, yaw = 0): ResourceNodeSite => ({
  id: 0,
  node,
  ring: 1,
  x: 2,
  y: 0,
  z: -3,
  yaw,
  size,
});
const ahead = (seq: number, moveY = 1, buttons = 0): InputCommand => ({
  seq,
  tick: seq,
  moveX: 0,
  moveY,
  yaw: 0,
  pitch: 0,
  buttons,
});

function game(node: ResourceNodeSite) {
  const sim = createSim({ seed: 'bodies', mode: 'SINGLE_PLAYER', resourceNodes: [node] });
  sim.addPlayer('ann', { displayName: 'Ann' });
  let seq = 0;
  /** The highest the feet got on the way. */
  const walk = (ticks: number, moveY = 1, buttons = 0): number => {
    let high = 0;
    for (let i = 0; i < ticks; i++) {
      sim.applyInput('ann', ahead(++seq, moveY, buttons));
      sim.tickOnce();
      high = Math.max(high, sim.getPlayerMotion('ann')!.y);
    }
    return high;
  };
  return { sim, walk, me: () => sim.getPlayerMotion('ann')! };
}

describe('the bodies of things to gather (#483)', () => {
  it('has reeds and loose stones under the feet, not in their way', () => {
    for (const d of defs)
      if (d.form === 'FIBER_PATCH' || d.form === 'STONE_PILE')
        expect(nodeBody(d, site(d.id, d.size[1])), d.id).toBeNull();
  });

  /** About the knee: what is higher is not walked over, but a jump gets them onto it. */
  const KNEE = 0.5;

  it('walks over every one of them, feet on top, unless it is higher than the knee', () => {
    expect(solid.length).toBeGreaterThan(2);
    let jumps = 0;
    for (const d of solid)
      for (const size of [d.size[0], (d.size[0] + d.size[1]) / 2, d.size[1]])
        for (const yaw of [0, 0.5, 1, Math.PI / 2, 2.4]) {
          const g = game(site(d.id, size, yaw));
          const { shape, length, height } = d.body!;
          const what = `${d.id} ${size} at ${yaw}`;
          const endOn = shape === 'LOG' && yaw === Math.PI / 2;
          const high = g.walk(50);
          if (endOn || height * size > KNEE) {
            // A hand's breadth off the wood at most, then up with a jump.
            jumps++;
            if (endOn) {
              const gap = g.me().z - 0.35 - (-3 + (length * size) / 2);
              expect(gap, what).toBeGreaterThan(-0.01);
              expect(gap, what).toBeLessThan(0.1);
            }
            const top = g.walk(12, 1, INPUT_BUTTON.JUMP);
            expect(top, what).toBeGreaterThan(height * size);
            g.walk(endOn ? 4 : 40);
            if (endOn) expect(g.me().y, what).toBeGreaterThan(height * size * 0.8);
            else expect(g.me().z, what).toBeLessThan(-4);
          } else {
            expect(g.me().z, what).toBeLessThan(-4);
            expect(high, what).toBeGreaterThan(height * size * 0.6);
            expect(high, what).toBeLessThan(height * size + 0.1);
          }
          g.sim.dispose();
        }
    expect(jumps).toBeGreaterThan(0);
  });

  it('is gone with a spent node and back when it has grown back', () => {
    const d = solid.find((s) => !s.tool?.required && s.respawn)!;
    const g = game(site(d.id, d.size[1]));
    const before = g.sim.physics.staticEpoch;
    g.walk(12);
    g.walk(5, 0);
    for (let i = 0; i < d.uses; i++) {
      g.sim.handleIntent('ann', {
        type: 'BEGIN_INTERACTION',
        target: { kind: 'RESOURCE_NODE', id: 0 },
      });
      for (let t = 0; t < d.gatherSeconds * 20 + 2; t++) g.sim.tickOnce();
    }
    expect(g.sim.getResourceNode(0)!.remaining).toBe(0);
    expect(g.sim.physics.staticEpoch).toBe(before + 1);
    // Right through where it was, and they stop in the middle of it.
    expect(g.walk(6)).toBeLessThan(0.06);
    while (g.me().z > -2.9) g.walk(1);
    g.walk(5, 0);
    for (let t = 0; t < d.respawn!.seconds * 20; t++) g.sim.tickOnce();
    expect(g.sim.getResourceNode(0)!.remaining).toBe(d.uses);
    expect(g.sim.physics.staticEpoch).toBe(before + 2);
    // It grew back under their feet: it does not hold them.
    g.walk(40);
    expect(g.me().z).toBeLessThan(-5);
    g.sim.dispose();
  });

  it('is the same for the prediction, which is told what is used up', () => {
    const d = solid[0]!;
    const node = site(d.id, d.size[1], 0.4);
    const g = game(node);
    const start = g.me();
    const predictor = new Predictor({ staticWorld: FLAT_GROUND, resourceNodes: [node] }, start);
    for (let seq = 1; seq <= 45; seq++) {
      const p = predictor.predict(ahead(seq));
      g.sim.applyInput('ann', ahead(seq));
      g.sim.tickOnce();
      const me = g.me();
      expect([p.x, p.y, p.z], `input ${seq}`).toEqual([me.x, me.y, me.z]);
    }
    predictor.setSpentNodes(new Set([0]));
    predictor.reconcile(start, 45, [], true);
    let high = 0;
    for (let seq = 46; seq < 90; seq++) high = Math.max(high, predictor.predict(ahead(seq)).y);
    expect(high).toBeLessThan(0.06);
    predictor.dispose();
    g.sim.dispose();
  });
});
