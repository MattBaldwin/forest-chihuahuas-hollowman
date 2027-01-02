import { BODY_FRAMES } from '@fch/protocol';
import { DEFAULT_COMBAT, dodgeTravelled } from '@fch/sim';
import { Group, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { CharacterView } from '../src/characters/character-view';
import { DODGE_TRAVEL } from '../src/characters/dodge-travel';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { loadRealRig } from './fixtures/real-rig';

/* A dodge is a spring off the ground whichever way it goes (#310): real bodies, carried as the sim does. */

const FPS = 30;
const YAW = 2.1;
const SECONDS = DEFAULT_COMBAT.dodgeMs / 1000;
/** How far the hips sink at most, as it sets off and as it lands (m). They went down 0.2 both times. */
const SETS_OFF_LOW = 0.15;
const LANDS_LOW = 0.19;
const FAR = DEFAULT_COMBAT.dodgeSpeed * SECONDS;

describe.each(BODY_FRAMES)('a dodging %s body', (frame) => {
  /** `share`: how much of its way the world lets it go. */
  async function dodge(heading: number, share = 1) {
    const rig = await loadRealRig(frame);
    const view = new CharacterView(
      PLAYER_RIGS[frame],
      rig.source,
      rig.clips,
      undefined,
      rig.combatClips,
      rig.swings,
    );
    view.dodgeTravel = DODGE_TRAVEL;
    // As in the game: something else places and turns the body.
    const holder = new Group();
    holder.add(view.root);
    holder.rotation.y = YAW;
    const at = (n: string) => view.body.getObjectByName(n)!.getWorldPosition(new Vector3());
    const pose = () => ({ feet: [at('FootL'), at('FootR')], hips: at('Hips'), head: at('Head') });
    const way = new Vector3(-Math.sin(YAW + heading), 0, -Math.cos(YAW + heading));
    for (let i = 0; i < 20; i++) view.update({ mode: 'IDLE', speed: 0, vy: 0 }, 1 / FPS);
    holder.updateMatrixWorld(true);
    const rest = pose();
    const frames = [];
    for (let i = 1; i <= 24; i++) {
      const t = i / FPS;
      const on = t <= SECONDS + 1e-6;
      holder.position.copy(way).multiplyScalar(FAR * share * dodgeTravelled(t));
      const speed = on ? DEFAULT_COMBAT.dodgeSpeed * share : 0;
      view.update(
        { mode: on ? 'WALK' : 'IDLE', speed, vy: 0, heading, action: on ? 'DODGE' : 'NONE' },
        1 / FPS,
      );
      holder.updateMatrixWorld(true);
      frames.push(pose());
    }
    view.dispose();
    return { rest, frames, way };
  }

  const WAYS = [
    ['back', Math.PI, 1],
    ['left', Math.PI / 2, 1],
    ['right', -Math.PI / 2, 1],
    ['ahead', 0, 1],
    ['back into a wall', Math.PI, 0.3],
  ] as const;

  it.each(WAYS)('%s: one low step, and no squat', async (_, h, share) => {
    const { rest, frames } = await dodge(h, share);
    const sunk = frames.map((f) => rest.hips.y - f.hips.y);
    // (It went from standing to a ball in three pictures, and up again: read as a squat on the spot.)
    expect(Math.max(...sunk.slice(0, 7)), 'setting off (m)').toBeLessThan(SETS_OFF_LOW);
    expect(Math.max(...sunk), 'landing (m)').toBeLessThan(LANDS_LOW);
  });

  it.each(WAYS)('%s: springs off, leans the way it goes, lands and stands', async (_, h, share) => {
    const { rest, frames, way } = await dodge(h, share);
    const lean = frames.map((f) => f.head.clone().sub(f.hips).dot(way) * 100);
    const still = rest.head.clone().sub(rest.hips).dot(way) * 100;
    // Clearly towards where it goes within 0.13 s, a little back as it brakes.
    expect(Math.max(...lean.slice(0, 5)) - still, 'lean (cm)').toBeGreaterThan(12);
    expect(Math.min(...lean.slice(9, 14)) - still, 'braking (cm)').toBeLessThan(-1);
    let last = rest;
    const lifted = [0, 0];
    frames.forEach((f, i) => {
      for (const side of [0, 1]) {
        const y = f.feet[side]!.y - rest.feet[side]!.y;
        lifted[side] = Math.max(lifted[side]!, y);
        expect(y, `foot ${side} above the ground, frame ${i}`).toBeGreaterThan(-0.02);
        const down = Math.max(y, last.feet[side]!.y - rest.feet[side]!.y) < 0.012;
        const slid = Math.hypot(
          f.feet[side]!.x - last.feet[side]!.x,
          f.feet[side]!.z - last.feet[side]!.z,
        );
        if (down && share === 1) expect(slid, `foot ${side}, frame ${i} (m)`).toBeLessThan(0.02);
      }
      expect(rest.hips.y - f.hips.y, `hips, frame ${i}`).toBeLessThan(0.42);
      last = f;
    });
    for (const l of lifted) expect(l, 'a foot leaves the ground').toBeGreaterThan(0.06);
    // Seen from the hips, the legs never wait and then snap out: they move as long as it goes.
    const legs = frames.map((f) => f.feet.map((p) => p.clone().sub(f.hips)));
    for (let i = 2; share === 1 && i <= 11; i++) {
      const moved = [0, 1].map((k) => legs[i]![k]!.distanceTo(legs[i - 1]![k]!));
      expect(Math.max(...moved), `the quicker foot, frame ${i} (m)`).toBeGreaterThan(0.05);
      expect(Math.max(...moved), `the quicker foot, frame ${i} (m)`).toBeLessThan(0.24);
      expect(Math.abs(frames[i]!.hips.y - frames[i - 1]!.hips.y)).toBeLessThan(0.1);
    }
    // Up again about 6 frames after the sim is done, where the sim put it.
    const end = frames[17]!;
    for (const side of [0, 1])
      expect(
        end.feet[side]!.distanceTo(rest.feet[side]!.clone().addScaledVector(way, FAR * share)),
      ).toBeLessThan(0.04);
    expect(rest.hips.y - end.hips.y).toBeLessThan(0.02);
  });
});
