import { Group, Mesh, MeshStandardMaterial } from 'three';
import { paintedTexture } from '../kit/canvas';
import { prism, type PrismFace } from '../kit/geometry';
import { noise3, seeded } from '../kit/noise';
import { defineItemModel, surfaceRefs } from '../model';

/**
 * Split firewood: two quarters of a split log, with scanned bark (Poly Haven "Bark Brown 02") on
 * the outside, scanned rough wood (Poly Haven "Rough Wood") on the split faces and painted end
 * grain.
 */

const R = 0.075;
const LENGTH = 0.32;

/** End grain: growth rings, a dark bark band and drying checks, weathered grey-brown. */
function endGrain(seed: number) {
  return paintedTexture(512, (ctx, s) => {
    const rnd = seeded(seed);
    const c = s / 2;
    // UVs map the log's radius to 0.45 of the texture (`endSize` below).
    const rr = s * 0.45;
    ctx.fillStyle = '#4a3a2c';
    ctx.fillRect(0, 0, s, s);
    const g = ctx.createRadialGradient(c, c, 0, c, c, rr);
    g.addColorStop(0, '#b49a78');
    g.addColorStop(0.7, '#a58a68');
    g.addColorStop(0.9, '#8c7356');
    g.addColorStop(0.94, '#5a4433');
    g.addColorStop(1, '#3a2c22');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(c, c, rr, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 1.4;
    for (let r = 6; r < rr * 0.92; r += 4 + rnd() * 6) {
      ctx.strokeStyle = `rgba(70, 50, 34, ${0.25 + rnd() * 0.3})`;
      ctx.beginPath();
      for (let k = 0; k <= 96; k++) {
        const a = (k / 96) * Math.PI * 2;
        const w = r * (1 + 0.03 * noise3(Math.cos(a) * 2, Math.sin(a) * 2, r * 0.05, seed));
        const x = c + Math.cos(a) * w;
        const y = c + Math.sin(a) * w;
        if (k === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(30, 20, 14, 0.8)';
    ctx.lineWidth = 2;
    for (let k = 0; k < 5; k++) {
      const a = rnd() * Math.PI * 2;
      const from = rr * (0.1 + rnd() * 0.3);
      const to = rr * (0.6 + rnd() * 0.3);
      ctx.beginPath();
      ctx.moveTo(c + Math.cos(a) * from, c + Math.sin(a) * from);
      ctx.lineTo(c + Math.cos(a + 0.03) * to, c + Math.sin(a + 0.03) * to);
      ctx.stroke();
    }
  });
}

function piece(span: number, seed: number, materials: MeshStandardMaterial[]) {
  const a0 = -span / 2;
  const a1 = span / 2;
  const apex: [number, number] = [R * 0.08, 0];
  const steps = 10;
  const line = (from: [number, number], to: [number, number]) =>
    Array.from({ length: steps + 1 }, (_, i) => {
      const t = i / steps;
      return [from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t] as [number, number];
    });
  const arc = Array.from({ length: 25 }, (_, i) => {
    const a = a0 + ((a1 - a0) * i) / 24;
    return [R * Math.cos(a), R * Math.sin(a)] as [number, number];
  });
  const first = arc[0] as [number, number];
  const last = arc[arc.length - 1] as [number, number];
  const sides: PrismFace[] = [
    { material: 0, points: line(apex, first) },
    { material: 1, points: arc },
    { material: 0, points: line(last, apex) },
  ];
  const geometry = prism({
    sides,
    length: LENGTH,
    rings: 48,
    endMaterial: 2,
    endSize: (2 * R) / 0.9,
    uvScale: 0.25,
    shape: (x, y, z, side) => {
      const r = Math.hypot(x, y);
      const a = Math.atan2(y, x);
      const ends = Math.abs(z) > LENGTH / 2 - 1e-6;
      if (side === 1) {
        // Bark: lumpy, the ends slightly broken back.
        const k =
          1 + 0.03 * noise3(a * 6, z * 14, 0, seed) + 0.015 * noise3(a * 20, z * 60, 1, seed);
        return [x * k, y * k, z];
      }
      // Split faces: long torn grain ridges, deeper toward the middle of the face.
      const depth = Math.min(1, r / (R * 0.3)) * Math.min(1, (R - r) / (R * 0.15) + 0.2);
      const d =
        0.004 * depth * noise3(r * 90, z * 7, side, seed) +
        0.0015 * noise3(r * 300, z * 30, side, seed);
      const nx = -Math.sin(a);
      const ny = Math.cos(a);
      return [x + nx * d, y + ny * d, ends ? z : z + 0.006 * noise3(r * 40, side, 2, seed)];
    },
  });
  return new Mesh(geometry, materials);
}

export default defineItemModel({
  asset: 'models/items/wood',
  uses: [...surfaceRefs('split-wood'), ...surfaceRefs('bark')],
  async build(kit) {
    const split = await kit.surface('split-wood', {
      repeat: [1, 1],
      color: 0xd2b28c,
      normalScale: 1.5,
    });
    const bark = await kit.surface('bark', {
      repeat: [1.2, 1.2],
      color: 0xb0a69a,
      normalScale: 1.6,
    });
    const root = new Group();
    const a = piece(1.75, 3, [
      split,
      bark,
      new MeshStandardMaterial({ map: endGrain(3), roughness: 0.95 }),
    ]);
    a.rotation.set(0, 0, 0.35);
    const b = piece(1.5, 9, [
      split,
      bark,
      new MeshStandardMaterial({ map: endGrain(9), roughness: 0.95 }),
    ]);
    b.position.set(0.03, R * 1.05, -0.05);
    b.rotation.set(0.12, 0.25, 2.2);
    root.add(a, b);
    return root;
  },
  icon: { yaw: -38, pitch: 28, roll: 8 },
});
