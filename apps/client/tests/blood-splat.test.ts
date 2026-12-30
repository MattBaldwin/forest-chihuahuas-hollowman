import { Color, type DataTexture } from 'three';
import { describe, expect, it } from 'vitest';
import {
  BLOOD_SHAPES,
  bloodTexture,
  type BloodShape,
  groundBloodLit,
  groundBloodMaterial,
  POOL_REACH,
  shapeCell,
} from '../src/combat-fx/ground-blood';

/*
 * Blood on the ground (#310). Two rounds of it failed: a cut-out with an arm thrown out of it, then
 * an airbrushed patch; violet by the moon, black in the shade, pink in a torch's beam.
 */

const texture: DataTexture = bloodTexture();
const { data, width } = texture.image as { data: Uint8Array; width: number };
const size = width / 2;

/** A shape's texel: how far inside the edge (0.5 on it). */
const inside = (shape: BloodShape) => {
  const [u, v] = shapeCell(shape);
  return (x: number, y: number) =>
    data[((v * width + y) * width + u * width + x) * 4 + 3]! / 255 > 0.5;
};

/** The separate marks of a shape: how many texels each covers, and how long against its width. */
function marks(shape: BloodShape) {
  const on = inside(shape);
  const seen = new Uint8Array(size * size);
  const out: { area: number; tall: number; wide: number }[] = [];
  for (let start = 0; start < size * size; start++) {
    if (seen[start] || !on(start % size, Math.floor(start / size))) continue;
    const stack = [start];
    seen[start] = 1;
    let area = 0;
    let [x0, x1, y0, y1] = [size, 0, size, 0];
    while (stack.length > 0) {
      const i = stack.pop()!;
      const x = i % size;
      const y = Math.floor(i / size);
      area++;
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
      for (const [nx, ny] of [
        [x + 1, y],
        [x - 1, y],
        [x, y + 1],
        [x, y - 1],
      ] as const) {
        const n = ny * size + nx;
        if (nx < 0 || ny < 0 || nx >= size || ny >= size || seen[n] || !on(nx, ny)) continue;
        seen[n] = 1;
        stack.push(n);
      }
    }
    out.push({ area, tall: y1 - y0 + 1, wide: x1 - x0 + 1 });
  }
  return out.sort((a, b) => b.area - a.area);
}

/** The pool's reach along 180 ways from the middle, of its quad's side. */
const reach = Array.from({ length: 180 }, (_, i) => {
  const a = (i / 180) * Math.PI * 2;
  const on = inside('POOL');
  for (let r = size / 2 - 1; r > 0; r--)
    if (on(Math.floor(size / 2 + Math.cos(a) * r), Math.floor(size / 2 + Math.sin(a) * r)))
      return r / size;
  return 0;
});
const mean = (of: number[]) => of.reduce((a, b) => a + b) / of.length;

describe('the shapes of blood on the ground', () => {
  it('a pool is one piece, lobed, with no arm thrown out of it, and fills its quad', () => {
    const [pool, ...rest] = marks('POOL');
    expect(pool!.area / rest.reduce((n, m) => n + m.area, 1)).toBeGreaterThan(50);
    const even = mean(reach);
    expect(even).toBeGreaterThan(POOL_REACH * 0.9);
    expect(Math.max(...reach) / even, 'no arm').toBeLessThan(1.35);
    const spread = Math.sqrt(mean(reach.map((r) => (r - even) ** 2))) / even;
    expect(spread, 'not round').toBeGreaterThan(0.05);
  });

  it('drops are many and of strongly varied sizes', () => {
    for (const shape of ['DROPS', 'SPLASH'] as const) {
      const found = marks(shape);
      expect(found.length, shape).toBeGreaterThan(12);
      const across = found.map((m) => Math.sqrt(m.area));
      expect(across[0]! / across.at(-1)!, shape).toBeGreaterThan(6);
    }
  });

  it('streaks run along the blow', () => {
    const long = marks('STREAKS').filter((m) => m.tall > 3 * m.wide);
    expect(long.length).toBeGreaterThanOrEqual(3);
  });

  it('the pool ends by its own outline all round, not where its quarter does', () => {
    // (Held off the border it would run along it: a straight side.)
    const on = inside('POOL');
    for (let i = 0; i < size; i++) {
      const near = Math.round(size * 0.035);
      expect(on(i, near) || on(near, i) || on(i, size - 1 - near) || on(size - 1 - near, i)).toBe(
        false,
      );
    }
  });

  it('every shape ends inside its own quarter of the texture', () => {
    for (const shape of BLOOD_SHAPES) {
      const on = inside(shape);
      for (let i = 0; i < size; i++)
        expect(on(i, 0) || on(0, i) || on(i, size - 1) || on(size - 1, i), shape).toBe(false);
    }
  });
});

describe('the colour of blood on the ground', () => {
  const blood = new Color('#6e0d0d').multiplyScalar(0.8);
  const LIGHTS = {
    day: new Color(2.4, 2.2, 1.9),
    shade: new Color(0.25, 0.3, 0.38),
    moon: new Color(0.12, 0.2, 0.38),
    beam: new Color(12, 11, 9),
    fire: new Color(5, 2, 0.5),
  };

  it('is the same red in every light', () => {
    for (const [name, light] of Object.entries(LIGHTS)) {
      const lit = groundBloodLit(blood, light);
      expect(lit.g / lit.r, name).toBeCloseTo(blood.g / blood.r, 5);
      expect(lit.b / lit.r, name).toBeCloseTo(blood.b / blood.r, 5);
    }
  });

  it('is brighter in more light, never lit up by a torch, and never black by the moon', () => {
    const red = (name: keyof typeof LIGHTS) => groundBloodLit(blood, LIGHTS[name]).r;
    expect(red('shade')).toBeLessThan(red('day'));
    expect(red('moon')).toBeLessThan(red('day'));
    expect(red('beam')).toBeLessThan(red('day') * 2);
    // By the moon it still gives back more red than the green and blue ground beside it.
    const ground = new Color(0.03, 0.05, 0.025).multiply(LIGHTS.moon);
    expect(red('moon')).toBeGreaterThan(ground.r * 2);
  });

  it('finds every place it changes in the shader of the installed three', async () => {
    const { ShaderLib } = await import('three');
    const shader = {
      vertexShader: ShaderLib.standard.vertexShader,
      fragmentShader: ShaderLib.standard.fragmentShader,
    };
    const m = groundBloodMaterial(texture);
    m.onBeforeCompile(shader as never, null as never);
    for (const part of ['attribute vec2 bloodCell', 'vMapUv = bloodCell', 'vBloodAt = '])
      expect(shader.vertexShader).toContain(part);
    for (const part of ['float bloodNoise', 'vec4 blot', 'vec3 wet', 'float bloodLight'])
      expect(shader.fragmentShader).toContain(part);
    expect(shader.fragmentShader).not.toContain('#include <color_fragment>');
  });
});
