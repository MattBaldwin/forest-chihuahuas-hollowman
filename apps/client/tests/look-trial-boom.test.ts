import { Object3D } from 'three';
import { expect, it } from 'vitest';
import { ABOVE, boomOver, boomPast, CLEAR, NEAREST } from '../src/scenes/look-trial/boom';
import { grove } from '../src/scenes/look-trial/grove';
import { drawnHeight } from '../src/scenes/look-trial/ground';
import { Stalker } from '../src/scenes/look-trial/stalker';

const trunks = grove().map((t) => ({ x: t.x, z: t.z, r: 0.45 * t.size }));
const LONG = 4.8;

it('brings the camera in before a trunk comes between it and the player, and out after', () => {
  let [held, crossed, most] = [0, 0, 0];
  for (const t of trunks.filter((t) => Math.hypot(t.x, t.z + 25) < 34))
    for (const off of [1.6, 2.4, 3.4]) {
      const [x, z] = [t.x + off * Math.sin(t.x), t.z + off * Math.cos(t.x)];
      if (trunks.some((o) => Math.hypot(o.x - x, o.z - z) < o.r + NEAREST + CLEAR)) continue;
      let last: number | null = null;
      for (let a = 0; a <= 360; a++) {
        const [dx, dz] = [Math.sin((a * Math.PI) / 180), Math.cos((a * Math.PI) / 180)];
        const boom = boomPast(trunks, x, z, dx, dz, LONG);
        for (const o of trunks) {
          const along = Math.min(boom, Math.max(0, (o.x - x) * dx + (o.z - z) * dz));
          if (Math.hypot(o.x - x - dx * along, o.z - z - dz * along) < o.r) crossed++;
        }
        if (boom < LONG) held++;
        if (last !== null) most = Math.max(most, Math.abs(boom - last));
        last = boom;
      }
    }
  expect(held).toBeGreaterThan(1000);
  expect(crossed).toBe(0);
  // Metres for one degree of turning.
  expect(most).toBeLessThan(0.25);
});

it('moves the one who waits only while nobody looks', () => {
  const body = new Object3D();
  const [night, day] = [
    { x: 0, z: -10 },
    { x: 2, z: -30 },
  ];
  const one = new Stalker(body, night, day);
  const north = { x: 0, z: -1 };
  const south = { x: 0, z: 1 };
  one.update(1, { x: 0, z: 0 }, north);
  expect(body.position.z).toBe(-30);
  // Dusk falls while it is in view: it stays. Look away, and it is nearer.
  for (let d = 1; d > 0; d -= 0.05) one.update(d, { x: 0, z: 0 }, north);
  expect(body.position.z).toBe(-30);
  one.update(0, { x: 0, z: 0 }, south);
  expect(body.position.z).toBe(-10);
  // By day whoever walks up to it finds it gone, but never sees it go.
  one.update(1, { x: 0, z: 0 }, north);
  one.update(1, { x: 0, z: -22 }, north);
  expect(body.visible).toBe(true);
  one.update(1, { x: 0, z: -22 }, south);
  expect(body.visible).toBe(false);
});

it('looking up, keeps the camera above the drawn ground, and moves it evenly', () => {
  let held = 0;
  for (let x = -14; x <= 16; x += 5)
    for (let z = -60; z <= 12; z += 6) {
      const from = [x, drawnHeight(x, z) + 1.6, z] as const;
      for (const yaw of [0, 1.6, 3.1, 4.7]) {
        let last: number | null = null;
        for (let up = -60; up <= 80; up++) {
          const pitch = (up * Math.PI) / 180;
          const flat = Math.cos(pitch);
          const back = [Math.sin(yaw) * flat, -Math.sin(pitch), Math.cos(yaw) * flat] as const;
          const boom = boomOver(drawnHeight, from, back, LONG);
          const [ex, ey, ez] = from.map((v, i) => v + back[i]! * boom) as [number, number, number];
          if (boom > NEAREST) expect(ey - drawnHeight(ex, ez)).toBeGreaterThan(ABOVE - 0.12);
          if (boom < LONG) held++;
          if (last !== null) expect(Math.abs(boom - last)).toBeLessThan(0.5);
          last = boom;
        }
      }
    }
  expect(held).toBeGreaterThan(1000);
});
