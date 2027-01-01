import { expect, it } from 'vitest';
import { generateWorld, stampWorld, type WorldStamp } from '../src';
import { FIXTURE_ZONES } from './fixture-zones';

it('puts a model up straight, or tipped the way its top points', () => {
  const world = generateWorld({ seed: 'leaning', zones: FIXTURE_ZONES, cellSize: 50 });
  const { cellSize } = world.heightmap;
  const stamp: WorldStamp = {
    ground: { x0: 0, z0: 0, cols: 2, rows: 2, cellSize, heights: [0, 0, 0, 0] },
    blend: 0,
    posts: [],
    boxes: [],
    // A metre up, and a metre along its own x.
    models: [[[0, 1, 0, 1, 0, 0]]],
    placed: [
      [0, 1, 1, Math.PI / 2, 1],
      [0, 2, 2, Math.PI / 2, 1, 0.6, 0],
    ],
    nodes: [],
    sites: [],
  };
  const [straight, tipped] = stampWorld(world, stamp).solids!.slice(-2);
  const turn = (
    { rotation: q = { x: 0, y: 0, z: 0, w: 1 } }: NonNullable<typeof straight>,
    [x, y, z]: [number, number, number],
  ) => {
    const t = [2 * (q.y * z - q.z * y), 2 * (q.z * x - q.x * z), 2 * (q.x * y - q.y * x)] as const;
    return [
      x + q.w * t[0] + q.y * t[2] - q.z * t[1],
      y + q.w * t[1] + q.z * t[0] - q.x * t[2],
      z + q.w * t[2] + q.x * t[1] - q.y * t[0],
    ];
  };
  const close = (a: number[], b: number[]) =>
    a.forEach((v, i) => expect(v, `${a.join()} for ${b.join()}`).toBeCloseTo(b[i]!, 3));
  close(turn(straight!, [0, 1, 0]), [0, 1, 0]);
  close(turn(straight!, [1, 0, 0]), [0, 0, -1]);
  close(turn(tipped!, [0, 1, 0]), [0.6, 0.8, 0]);
  close(turn(tipped!, [1, 0, 0]), [0, 0, -1]);
});
