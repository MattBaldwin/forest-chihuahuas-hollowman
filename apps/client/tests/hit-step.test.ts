import { BODY_FRAMES } from '@fch/protocol';
import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { loadRealRig } from './fixtures/real-rig';

/* A struck body steps back instead of sliding (#310): real bodies, pushed as the sim pushes them. */

const FPS = 30;

describe.each(BODY_FRAMES)('a struck %s body', (frame) => {
  async function struck(push: number, x: number, z: number, heavy: boolean) {
    const rig = await loadRealRig(frame);
    const view = new CharacterView(
      PLAYER_RIGS[frame],
      rig.source,
      rig.clips,
      undefined,
      rig.combatClips,
      rig.swings,
    );
    const step = (action: 'NONE' | 'STAGGER' = 'NONE') => {
      view.update({ mode: 'IDLE', speed: 0, vy: 0, action }, 1 / FPS);
      view.root.updateMatrixWorld(true);
    };
    for (let i = 0; i < 20; i++) step();
    const at = (n: string) => view.body.getObjectByName(n)!.getWorldPosition(new Vector3());
    const pose = () => ({ feet: [at('FootL'), at('FootR')], hips: at('Hips'), head: at('Head') });
    const rest = pose();
    view.struck(x, z, 0.9, 1);
    if (heavy) view.stumble();
    const frames = [];
    const n = Math.hypot(x, z);
    for (let i = 1; i <= 40; i++) {
      // The sim's push is spent within a few ticks.
      // A long one takes twice as long, easing out.
      const u = Math.min(1, i / (push > 0.5 ? 12 : 5));
      const far = push * (push > 0.5 ? u * (2 - u) : u);
      view.root.position.set((x / n) * far, 0, (z / n) * far);
      step(heavy && i < 8 ? 'STAGGER' : 'NONE');
      frames.push(pose());
    }
    // The one that gave way stays back a while, on guard, and then steps home.
    const guard = pose();
    for (let i = 0; i < 100; i++) {
      step();
      frames.push(pose());
    }
    view.dispose();
    return { rest, frames, guard };
  }

  it.each([
    ['a light blow', 0.12, 0, 1, false],
    ['a light blow from the side', 0.12, 1, 0.4, false],
    ['a heavy blow', 0.35, 0, 1, true],
    ['a blow that drives it back a metre', 1.1, 0, 1, true],
  ] as const)('never slides a foot that is on the ground: %s', async (_, push, x, z, heavy) => {
    const { rest, frames } = await struck(push, x, z, heavy);
    let last = rest;
    const lifted = [0, 0];
    frames.forEach((f, i) => {
      for (const side of [0, 1]) {
        const now = f.feet[side]!;
        const was = last.feet[side]!;
        lifted[side] = Math.max(lifted[side]!, now.y - rest.feet[side]!.y);
        // A foot in the air may travel; one on the ground may not.
        const down = Math.max(now.y, was.y) - rest.feet[side]!.y < 0.012;
        const slid = Math.hypot(now.x - was.x, now.z - was.z);
        if (down) expect(slid, `foot ${side}, frame ${i} (m)`).toBeLessThan(0.02);
      }
      last = f;
    });
    // Both feet really stepped, in the end and the body stands as before where it was pushed to.
    for (const h of lifted) expect(h).toBeGreaterThan(0.03);
    const end = frames.at(-1)!;
    for (const side of [0, 1]) {
      const n = Math.hypot(x, z);
      const home = rest.feet[side]!.clone().add(new Vector3((x / n) * push, 0, (z / n) * push));
      expect(end.feet[side]!.distanceTo(home)).toBeLessThan(0.03);
    }
  });

  it('does not stand as if nothing had happened: a foot stays back a while, either side', async () => {
    const aside = [];
    for (const x of [1, -1]) {
      const { rest, guard } = await struck(0.12, x, 0.6, false);
      const n = Math.hypot(x, 0.6);
      const moved = guard.feet.map((f, i) =>
        f
          .clone()
          .sub(rest.feet[i]!)
          .sub(new Vector3((x / n) * 0.12, 0, (0.6 / n) * 0.12)),
      );
      const far = moved.map((m) => m.length());
      expect(Math.max(...far)).toBeGreaterThan(0.12);
      expect(Math.min(...far)).toBeLessThan(0.03);
      expect(guard.hips.y).toBeLessThan(rest.hips.y - 0.02);
      aside.push(far.indexOf(Math.max(...far)));
    }
    expect(aside[0]).not.toBe(aside[1]);
  });

  it('loses a step when it is struck on the run, and finds it again', async () => {
    const rig = await loadRealRig(frame);
    const run = (hit: boolean) => {
      const view = new CharacterView(
        PLAYER_RIGS[frame],
        rig.source,
        rig.clips,
        undefined,
        rig.combatClips,
        rig.swings,
      );
      const hips: number[] = [];
      const feet: number[] = [];
      for (let i = 0; i < 90; i++) {
        if (hit && i === 40) view.struck(0.3, 1, 0.9, 1);
        view.root.position.z -= 5 / FPS;
        view.update({ mode: 'SPRINT', speed: 5, vy: 0, action: 'NONE' }, 1 / FPS);
        view.root.updateMatrixWorld(true);
        const at = (n: string) => view.body.getObjectByName(n)!.getWorldPosition(new Vector3());
        hips.push(at('Hips').y);
        feet.push(at('FootL').z - at('FootR').z);
      }
      view.dispose();
      return { hips, feet };
    };
    const as = run(false);
    const hit = run(true);
    const lower = as.hips.map((y, i) => y - hit.hips[i]!).slice(40, 56);
    expect(Math.max(...lower)).toBeGreaterThan(0.08);
    expect(Math.max(...as.hips.map((y, i) => Math.abs(y - hit.hips[i]!)).slice(75))).toBeLessThan(
      0.05,
    );
    // The feet lose their place in the stride.
    const off = as.feet.map((z, i) => Math.abs(z - hit.feet[i]!));
    expect(Math.max(...off.slice(41, 52))).toBeGreaterThan(0.2);
  });

  it('gives at the hips, and a heavy blow makes it sink further, but it does not sit down', async () => {
    const sink = async (heavy: boolean) => {
      const { rest, frames } = await struck(0.2, 0, 1, heavy);
      return rest.hips.y - Math.min(...frames.map((f) => f.hips.y));
    };
    const light = await sink(false);
    expect(light).toBeGreaterThan(0.02);
    const heavy = await sink(true);
    expect(heavy).toBeGreaterThan(light);
    // (It went down by 19 cm, over bent knees with both feet before it: that looked like sitting on air.)
    expect(heavy).toBeLessThan(0.13);
  });

  it('stays on its feet when driven back a metre', async () => {
    const { rest, frames } = await struck(1.1, 0, 1, true);
    const lowest = Math.min(...frames.map((f) => f.hips.y));
    expect(rest.hips.y - lowest).toBeLessThan(0.35);
  });

  it('is moving on the first frame after the blow', async () => {
    const { rest, frames } = await struck(0.12, 0, 1, false);
    expect(frames[0]!.head.distanceTo(rest.head)).toBeGreaterThan(0.01);
  });

  it.each([
    ['walks on', true, 4, 4],
    ['stands, and walks off at once', true, 0, 4],
    ['is not struck', false, 4, 4],
  ] as const)(
    'keeps its height and never drops or springs up: it %s',
    async (_, hit, was, goes) => {
      const rig = await loadRealRig(frame);
      const view = new CharacterView(
        PLAYER_RIGS[frame],
        rig.source,
        rig.clips,
        undefined,
        rig.combatClips,
        rig.swings,
      );
      let z = 0;
      const hips = (speed: number) => {
        z += speed / FPS;
        view.root.position.set(0, 0, z);
        view.update({ mode: speed > 0 ? 'WALK' : 'IDLE', speed, vy: 0, action: 'NONE' }, 1 / FPS);
        view.root.updateMatrixWorld(true);
        return view.body.getObjectByName('Hips')!.getWorldPosition(new Vector3()).y;
      };
      const before = Array.from({ length: 40 }, () => hips(was)).slice(10);
      if (hit) view.struck(0, 1, 0.9, 1);
      const after = [before.at(-1)!, ...Array.from({ length: 40 }, () => hips(goes))];
      view.dispose();
      expect(Math.min(...before) - Math.min(...after)).toBeLessThan(0.15);
      const jumps = after.slice(1).map((y, i) => Math.abs(y - after[i]!));
      expect(Math.max(...jumps)).toBeLessThan(0.075);
    },
  );
});
