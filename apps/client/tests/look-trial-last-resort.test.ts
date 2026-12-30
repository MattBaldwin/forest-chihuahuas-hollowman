import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { LastResort } from '../src/scenes/look-trial/last-resort';
import { OPENINGS } from '../src/scenes/look-trial/openings';

describe('look trial: trees the camera comes up to, without `&shoulder=over`', () => {
  const slots = () => Array.from({ length: OPENINGS }, () => new Vector3());
  /** Walks along x at `speed` (m/s), 30 frames a second, and lists what is left of the tree at 0. */
  const walk = (from: number, to: number, speed: number, o: LastResort, start = 0) => {
    const out = slots();
    const left: number[] = [];
    const way = Math.sign(to - from);
    const n = Math.ceil((Math.abs(to - from) / speed) * 30);
    for (let i = 0; i <= n; i++) {
      o.update({ x: from + (way * i * speed) / 30, y: 2.4, z: 0.5 }, start + i / 30, out);
      left.push(out.find((v) => Math.abs(v.x) < 0.1)?.z ?? 1);
    }
    return left;
  };

  it('go in about a quarter of a second, never between two pictures, and always finish going', () => {
    for (const speed of [1.5, 3.2, 5.5]) {
      const o = new LastResort();
      o.tree(0, 0, 0.45);
      const left = walk(6, 1, speed, o);
      expect(left[0]).toBe(1);
      expect(left.at(-1)).toBe(0);
      const half = left.filter((k) => k > 0.01 && k < 0.99).length;
      expect(half).toBeGreaterThanOrEqual(7);
      expect(half).toBeLessThanOrEqual(9);
    }
  });

  it('go only if they hide the player the camera follows', () => {
    const left = (who: { x: number; y: number; z: number }) => {
      const o = new LastResort();
      o.tree(0, 0, 0.45);
      const out = slots();
      o.update({ x: 0, y: 2, z: 1.2 }, 0, out, who);
      return Math.min(...out.map((v) => v.z));
    };
    expect(left({ x: 0, y: 1, z: -3 })).toBe(0);
    expect(left({ x: 3, y: 1, z: 1.2 })).toBe(1);
  });

  it('a trunk the camera will pass close by is gone before it fills a quarter of the picture', () => {
    const view = 0.94;
    /** The camera 3 m behind someone who walks along -z, or stands, and the trunk `aside` of them. */
    const pass = (aside: number, speed: number, boom?: number) => {
      const o = new LastResort();
      o.tree(aside, 0, 0.45);
      const out = slots();
      const seen: { left: number; share: number }[] = [];
      for (let i = 0; i < 90; i++) {
        const z = 3 - (i * speed) / 30;
        const who = { x: 0, y: 1.1, z };
        o.update({ x: 0, y: 2.1, z: z + 3 }, i / 30, out, who, null, [view, 0.6], boom);
        const left = out.find((v) => v.x === aside && v.y === 0)?.z ?? 1;
        const deep = z + 3;
        const inside = deep > 0 && aside - 0.45 < deep * Math.tan(view);
        seen.push({ left, share: inside ? 0.45 / (deep * Math.tan(view)) : 0 });
      }
      return seen;
    };
    const near = pass(0.9, 3.2);
    expect(near[0]!.left).toBe(1);
    for (const { left, share } of near) if (share > 0.25) expect(left).toBeLessThan(0.1);
    // Further to the side it stays, and so does one nobody walks up to.
    for (const { left } of [...pass(1.7, 3.2), ...pass(0.9, 0)]) expect(left).toBe(1);
    // It is known when the camera is about to come in.
    const goes = (boom?: number) => pass(0.9, 3.2, boom).findIndex((f) => f.left < 1);
    expect(goes(1.5)).toBeLessThan(goes());
  });

  it('young trees go whole when they cover the player from the waist up', () => {
    const left = (side: number, top: number, eye = { x: 0, y: 2.2, z: 3 }) => {
      const o = new LastResort();
      o.cover(side, 0, 0.8, top);
      const out = slots();
      o.update(eye, 0, out, { x: 0, y: 1.1, z: -1.5 });
      return Math.min(...out.map((v) => v.z));
    };
    expect(left(0, 1.6)).toBe(0);
    // Beside the player, knee-high, or behind the camera, it stays whole.
    expect(left(1.3, 1.6)).toBe(1);
    expect(left(0, 0.7)).toBe(1);
    expect(left(0, 1.6, { x: 0, y: 2.2, z: -1 })).toBe(1);
    // The lens is never inside one.
    expect(left(0.5, 1.6, { x: 0, y: 1.7, z: 0.3 })).toBe(0);
  });

  it('a young tree is half gone before it covers a player who walks past it', () => {
    const o = new LastResort();
    o.cover(0, 0, 0.8, 3.4);
    const out = slots();
    // Both go sideways at a walk, the tree half way between them.
    for (let i = 0; i < 90; i++) {
      const x = -5 + (i * 3.5) / 30;
      o.update({ x, y: 2.4, z: 2.5 }, i / 30, out, { x, y: 1.1, z: -2.5 });
      const left = out.find((v) => v.x === 0 && v.y === 0)?.z ?? 1;
      if (x < -2) expect(left).toBe(1);
      if (Math.abs(x) < 0.8) expect(left).toBeLessThan(0.5);
    }
  });

  it('go by the box round them if people left them, whichever way that is turned', () => {
    const left = (x: number, z: number, y = 1) => {
      const o = new LastResort();
      o.prop({ x: 0, z: 0, yaw: Math.PI / 2, size: 1 }, 0, [0.3, 1.2, 2.2]);
      const out = slots();
      o.update({ x, y, z }, 0, out);
      return Math.min(...out.map((v) => v.z));
    };
    // Turned a quarter, its long side lies along x; as broad as a tent, it goes when almost touched.
    expect([left(2.6, 0), left(3.2, 0), left(0, 0.7), left(0, 1.4)]).toEqual([0, 1, 0, 1]);
    expect(left(0, 0, 2.6)).toBe(1);
  });

  it('are never left half gone, nor flicker, wherever someone stops', () => {
    for (let at = 2.4; at < 3.5; at += 0.05) {
      const o = new LastResort();
      o.tree(0, 0, 0.45);
      const out = slots();
      walk(6, at, 3.2, o);
      const seen = new Set<number>();
      // Standing still, breathing a few centimetres to and fro.
      for (let i = 0; i < 90; i++) {
        o.update({ x: at + 0.06 * Math.sin(i * 0.7), y: 2.4, z: 0.5 }, 10 + i / 30, out);
        if (i > 20) seen.add(out.find((v) => Math.abs(v.x) < 0.1)?.z ?? 1);
      }
      expect(seen.size).toBe(1);
      expect([0, 1]).toContain([...seen][0]);
    }
  });

  it('what people left goes when the lantern on its arm hides the player, or whom they fight', () => {
    const left = (post: number, foe: number | null, height = 2.5) => {
      const o = new LastResort();
      // Its arm reaches 0.68 m along x, at the height the line of sight has there.
      o.prop({ x: post, z: 2.6, yaw: 0, size: 1 }, 0, [0.15, height, 0.08], [0.68, 1.6, 0]);
      const out = slots();
      const at = foe === null ? null : { x: foe, y: 1.1, z: -1 };
      o.update({ x: 0, y: 1.8, z: 4.8 }, 0, out, { x: 0, y: 1.1, z: 0 }, at);
      return Math.min(...out.map((v) => v.z));
    };
    expect([left(-0.68, null), left(0.5, null), left(0.5, 3.2)]).toEqual([0, 1, 0]);
    // A stump half way hides nobody.
    expect(left(0, null, 0.5)).toBe(1);
  });

  it('a bush only opens before the player and keeps its shadow; it goes when the lens is in it', () => {
    const left = (side: number, eye = { x: 0, y: 2.2, z: 3 }) => {
      const o = new LastResort();
      o.bush(side, 0, 0.8, 1.6);
      const out = slots();
      o.update(eye, 0, out, { x: 0, y: 1.1, z: -1.5 });
      const i = out.findIndex((v) => Math.abs(v.x - side) < 1e-6 && v.y === 0);
      return i < 0 ? null : [out[i]!.z, o.opened.get(i)];
    };
    expect(left(0)).toEqual([1, 1]);
    expect(left(1.4)).toBeNull();
    expect(left(0.5, { x: 0, y: 1.5, z: 0.3 })![0]).toBe(0);
  });

  it('a bush opens and closes over a set time, and is forgotten when it is whole', () => {
    const o = new LastResort();
    o.bush(0, 0, 0.8, 1.6);
    const out = slots();
    const open: number[] = [];
    for (let i = 0; i < 150; i++) {
      const x = -5 + (i * 3) / 30;
      o.update({ x, y: 2.4, z: 2.5 }, i / 30, out, { x, y: 1.1, z: -2.5 });
      const at = out.findIndex((v) => v.x === 0 && v.y === 0);
      open.push(at < 0 ? 0 : o.opened.get(at)!);
    }
    expect(Math.max(...open)).toBe(1);
    expect(open[0]).toBe(0);
    expect(open.at(-1)).toBe(0);
    for (let i = 1; i < open.length; i++)
      expect(Math.abs(open[i]! - open[i - 1]!)).toBeLessThan(0.2);
  });

  it('a young tree goes when the player walks into its boughs, not when they stand before it', () => {
    const left = (z: number) => {
      const o = new LastResort();
      o.cover(0, 0, 1.25, 3);
      const out = slots();
      o.update({ x: 0, y: 2.4, z: z + 4.5 }, 0, out, { x: 0, y: 1.1, z });
      return Math.min(...out.map((v) => v.z));
    };
    expect([left(1.3), left(0.9), left(0.6)]).toEqual([1, 1, 0]);
  });
});
