import { addComponents, addEntity, createWorld } from 'bitecs';
import { describe, expect, it } from 'vitest';
import { createComponents } from '../src/components';
import { createObservation, DEFAULT_OBSERVATION } from '../src/observation/observation';

/**
 * Who leaves may go once all of them is out of view (#400): a body whose middle is behind the edge
 * of something still shows its side.
 */

/** A player at the origin looking north, a body 20 m out at `x`, and a wall east of `edge`. */
function seen(x: number, edge: number) {
  const world = createWorld();
  const c = createComponents();
  const player = addEntity(world);
  addComponents(world, player, [c.Player, c.Transform, c.Look]);
  c.Player.connected[player] = true;
  const body = addEntity(world);
  addComponents(world, body, [c.Transform, c.Hitbox]);
  for (const [eid, at, z] of [
    [player, 0, 0],
    [body, x, -20],
  ] as const) {
    c.Transform.x[eid] = at;
    c.Transform.y[eid] = 0;
    c.Transform.z[eid] = z;
    c.Transform.yaw[eid] = 0;
  }
  c.Hitbox.radius[body] = 0.35;
  c.Hitbox.height[body] = 1.8;
  const o = createObservation({
    world,
    c,
    config: DEFAULT_OBSERVATION,
    // Endless eastwards, a metre before the body.
    clear: (ax, _ay, az, bx, _by, bz) => ax + ((bx - ax) * (-19 - az)) / (bz - az) < edge,
    lightAt: () => 0,
  });
  return { middle: o.pointObserved({ x, y: 1, z: -20 }), body: o.bodyObserved(body) };
}

describe('a body in view (#400)', () => {
  it('is in view in the open, in the dark as well', () => {
    expect(seen(0, 5)).toEqual({ middle: true, body: true });
  });
  it('still is with its middle behind something and its side out', () => {
    expect(seen(0.1, -0.1)).toEqual({ middle: false, body: true });
  });
  it('is not with all of it behind', () => {
    expect(seen(1.5, -0.1)).toEqual({ middle: false, body: false });
  });
});
