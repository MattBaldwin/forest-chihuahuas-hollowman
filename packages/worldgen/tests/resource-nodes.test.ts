import { createRng } from '@fch/shared';
import { describe, expect, it } from 'vitest';
import {
  NODE_CLEARING_MARGIN,
  scatterResourceNodes,
  type NodeScatterContext,
  type ResourceNodeSpec,
  type ZoneSpec,
} from '../src';

/** Two flat rings (100 m and 200 m) with a stream band, a steep patch, a trail, a site and a rock. */
const zones = [
  { id: 'zone.inner', ring: 1, innerRadius: 0, outerRadius: 100 },
  { id: 'zone.outer', ring: 2, innerRadius: 100, outerRadius: 200 },
] as unknown as ZoneSpec[];

function context(): NodeScatterContext {
  return {
    ground: {
      heightAt: (x) => x * 0.01,
      slopeAt: (x, z) => (x > 120 && z > 0 ? 1 : 0.01),
      ringAt: (x, z) => (Math.hypot(x, z) < 100 ? 1 : 2),
      waterAt: (x) => (x > -60 && x < -50 ? {} : null),
    },
    zones,
    extent: 200,
    campClearingRadius: 20,
    trailDistance: (_x, z) => Math.abs(z),
    trailHalfWidth: 1.5,
    sites: [{ x: 60, z: 60, radius: 15 }],
    obstacles: [{ x: -80, z: -80, radius: 6 }],
  };
}

const specs = [
  { id: 'resource-node.a', size: [1, 2], zones: [{ zone: 'zone.inner', weight: 4 }] },
  {
    id: 'resource-node.b',
    size: [1, 1],
    zones: [
      { zone: 'zone.inner', weight: 2 },
      { zone: 'zone.outer', weight: 6 },
    ],
  },
  { id: 'resource-node.c', size: [2, 3], zones: [{ zone: 'zone.outer', weight: 0 }] },
] as unknown as ResourceNodeSpec[];

describe('scatterResourceNodes', () => {
  const nodes = scatterResourceNodes(context(), specs, createRng('nodes'));

  it('is deterministic per seed', () => {
    expect(scatterResourceNodes(context(), specs, createRng('nodes'))).toEqual(nodes);
    expect(scatterResourceNodes(context(), specs, createRng('other'))).not.toEqual(nodes);
  });

  it('places each zone’s kinds by weight, densest where weights add up most', () => {
    const inner = nodes.filter((n) => n.ring === 1);
    const outer = nodes.filter((n) => n.ring === 2);
    expect(new Set(inner.map((n) => n.node))).toEqual(
      new Set(['resource-node.a', 'resource-node.b']),
    );
    expect(new Set(outer.map((n) => n.node))).toEqual(new Set(['resource-node.b']));
    const a = inner.filter((n) => n.node === 'resource-node.a').length;
    expect(a / inner.length).toBeGreaterThan(0.5);
    // ~6 per hectare in each ring; the inner ring loses its clearing.
    expect(inner.length).toBeGreaterThan(5);
    expect(outer.length).toBeGreaterThan(inner.length);
    expect(nodes.map((n) => n.id)).toEqual(nodes.map((_, i) => i));
  });

  it('keeps clear of the camp, water, steep ground, trails, sites and obstacles', () => {
    for (const n of nodes) {
      const half = n.size / 2;
      expect(Math.hypot(n.x, n.z)).toBeGreaterThanOrEqual(20 + NODE_CLEARING_MARGIN);
      expect(Math.hypot(n.x, n.z)).toBeLessThanOrEqual(200);
      expect(n.x > -60 && n.x < -50).toBe(false);
      expect(n.x > 120 && n.z > 0).toBe(false); // slope 1 > NODE_MAX_SLOPE
      expect(Math.abs(n.z)).toBeGreaterThan(1.5 + half);
      expect(Math.hypot(n.x - 60, n.z - 60)).toBeGreaterThan(15 + half);
      expect(Math.hypot(n.x + 80, n.z + 80)).toBeGreaterThan(6 + half);
      expect(n.y).toBeLessThanOrEqual(n.x * 0.01 + 1e-9);
    }
  });

  it('places nothing without weights', () => {
    expect(scatterResourceNodes(context(), [specs[2]!], createRng('none'))).toEqual([]);
    expect(scatterResourceNodes(context(), [], createRng('none'))).toEqual([]);
  });
});
