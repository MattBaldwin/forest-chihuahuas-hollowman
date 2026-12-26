import { readFileSync } from 'node:fs';
import { DEFAULT_APPEARANCE } from '@fch/protocol';
import { Vector3 } from 'three';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import type { LocomotionInput } from '../src/characters/locomotion';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { readBody } from '../src/scenes/look-trial/body';
import { Carriage } from '../src/scenes/look-trial/carriage';
import { drawnHeight } from '../src/scenes/look-trial/ground';
import { looseEnds, solesOf, trialClips } from '../src/scenes/look-trial/player';
import { loadRealRig } from './fixtures/real-rig';

const DT = 1 / 60;
const SIDES = ['L', 'R'] as const;

interface Seen {
  at: number;
  /** Per foot: where its ball is, and how high over the drawn ground. */
  feet: { x: number; z: number; y: number }[];
  /** Per foot: its heel, likewise. */
  heels: { x: number; z: number; y: number }[];
  /** How near the lines down the middle of the two shins come to each other. */
  shins: number;
  knee: number;
  hips: number;
  top: number;
  /** How far the pack has come off the back. */
  pack: number;
}

/** The trial's player, led about as the rules would: `lead` says how fast and which way at a time. */
async function led(
  seconds: number,
  mode: LocomotionInput['mode'] | ((t: number) => LocomotionInput['mode']),
  lead: (t: number) => { speed: number; yaw: number },
): Promise<Seen[]> {
  const rig = await loadRealRig('FEMININE');
  const source = clone(rig.source);
  source.updateMatrixWorld(true);
  looseEnds(source);
  // The top of the sculpt's hair, on the head bone.
  const file = readFileSync(new URL('../src/scenes/look-trial/body.bin', import.meta.url));
  const position = readBody(new Uint8Array(file).buffer).geometry.getAttribute('position');
  const crown: Vector3[] = [];
  for (let i = 0; i < position.count; i++)
    if (position.getY(i) > 1.62)
      crown.push(
        source
          .getObjectByName('Head')!
          .worldToLocal(new Vector3().fromBufferAttribute(position, i)),
      );
  const soles = solesOf(source);
  let now = 0;
  const carriage = new Carriage(soles, () => now);
  source.children.unshift(carriage);
  carriage.parent = source;
  const view = new CharacterView(PLAYER_RIGS.FEMININE, source, trialClips(rig));
  view.groundAt = drawnHeight;
  view.setAppearance({ ...DEFAULT_APPEARANCE, bodyFrame: 'FEMININE' });
  const bone = (name: string) => view.root.getObjectByName(name)!;
  const v = new Vector3();
  const worn = bone('Chest').worldToLocal(bone('Pack').getWorldPosition(new Vector3()));
  const seen: Seen[] = [];
  let [x, z] = [0, -3];
  for (now = 0; now < seconds; now += DT) {
    const { speed, yaw } = lead(now);
    x -= Math.sin(yaw) * speed * DT;
    z -= Math.cos(yaw) * speed * DT;
    const own = drawnHeight(x, z);
    view.root.position.set(x, own, z);
    view.root.rotation.y = yaw;
    const does = typeof mode === 'function' ? mode(now) : mode;
    view.update({ mode: does === 'WALK' && speed < 0.2 ? 'IDLE' : does, speed, vy: 0 }, DT);
    view.root.updateMatrixWorld(true);
    view.root.updateMatrixWorld(true); // the scene's own pass, after the flashlight's
    const sole = (end: 0 | 1) =>
      SIDES.map((side, i) => {
        v.copy(soles[i]![end]).applyMatrix4(bone(`Foot${side}`).matrixWorld);
        return { x: v.x, z: v.z, y: v.y - drawnHeight(v.x, v.z) };
      });
    const [left, right] = SIDES.map((side) => {
      const knee = bone(`LowerLeg${side}`).getWorldPosition(new Vector3());
      const ankle = bone(`Foot${side}`).getWorldPosition(new Vector3());
      return Array.from({ length: 13 }, (_, k) => knee.clone().lerp(ankle, k / 12));
    });
    const height = (name: string) => bone(name).getWorldPosition(v).y - own;
    seen.push({
      at: now,
      feet: sole(1),
      heels: sole(0),
      shins: Math.min(...left!.flatMap((a) => right!.map((b) => a.distanceTo(b)))),
      knee: Math.min(...SIDES.map((side) => height(`LowerLeg${side}`))),
      hips: height('Hips'),
      top: Math.max(...crown.map((c) => v.copy(c).applyMatrix4(bone('Head').matrixWorld).y)) - own,
      pack: bone('Pack').getWorldPosition(v).distanceTo(bone('Chest').localToWorld(worn.clone())),
    });
  }
  return seen;
}

describe("the look trial's player in motion", () => {
  it('sets a foot down and leaves it there through a start, a turn and a stop', async () => {
    const seen = await led(4.5, 'WALK', (t) => ({
      speed: t > 0.6 && t < 3.1 ? 1.5 : 0,
      yaw: Math.min(1.25, Math.max(0, t - 1.9) * 12.5),
    }));
    // The ball of a foot on the ground may turn, not travel (metres in a sixtieth of a second): the
    // most is the one frame in which a leg at full stretch draws its foot off the ground.
    let worst = 0;
    let planted = 0;
    for (let i = 2; i < seen.length; i++)
      seen[i]!.feet.forEach((foot, k) => {
        const before = seen[i - 1]!.feet[k]!;
        // Down for a frame already: the one it touches down in is still part of its step.
        if ([foot, before, seen[i - 2]!.feet[k]!].some((f) => f.y > 0.02)) return;
        planted++;
        worst = Math.max(worst, Math.hypot(foot.x - before.x, foot.z - before.z));
      });
    expect(planted).toBeGreaterThan(200);
    expect(worst).toBeLessThan(0.01);
    const hips = seen.map((s) => s.hips);
    expect(Math.max(...hips) - Math.min(...hips)).toBeLessThan(0.12);
    // Stopped, it steps in under itself and is still, but for its breath.
    const [a, b] = [seen.at(-20)!, seen.at(-1)!];
    a.feet.forEach((foot, k) =>
      expect(Math.hypot(foot.x - b.feet[k]!.x, foot.z - b.feet[k]!.z)).toBeLessThan(0.002),
    );
  });

  it.each(
    (['WALK', 'CROUCH'] as const).flatMap((mode) =>
      [-Math.PI, -1.6, 1.6, Math.PI].flatMap((by) =>
        // Stopped with one foot ahead or with the other; then turned on the spot, or walking off.
        [1.7, 2.0].flatMap((stop) =>
          ['stays', 'goes'].map((then) => ({ mode, by, stop, then, deg: Math.round(by * 57.3) })),
        ),
      ),
    ),
  )('keeps its shins apart: $mode, stopped at $stop s, turns $deg° and $then', async (is) => {
    const begins = is.stop + 0.6;
    const seen = await led(is.stop + 2.6, is.mode, (t) => ({
      speed: t < is.stop || (is.then === 'goes' && t > begins) ? 1.5 : 0,
      yaw: Math.sign(is.by) * Math.min(Math.abs(is.by), Math.max(0, t - begins) * 12.5),
    }));
    const near = Math.min(...seen.filter((s) => s.at > begins).map((s) => s.shins));
    // A calf in its trousers is about 11 cm thick. (About-face into a walk, they may brush.)
    const about = Math.abs(is.deg) > 120;
    expect(near).toBeGreaterThan(is.then === 'stays' || !about ? 0.11 : 0.05);
    if (is.then === 'goes') return;
    // Either end of a sole that touches the ground has not moved since it came down there.
    let slid = 0;
    for (const end of ['feet', 'heels'] as const)
      for (const k of [0, 1]) {
        let down: { x: number; z: number } | null = null;
        for (const s of seen) {
          const foot = s[end][k]!;
          if (foot.y >= 0.008) down = null;
          else if (s.at > is.stop + 0.1) {
            down ??= foot;
            slid = Math.max(slid, Math.hypot(foot.x - down.x, foot.z - down.z));
          }
        }
      }
    expect(slid).toBeLessThan(0.01);
  });

  it('sneaks with both knees off the ground and its head level, below 1.35 m', async () => {
    const seen = (await led(3, 'CROUCH', () => ({ speed: 1.7, yaw: 0 }))).filter((s) => s.at > 1);
    expect(Math.min(...seen.map((s) => s.knee))).toBeGreaterThan(0.2);
    const tops = seen.map((s) => s.top);
    expect(Math.max(...tops)).toBeLessThan(1.35);
    expect(Math.max(...tops) - Math.min(...tops)).toBeLessThan(0.06);
  });

  it('crouches still at about 1.1 m', async () => {
    const top = (await led(2, 'CROUCH', () => ({ speed: 0, yaw: 0 }))).at(-1)!.top;
    expect(top).toBeGreaterThan(1.05);
    expect(top).toBeLessThan(1.2);
  });

  it('goes down into a crouch and up again with its feet on the ground', async () => {
    const seen = await led(
      3,
      (t) => (t > 0.8 && t < 2 ? 'CROUCH' : 'IDLE'),
      () => ({ speed: 0, yaw: 0 }),
    );
    const lowest = seen.slice(1).map((s) => Math.min(...s.feet.map((f) => f.y)));
    expect(Math.max(...lowest)).toBeLessThan(0.015);
    expect(Math.min(...lowest)).toBeGreaterThan(-0.015);
  });

  it('keeps the pack on the back at a sprint, but not nailed to it', async () => {
    const off = (await led(3, 'SPRINT', () => ({ speed: 6, yaw: 0 }))).map((s) => s.pack);
    expect(Math.max(...off)).toBeLessThan(0.03);
    expect(Math.max(...off)).toBeGreaterThan(0.003);
  });
});
