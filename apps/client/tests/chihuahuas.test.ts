import { chihuahuaBody } from '@fch/content';
import { Box3, Color, Quaternion, SkinnedMesh, Texture, Vector3, type BufferGeometry } from 'three';
import { beforeAll, describe, expect, it } from 'vitest';
import {
  CHIHUAHUA_SURFACES,
  coatColor,
  prepareChihuahua,
  type LoadedChihuahua,
} from '../src/chihuahuas/chihuahua-rig';
import { loadSimplifier } from '../src/characters/low-detail';
import { ChihuahuaView, detailFor, gaitFor, GAITS } from '../src/chihuahuas/chihuahua-view';
import { parse } from './fixtures/real-rig';
import { MALE_RIG } from '../src/characters/rigs';

const coat = { base: '#a87c45', light: '#e6d6b4', dark: '#21170f', skin: '#a8786a' };

describe('the shared chihuahua', () => {
  it('paints a coat from its masks', () => {
    const is = (masks: [number, number, number, number], hex: string) =>
      expect(coatColor(coat, masks).getHexString()).toBe(new Color(hex).getHexString());
    is([0, 0, 0, 1], coat.base);
    is([1, 0, 0, 1], coat.light);
    is([1, 1, 0, 1], coat.dark);
    is([1, 1, 1, 1], coat.skin);
    expect(coatColor(coat, [0, 0, 0, 0.5]).r).toBeCloseTo(new Color(coat.base).r / 2);
  });

  it('adds no shader program: every material is the players’ skin, with no variant of it', () => {
    const skin = Object.values(MALE_RIG.appearance.surfaces!).find((s) => s.kind === 'skin')!;
    for (const s of Object.values(CHIHUAHUA_SURFACES)) {
      expect(s.kind).toBe(skin.kind);
      expect(Boolean(s.macro)).toBe(Boolean(skin.macro));
    }
  });

  it('plays each gait at the rate its feet need, and holds it near the edge', () => {
    expect(gaitFor(0).clip).toBe('Idle');
    expect(gaitFor(0.4).clip).toBe('Walk');
    expect(gaitFor(1.2).clip).toBe('Trot');
    expect(gaitFor(6.5).clip).toBe('Sprint');
    for (const g of GAITS) expect(gaitFor(g.speed).rate).toBeCloseTo(1);
    const edge = GAITS[1].upTo;
    expect(gaitFor(edge * 1.04, 'Trot').clip).toBe('Trot');
    expect(gaitFor(edge * 1.04, 'Run').clip).toBe('Run');
    expect(gaitFor(edge * 1.2, 'Trot').clip).toBe('Run');
  });
});

describe('how it moves', () => {
  const DT = 1 / 60;
  let loaded: LoadedChihuahua;
  beforeAll(async () => {
    loaded = prepareChihuahua(await parse('chihuahua'), new Texture(), await loadSimplifier());
  });
  const look = { coat, eyes: '#ff8f1a' };
  const BONES = ['Hips', 'Chest', 'Head', 'Jaw', 'UpperArmL', 'ForearmL', 'ThighR', 'ShinR'];

  it('never pops: anything can interrupt anything, and no joint jumps', () => {
    // In steps this fine a moving joint barely turns, so only a jump can turn it far.
    const dt = 1 / 960;
    const v = new ChihuahuaView(loaded, look);
    const bones = BONES.map((n) => v.root.getObjectByName(n)!);
    v.update(dt);
    const last = bones.map((b) => b.quaternion.clone());
    const acts = ['BARK', 'ATTACK', 'HURT', 'BARK', 'BARK', 'HURT', 'ATTACK', 'ATTACK'] as const;
    const speeds = [0, 6.4, 0, 0.4, 3, 1.2, 0, 5];
    let worst = 0;
    for (let i = 0; i < 9600; i++) {
      if (i % 113 === 0) v.play(acts[(i / 113) % acts.length]!);
      if (i % 177 === 0) v.setSpeed(speeds[(i / 177) % speeds.length]!);
      if (i === 9000) v.setMood('DOWNED');
      v.update(dt);
      bones.forEach((b, k) => {
        worst = Math.max(worst, last[k]!.angleTo(b.quaternion));
        last[k]!.copy(b.quaternion);
      });
    }
    expect(worst).toBeLessThan(0.09);
  });

  it.each(
    [1, 1.4].flatMap((size) => GAITS.map((g) => ({ clip: g.clip, speed: g.speed * size, size }))),
  )('$clip at size $size: a foot on the ground stays where it was put', ({ speed, size }) => {
    const v = new ChihuahuaView(loaded, look, size);
    v.setSpeed(speed * 1.1);
    for (let i = 0; i < 60; i++) v.update(DT);
    const paw = v.root.getObjectByName('PawL')!;
    const ball = new Vector3(0, -0.053, 0.024);
    const at = () => paw.localToWorld(ball.clone());
    const dt = 1 / 480;
    let slide = 0;
    let down = 0;
    let before = at();
    for (let i = 0; i < 480; i++) {
      v.root.position.z += speed * 1.1 * dt;
      v.update(dt);
      const now = at();
      if (now.y < 0.0012 * size && before.y < 0.0012 * size) {
        slide += now.z - before.z;
        down += dt;
      }
      before = now;
    }
    expect(down).toBeGreaterThan(0.05);
    // Metres slid per metre travelled while down.
    expect(Math.abs(slide) / (down * speed * 1.1)).toBeLessThan(0.12);
  });

  it('is as tall as the body its collision uses, at any size', () => {
    for (const size of [1, 1.4]) {
      const v = new ChihuahuaView(loaded, look, size);
      v.update(DT);
      v.root.updateMatrixWorld(true);
      const top = new Box3().setFromObject(v.root, true).max.y;
      expect(Math.abs(top - chihuahuaBody(size).height)).toBeLessThan(0.02 * size);
    }
  });

  it('thins out with distance, and gets it all back', () => {
    const v = new ChihuahuaView(loaded, look);
    const cost = (distance: number, lean = false) => {
      v.setDistance(distance, lean);
      let [draws, triangles, shadows] = [0, 0, 0];
      v.root.traverse((o) => {
        if (!(o instanceof SkinnedMesh) || !o.visible) return;
        draws++;
        triangles += (o.geometry as BufferGeometry).index!.count / 3;
        if (o.castShadow) shadows++;
      });
      return { draws, triangles, shadows };
    };
    const near = cost(2);
    expect(near.draws).toBe(3);
    const mid = cost(10);
    // Art direction: about 1.5k triangles for the second level.
    expect(mid.triangles).toBeLessThan(2100);
    expect(cost(2, true).triangles).toBe(mid.triangles);
    const distant = cost(30);
    expect(distant.draws).toBe(2);
    expect(distant.shadows).toBe(0);
    expect(cost(2)).toEqual(near);
    expect(detailFor(5.8, 'MID')).toBe('MID');
    expect(detailFor(5.8, 'NEAR')).toBe('NEAR');
  });

  it('far away it keeps time, on every other frame', () => {
    const [close, distant] = [2, 30].map((d) => {
      const v = new ChihuahuaView(loaded, look);
      v.setDistance(d);
      v.setSpeed(1);
      for (let i = 0; i < 60; i++) v.update(DT);
      return v.root.getObjectByName('ThighR')!.quaternion;
    });
    expect(close!.angleTo(distant!)).toBeLessThan(1e-4);
  });

  it('ears trail the head: they are still catching up after it stops', () => {
    const v = new ChihuahuaView(loaded, look);
    for (let i = 0; i < 30; i++) v.update(DT);
    v.play('BARK');
    const [head, ear] = ['Head', 'EarTipL'].map((n) => v.root.getObjectByName(n)!);
    const peak = [0, 0];
    const best = [0, 0];
    const last = [head!, ear!].map((o) => o.getWorldQuaternion(new Quaternion()));
    for (let i = 0; i < 16; i++) {
      v.update(DT);
      [head!, ear!].forEach((o, k) => {
        const q = o.getWorldQuaternion(new Quaternion());
        const w = q.angleTo(last[k]!);
        if (w > best[k]!) [best[k], peak[k]] = [w, i];
        last[k] = q;
      });
    }
    expect(peak[1]! - peak[0]!).toBeGreaterThanOrEqual(1);
  });
});
