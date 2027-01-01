import { beforeAll, describe, expect, it } from 'vitest';
import { PhysicsWorld } from '../src/physics/physics-world';
import { initPhysics } from '../src/physics/rapier';

const TICK = 0.05;
const RUN = 6.4;
const N = 9;
const SIZE = 24;
/** Ground that climbs by `tilt` metres a metre along x, with a round post a metre high in the middle. */
function slope(tilt: number): PhysicsWorld {
  const world = new PhysicsWorld(TICK);
  const heights = new Float32Array(N * N);
  const spacing = SIZE / (N - 1);
  for (let iz = 0; iz < N; iz++)
    for (let ix = 0; ix < N; ix++) heights[iz * N + ix] = (ix * spacing - SIZE / 2) * tilt;
  world.addHeightfield({
    rows: N - 1,
    cols: N - 1,
    cellSize: spacing,
    centerX: 0,
    centerZ: 0,
    heights,
  });
  world.addPrimitives([
    { shape: { type: 'CYLINDER', halfHeight: 1, radius: 0.9 }, position: { x: 0, y: 0, z: 0 } },
  ]);
  world.step();
  return world;
}

/** Three seconds of pushing one way, in degrees, from 1.27 m off the post's middle. */
function push(world: PhysicsWorld, from: number, way: number) {
  const rad = Math.PI / 180;
  const at = { x: 1.27 * Math.cos(from * rad), z: 1.27 * Math.sin(from * rad) };
  const feet = { ...at, y: world.groundHeightAt(at.x, at.z)! + 0.02 };
  if (world.hasCharacter(1)) world.setCharacterPosition(1, feet);
  else world.addCharacter(1, feet);
  world.step();
  const path = [];
  let [vy, grounded] = [0, true];
  for (let i = 0; i < 60; i++) {
    vy = grounded ? -1 : vy - 1;
    const by = { x: Math.cos(way * rad) * RUN * TICK, z: Math.sin(way * rad) * RUN * TICK };
    const got = world.moveCharacter(1, { ...by, y: vy * TICK }, grounded);
    world.step();
    grounded = got.grounded;
    path.push(got);
  }
  return path;
}

describe('sliding along what stands in the way (#483)', () => {
  beforeAll(() => initPhysics());

  it.each([0, 0.02, 0.05, 0.1])('gets round a post on ground that climbs by %s', (tilt) => {
    const world = slope(tilt);
    const stuck: string[] = [];
    for (let from = 0; from < 360; from += 15)
      // Slantwise against it: 15 to 75 degrees off straight at its middle, either way.
      for (const off of [-75, -60, -45, -30, -15, 15, 30, 45, 60, 75]) {
        const end = push(world, from, from + 180 + off).at(-1)!;
        if (Math.hypot(end.x, end.z) < 4) stuck.push(`from ${from}, ${off} off`);
      }
    expect(stuck).toEqual([]);
  });
});
