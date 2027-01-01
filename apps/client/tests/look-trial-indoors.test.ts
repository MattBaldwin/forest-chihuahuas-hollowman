import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { ThirdPersonCamera } from '../src/camera/third-person-camera';
import { GroundCollider } from '../src/scenes/look-trial/boom';
import { CABIN, underRoof } from '../src/scenes/look-trial/building';
import { Indoors } from '../src/scenes/look-trial/indoors';

const STEP = 1 / 60;
const SHAPES = { upright: 390 / 844, sideways: 844 / 390 };
const AT = { x: 3, y: 0.4, z: -7, yaw: 1.1 };
const [C, S] = [Math.cos(AT.yaw), Math.sin(AT.yaw)];
const out = (u: number, v: number) => [AT.x + u * C + v * S, AT.z - u * S + v * C] as const;
type Frame = readonly [u: number, v: number, yaw: number, pitch: number];

/** Where the camera is at every frame, in the building's own axes. */
function follow(frames: readonly Frame[], aspect: number) {
  let now = 0;
  const camera = new ThirdPersonCamera();
  camera.setAspect(aspect);
  const inside = new Indoors(CABIN, AT);
  camera.setCollider(
    new GroundCollider(
      null,
      () => AT.y,
      () => now,
      [],
      [inside],
    ),
  );
  const step = ([u, v, yaw, pitch]: Frame) => {
    now += STEP;
    const [x, z] = out(u, v);
    const y = AT.y + CABIN.floor;
    const p = new Vector3().copy(
      camera.update({ focus: { x, y, z }, yaw: yaw + AT.yaw, pitch, aiming: false, side: 1 }, STEP),
    );
    const [dx, dz] = [p.x - AT.x, p.z - AT.z];
    const at = { u: dx * C - dz * S, v: dx * S + dz * C, y: p.y - AT.y };
    return { ...at, away: Math.hypot(p.x - x, p.y - y - 1.4, p.z - z) };
  };
  for (let i = 0; i < 60; i++) step(frames[0]!);
  return frames.map(step);
}

/** All the way round within 4 s, a thumb's stroke that starts gently. */
const turned = (i: number) => ((i < 20 ? (i * i) / 40 : i - 10) / 115) * Math.PI;

describe.each(Object.entries(SHAPES))('the camera in a building, %s (#485)', (_, aspect) => {
  it('stays in the room with whoever turns round in it', () => {
    for (const r of CABIN.rooms)
      for (const [a, b] of [
        [0, 0],
        [0.8, 0.8],
        [-0.8, 0.8],
        [0.8, -0.8],
        [-0.8, -0.8],
      ] as const)
        for (const pitch of [0, -0.35, 0.3]) {
          const [u, v] = [r.x + a * (r.hx - 0.5), r.z + b * (r.hz - 0.5)];
          const turn = follow(
            Array.from({ length: 240 }, (_, i) => [u, v, turned(i), pitch] as const),
            aspect,
          );
          // Until it is in, it may still stand in the doorway they came by.
          const since = turn.findIndex(
            (c) => Math.abs(c.v - r.z) < r.hz - 0.2 && Math.abs(c.u - r.x) < r.hx - 0.2,
          );
          expect(since).toBeLessThan(60);
          for (const [i, c] of turn.entries()) {
            if (i < since) continue;
            const note = `${r.id} ${a} ${b} ${pitch} at ${i}`;
            expect(Math.abs(c.u - r.x), note).toBeLessThan(r.hx - 0.07);
            expect(Math.abs(c.v - r.z), note).toBeLessThan(r.hz - 0.07);
            expect(c.y, note).toBeLessThan(underRoof(CABIN, c.v) - 0.1);
            // In as quickly as the wall comes up behind them, out again at leisure.
            const more = i ? c.away - turn[i - 1]!.away : 0;
            expect(more, note).toBeLessThan(0.06);
            expect(-more, note).toBeLessThan(0.3);
          }
        }
  });

  it('comes in at the door after them, and never in one jump', () => {
    const door = CABIN.doorways.find((d) => d.rooms[1] === null)!;
    const way = follow(
      Array.from(
        { length: 200 },
        (_, i) => [door.x, Math.max(-2, door.z + 4 - i * 3.6 * STEP), 0, 0] as const,
      ),
      aspect,
    );
    for (let i = 1; i < way.length; i++)
      expect(Math.abs(way[i]!.away - way[i - 1]!.away), `at ${i}`).toBeLessThan(0.27);
    expect(way.at(-1)!.v).toBeLessThan(door.z);
  });
});
