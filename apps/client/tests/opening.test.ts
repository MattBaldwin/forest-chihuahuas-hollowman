import { MeshStandardMaterial, PerspectiveCamera, Vector3, type WebGLRenderer } from 'three';
import { describe, expect, it } from 'vitest';
import { IN_THE_WAY, setGhost } from '../src/characters/ghost-rim';
import { Opening } from '../src/characters/opening';

/* Where an enemy hides the player, the middle of its trunk opens softly; the rest stays solid (#372). */

const camera = new PerspectiveCamera(50, 390 / 844, 0.1, 100);
camera.position.set(0, 2.4, 4);
camera.lookAt(0, 1.2, 0);
camera.updateMatrixWorld();
const view = camera.matrixWorldInverse;

const smoothstep = (a: number, b: number, v: number) => {
  const u = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return u * u * (3 - 2 * u);
};
/** How solid the enemy is drawn at `at` (world): the shader's sum (`GHOST_FRAGMENT`), in numbers. */
function solid(o: Opening, at: Vector3): number {
  const [player, breadth, trunk, own] = o.value;
  const p = at.clone().applyMatrix4(view);
  const line = (e: { x: number; y: number; z: number; w: number }) => {
    const [ax, ay] = [e.z - e.x, e.w - e.y];
    const [fx, fy] = [p.x / -p.z - e.x, p.y / -p.z - e.y];
    const u = Math.min(1, Math.max(0, (fx * ax + fy * ay) / Math.max(ax * ax + ay * ay, 1e-6)));
    return Math.hypot(fx - ax * u, fy - ay * u);
  };
  const over = 1 - smoothstep(0.4, 1, line(player!) / breadth!.y);
  const middle = 1 - smoothstep(0.35, 0.95, line(trunk!) / own!.x);
  const open = over * middle * breadth!.z * (-p.z <= breadth!.x ? 1 : 0);
  return 1 + (breadth!.w - 1) * open;
}

const HEAD = new Vector3(0, 1.6, 0);
const HIPS = new Vector3(0, 0.95, 0);
/** One of 2.6 m right before the player, and one a step to the side. */
function before(x: number, share = 1): Opening {
  const o = new Opening();
  o.set(share, view, HEAD, HIPS, new Vector3(x, 2.1, 1.4), new Vector3(x, 1.3, 1.4), 2.6);
  return o;
}

describe('the opening in an enemy who hides the player (#372)', () => {
  it('lets the player through in the middle of the trunk, and nowhere else', () => {
    const o = before(0);
    expect(solid(o, new Vector3(0, 1.55, 1.6))).toBeLessThan(0.1);
    // Its head, its outline, an arm at its side, its feet.
    expect(solid(o, new Vector3(0, 2.3, 1.4))).toBe(1);
    expect(solid(o, new Vector3(0.38, 1.6, 1.4))).toBeGreaterThan(0.97);
    expect(solid(o, new Vector3(-0.55, 1.3, 1.4))).toBe(1);
    expect(solid(o, new Vector3(0.1, 0.3, 1.4))).toBe(1);
  });
  it('has a soft edge', () => {
    const o = before(0);
    let last = solid(o, new Vector3(0, 1.55, 1.6));
    for (let x = 0.01; x < 0.5; x += 0.01) {
      const now = solid(o, new Vector3(x, 1.55, 1.6));
      expect(now - last).toBeLessThan(0.12);
      last = now;
    }
    expect(last).toBe(1);
  });
  it('is not there where it does not cover the player, nor beyond them, nor closed', () => {
    expect(solid(before(0.9), new Vector3(0.9, 1.55, 1.6))).toBe(1);
    expect(solid(before(0), new Vector3(0, 1.5, -0.6))).toBe(1);
    expect(solid(before(0, 0), new Vector3(0, 1.55, 1.6))).toBe(1);
  });
  it('is read by the program a faded body has, without another one', () => {
    const [m, faded] = [new MeshStandardMaterial(), new MeshStandardMaterial()];
    const o = before(0);
    setGhost(m, true, IN_THE_WAY, o);
    setGhost(faded, true);
    expect(m.customProgramCacheKey()).toBe(faded.customProgramCacheKey());
    const shader = (of: MeshStandardMaterial) => {
      const s = { uniforms: {} as Record<string, { value: unknown }>, vertexShader: '' };
      const all = { ...s, fragmentShader: '#include <common>\n#include <opaque_fragment>' };
      of.onBeforeCompile(all as never, null as unknown as WebGLRenderer);
      return all;
    };
    expect(shader(m).uniforms.uFchOpen!.value).toBe(o.value);
    expect(shader(m).fragmentShader).toBe(shader(faded).fragmentShader);
    // The one that only fades has none.
    expect((shader(faded).uniforms.uFchOpen!.value as { z: number }[])[1]!.z).toBe(0);
  });
});
