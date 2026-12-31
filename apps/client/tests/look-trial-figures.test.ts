import { readFileSync } from 'node:fs';
import {
  type BufferAttribute,
  type Color,
  type InstancedMesh,
  Matrix4,
  Mesh,
  type MeshBasicMaterial,
  PerspectiveCamera,
  ShaderLib,
  type SphereGeometry,
  Texture,
  Vector3,
} from 'three';
import { describe, expect, it, vi } from 'vitest';
import { readBody } from '../src/scenes/look-trial/body';
import { FigureSet } from '../src/scenes/look-trial/figures';
import { drawnHeight } from '../src/scenes/look-trial/ground';
import { paintedMaterial } from '../src/scenes/look-trial/painted';
import { CANVAS, chair } from '../src/scenes/look-trial/set';
import { Stride } from '../src/scenes/look-trial/stride';
import { rises } from './fixtures/eyes-at-dusk';

const DT = 1 / 30;
const ease = (t: number, a: number, b: number) => {
  const u = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return u * u * (3 - 2 * u);
};

/** Walks a figure over the trial's ground; says how far each planted foot is under it at worst (metres). */
function worstFoot(
  kind: 'standing' | 'guardian',
  size: number,
  from: { x: number; z: number; yaw: number },
  speed: number,
  length: number,
): { deepest: number; highest: number; planted: number } {
  const file = readFileSync(
    new URL(
      `../src/scenes/look-trial/${kind === 'guardian' ? 'guardian' : 'hollowed-standing'}.bin`,
      import.meta.url,
    ),
  );
  const { geometry, joints } = readBody(new Uint8Array(file).buffer);
  const body = new Mesh(geometry);
  const stride = new Stride(kind, body, geometry);
  const feet = kind === 'guardian' ? ['paw.l', 'paw.r', 'foot.l', 'foot.r'] : ['foot.l', 'foot.r'];
  const index = geometry.getAttribute('skinIndex');
  const weight = geometry.getAttribute('skinWeight');
  // The sole: skin that is wholly the foot's and lies on the ground as the figure was modelled.
  const soles = feet.map((name) => {
    const joint = joints.indexOf(name);
    const own: number[] = [];
    for (let i = 0; i < index.count; i++)
      if (
        index.getX(i) === joint &&
        weight.getX(i) > 0.9 &&
        geometry.getAttribute('position').getY(i) < 0.012
      )
        own.push(i);
    expect(own.length).toBeGreaterThan(3);
    return own;
  });
  let { x, z, yaw } = from;
  let strides = 0;
  let planted = 0;
  let deepest = 0;
  let highest = 0;
  for (let t = 0; t < 5; t += DT) {
    const v = speed * ease(t, 0.4, 0.8) * (1 - ease(t, 3.4, 3.9));
    yaw += 1.75 * ease(t, 1.8, 2.05) * (1 - ease(t, 2.6, 2.85)) * DT;
    x += Math.sin(yaw) * v * DT;
    z += Math.cos(yaw) * v * DT;
    if (v > 0.01 || (t > 3.8 && t < 4.4)) strides += Math.max(v / length, 2.1) * DT;
    const [s, c, own] = [Math.sin(yaw) * size, Math.cos(yaw) * size, drawnHeight(x, z)];
    const ground = (a: number, b: number) =>
      (drawnHeight(x + a * c + b * s, z - a * s + b * c) - own) / size;
    if (kind === 'guardian')
      stride.follow(strides, { x, z, yaw, size }, ground, {}, { passed: DT, watcher: 0.4 });
    else stride.pose(strides, ground);
    const at = body.geometry.getAttribute('position');
    stride.feet().forEach((foot, k) => {
      if (foot.y > 1e-4) return;
      planted++;
      const gaps = soles[k]!.map((i) => (at.getY(i) - ground(at.getX(i), at.getZ(i))) * size).sort(
        (a, b) => a - b,
      );
      deepest = Math.min(deepest, gaps[0]!);
      highest = Math.max(highest, gaps[0]!);
    });
  }
  return { deepest, highest, planted };
}

describe('look trial figures (#326)', () => {
  it.each([
    [1.5, -6.8, -0.55],
    [-1.5, -12, 0.4],
    [2.6, -9, -2.2],
    [0.3, -17, 1.2],
  ])('keeps a guardian’s planted paws on the drawn ground from (%d, %d)', (x, z, yaw) => {
    const { deepest, highest, planted } = worstFoot('guardian', 1.4, { x, z, yaw }, 1.15, 0.434);
    expect(planted).toBeGreaterThan(100);
    expect(deepest).toBeGreaterThan(-0.005);
    expect(highest).toBeLessThan(0.02);
  });

  it('leaves no slot between the seat and the back of the chair someone sits in', () => {
    // Seen from behind, the sitter's clothes showed through it in jagged bits.
    const points = chair(CANVAS, true).cloth!.getAttribute('position');
    const cloth = Array.from({ length: points.count }, (_, i) =>
      new Vector3().fromBufferAttribute(points, i),
    );
    const seat = cloth.filter((p) => Math.abs(p.z + 0.22) < 1e-4 && p.y < 0.4);
    const hem = cloth.slice(-11);
    expect(seat.length).toBeGreaterThan(10);
    for (const p of seat) {
      const near = hem.reduce((a, b) => (Math.abs(b.x - p.x) < Math.abs(a.x - p.x) ? b : a));
      expect(near.y, `the hem over the seat's edge, ${p.x.toFixed(2)} m across`).toBeLessThan(p.y);
      expect(near.z, 'the hem hangs behind the seat').toBeLessThan(p.z);
    }
  });

  it('keeps the Hollowed’s planted feet on it too', () => {
    const { deepest, planted } = worstFoot('standing', 1.1, { x: 0.6, z: -13, yaw: 0 }, 0.62, 1.0);
    expect(planted).toBeGreaterThan(20);
    expect(deepest).toBeGreaterThan(-0.02);
  });
});

it('takes the shade under a figure along when it is put elsewhere or taken away', () => {
  const figure = (name: string) => {
    const file = readFileSync(new URL(`../src/scenes/look-trial/${name}.bin`, import.meta.url));
    const { geometry } = readBody(new Uint8Array(file).buffer);
    return { shape: geometry, paint: { color: new Texture(), relief: new Texture() } };
  };
  vi.stubGlobal('window', {}); // where a recording leaves its cues
  const set = new FigureSet({
    standing: figure('hollowed-standing'),
    sitting: figure('hollowed-sitting'),
    guardian: figure('guardian'),
  });
  set.place('standing', -1.75, 0, -19.4, 0.24, 1.1);
  const who = set.root.children.at(-1)!;
  const shade = set.root.children[0] as InstancedMesh;
  const m = new Matrix4();
  const patches = () =>
    Array.from({ length: shade.count }, (_, i) => {
      shade.getMatrixAt(i, m);
      const at = new Vector3().setFromMatrixPosition(m);
      return { off: Math.hypot(at.x - who.position.x, at.z - who.position.z), wide: m.elements[0] };
    });
  const before = patches();
  for (const [x, z] of [
    [-3.13, -28.3],
    [-1.75, -19.4],
  ] as const) {
    who.position.set(x, 0, z);
    set.light(1);
    expect(who.position.y).toBeCloseTo(drawnHeight(x, z) - 0.02, 5);
    patches().forEach((p, i) => expect(p.off).toBeCloseTo(before[i]!.off, 4));
  }
  who.visible = false;
  set.light(1);
  for (const p of patches()) expect(Math.abs(p.wide!)).toBeLessThan(1e-6);
  who.visible = true;
  set.light(1);
  for (const p of patches()) expect(Math.abs(p.wide!)).toBeGreaterThan(0.05);
});

it('finds every line of the shared surface that a painted one changes', () => {
  // It throws when one is gone, and then the whole scene is never drawn.
  const material = paintedMaterial({ color: new Texture(), relief: new Texture() });
  const shader = { ...ShaderLib.standard, uniforms: {} };
  expect(() => material.onBeforeCompile(shader as never, null as never)).not.toThrow();
});

it('lights the eyes of the prop figures and the dog through dusk, never in one step', () => {
  const figure = (name: string) => {
    const file = readFileSync(new URL(`../src/scenes/look-trial/${name}.bin`, import.meta.url));
    const { geometry } = readBody(new Uint8Array(file).buffer);
    return { shape: geometry, paint: { color: new Texture(), relief: new Texture() } };
  };
  vi.stubGlobal('window', {});
  const set = new FigureSet({
    standing: figure('hollowed-standing'),
    sitting: figure('hollowed-sitting'),
    guardian: figure('guardian'),
  });
  set.place('standing', -1.75, 0, -19.4, 0.24, 1.1);
  const eye = set.root.children.at(-1)!.children[1] as Mesh<SphereGeometry, MeshBasicMaterial>;
  rises((daylight) => {
    set.light(daylight);
    return eye.visible ? eye.material.color.r : 0;
  });
  const dog = (set as unknown as { shine: { color: Color } }).shine;
  rises((daylight) => {
    set.light(daylight);
    return dog.color.r;
  });
});

it('the guardian’s skin is only worked out again for someone near who sees it (#412)', () => {
  const paint = () => ({ color: new Texture(), relief: new Texture() });
  const figure = (name: string) => {
    const file = readFileSync(new URL(`../src/scenes/look-trial/${name}.bin`, import.meta.url));
    return { shape: readBody(new Uint8Array(file).buffer).geometry, paint: paint() };
  };
  const set = new FigureSet({
    standing: figure('hollowed-standing'),
    sitting: figure('hollowed-sitting'),
    guardian: figure('guardian'),
  });
  set.place('guardian', 0.62, 0, -2.15, 0.45);
  const body = set.root.children.at(-1)!.children[0] as Mesh;
  let now = 0;
  const clock = vi.spyOn(performance, 'now').mockImplementation(() => now);
  /** How often it is sent to the graphics chip in twenty seconds, drawn from so far off (null: not drawn). */
  const sends = (off: number | null) => {
    const camera = new PerspectiveCamera();
    camera.position.set(0.62, 1, -2.15 + (off ?? 0));
    camera.updateMatrixWorld();
    const { version } = body.geometry.getAttribute('position') as BufferAttribute;
    for (let t = 0; t < 20; t += DT) {
      now += DT * 1000;
      set.light(1);
      if (off !== null)
        body.onBeforeRender(
          ...([null, null, camera] as unknown as Parameters<Mesh['onBeforeRender']>),
        );
    }
    return (body.geometry.getAttribute('position') as BufferAttribute).version - version;
  };
  sends(null);
  expect(sends(null)).toBe(0);
  expect(sends(45)).toBe(0);
  expect(sends(4)).toBeGreaterThan(20);
  clock.mockRestore();
});
