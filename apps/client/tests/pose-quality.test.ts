/**
 * Pose quality on the real player bodies (#198): in every grounded gait, with and without the
 * flashlight raised, the soles stay on the ground and the arms, hands and flashlight stay out of
 * the torso and thighs. The models are skinned on the CPU in Node, a few frames a second.
 */
import { type Bone, type Object3D, PropertyBinding, type SkinnedMesh, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { BODY_FRAMES, type CombatAction } from '@fch/protocol';
import { lowestPoint } from '../src/characters/body-ground';
import { CharacterView } from '../src/characters/character-view';
import { FlashlightHold } from '../src/characters/flashlight-hold';
import type { LocomotionInput } from '../src/characters/locomotion';
import { aimFromYawPitch } from '../src/characters/player-flashlight';
import { DODGE_TRAVEL } from '../src/characters/dodge-travel';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { createFlashlightModel } from '../src/engine/lighting/flashlight-model';
import { armPenetration } from './fixtures/pose-checks';
import { loadRealRig } from './fixtures/real-rig';

const GAITS: Record<string, LocomotionInput> = {
  idle: { mode: 'IDLE', speed: 0, vy: 0 },
  walk: { mode: 'WALK', speed: 1.5, vy: 0 },
  jog: { mode: 'WALK', speed: 3.6, vy: 0 },
  sprint: { mode: 'SPRINT', speed: 6.4, vy: 0 },
  crouchIdle: { mode: 'CROUCH', speed: 0, vy: 0 },
  crouchWalk: { mode: 'CROUCH', speed: 1.7, vy: 0 },
};
/** Sampled at 10 fps for 1.2 s, after 0.5 s to blend in. */
const DT = 0.1;
const SETTLE = 5;
const FRAMES = 12;
/** Cloth thickness: closer than this is touching, not clipping. */
const SKIN = 0.01;
/** Allowed: a centimetre of contact; at most 4 cm of sole sunk or 2 cm lifted. A jog and a run
 * have a flight phase with both feet off the ground (#231). Mid-flight the trailing heel is
 * folding up behind and the leading foot is coming down from the knee drive, so the lower of
 * the two is 9 cm (jog) and 19 cm (run) up at most. How high the body itself rises is held
 * apart, by the hips' range (`gait.test.ts`, under 8 cm). */
const MAX_PENETRATION = 0.015;
const GROUND = { below: -0.04, above: 0.02 };
const FLIGHT: Record<string, number> = { jog: 0.09, sprint: 0.19 };

describe.each(BODY_FRAMES)('%s body', (frame) => {
  it.each(Object.keys(GAITS))(
    '%s: grounded, arms and flashlight clear of the body',
    async (gait) => {
      const rig = await loadRealRig(frame);
      for (const hold of [false, true]) {
        const view = new CharacterView(PLAYER_RIGS[frame], rig.source, rig.clips);
        const light = new FlashlightHold(createFlashlightModel(8));
        light.bind(view.root.children[0]!);
        const aim = aimFromYawPitch(0, -0.1, new Vector3());
        const props = light.model.root.children.filter((o) => 'geometry' in o) as never[];
        let deepest = 0;
        let low = Infinity;
        let high = -Infinity;
        for (let i = 0; i < SETTLE + FRAMES; i++) {
          view.update(GAITS[gait]!, DT);
          light.update(aim, 0, hold, DT, new Vector3(), new Vector3());
          if (i < SETTLE) continue;
          deepest = Math.max(deepest, armPenetration(view.root, SKIN, hold ? props : []));
          const gap = view.groundClearance();
          low = Math.min(low, gap);
          high = Math.max(high, gap);
        }
        expect(deepest, `${hold ? 'holding' : 'arms free'}: deepest clip`).toBeLessThanOrEqual(
          MAX_PENETRATION,
        );
        expect(low, 'lowest sole').toBeGreaterThanOrEqual(GROUND.below);
        expect(high, 'lowest sole').toBeLessThanOrEqual(FLIGHT[gait] ?? GROUND.above);
      }
    },
  );
});

/**
 * The flashlight grip curls the fingers after the mixer. three's mixer skips a bone whose clip
 * value has not changed, so the curl once stacked up frame after frame and the fingers spun
 * round the barrel: the hand "flickered" (#198). Holding still, the fingertips must move no more
 * than the hand they hang from.
 */
describe('held flashlight', () => {
  it('keeps the fingers still on a still hand', async () => {
    const rig = await loadRealRig('MASCULINE');
    const view = new CharacterView(PLAYER_RIGS.MASCULINE, rig.source, rig.clips);
    const light = new FlashlightHold(createFlashlightModel(8));
    light.bind(view.root.children[0]!);
    const aim = aimFromYawPitch(0, -0.05, new Vector3());
    const names = ['HandR', 'Index4R', 'Middle4R', 'Ring4R', 'Pinky4R', 'Thumb3R'];
    const history = names.map(() => [] as Vector3[]);
    let worst = 0;
    for (let i = 0; i < 20; i++) {
      view.update({ mode: 'IDLE', speed: 0, vy: 0 }, 1 / 30);
      light.update(aim, 0, true, 1 / 30, new Vector3(), new Vector3());
      if (i < 10) continue;
      names.forEach((name, n) => {
        const h = history[n]!;
        h.push(view.root.getObjectByName(name)!.getWorldPosition(new Vector3()));
        // Frame-to-frame acceleration: a steady sway is near 0, a spin is centimetres.
        if (h.length >= 3) {
          const [a, b, c] = h.slice(-3) as [Vector3, Vector3, Vector3];
          worst = Math.max(worst, a.clone().add(c).addScaledVector(b, -2).length());
        }
      });
    }
    expect(worst).toBeLessThan(0.002);
  });
});

/**
 * Combat on the real bodies (#40): every combat clip, hit reactions included, keeps the arms out
 * of the body and the character on the ground. Clips that stay on their feet are held by foot
 * contact like the gaits; a death fall leaves the feet, so there the lowest point of
 * the whole body must rest on the ground (`body-ground.ts`): no floating, no sinking.
 */
const COMBAT: Record<string, { action: CombatAction; flinch?: boolean; gait?: LocomotionInput }> = {
  lightAttack: { action: 'LIGHT_ATTACK' },
  heavyAttack: { action: 'HEAVY_ATTACK' },
  block: { action: 'BLOCK' },
  dodge: { action: 'DODGE' },
  stagger: { action: 'STAGGER' },
  defeated: { action: 'DEFEATED' },
  flinch: { action: 'NONE', flinch: true },
  flinchWalking: { action: 'NONE', flinch: true, gait: GAITS.walk },
  // Strafe mode (#231): the guard stays up while the legs side-step under it.
  blockSideStep: { action: 'BLOCK', gait: { ...GAITS.walk!, heading: Math.PI / 2 } },
  blockBackpedal: { action: 'BLOCK', gait: { ...GAITS.walk!, heading: Math.PI } },
};
const ON_BODY = new Set(['defeated']);
/** A dodge springs off the ground: both soles are off it for a moment (m, #310). */
const SPRING = 0.14;
const LIMB_JOINTS = new Set(
  ['LowerLeg', 'Foot', 'LowerArm', 'Hand'].flatMap((b) => [`${b}.L`, `${b}.R`]).concat('Head'),
);

function visibleSkins(root: Object3D): SkinnedMesh[] {
  const out: SkinnedMesh[] = [];
  root.traverseVisible((o) => {
    if ((o as SkinnedMesh).isSkinnedMesh) out.push(o as SkinnedMesh);
  });
  return out;
}

describe.each(BODY_FRAMES)('%s body in combat', (frame) => {
  it('keeps the feet stepping under a block, and the guard as it is standing (#231)', async () => {
    const rig = await loadRealRig(frame);
    const make = () =>
      new CharacterView(PLAYER_RIGS[frame], rig.source, rig.clips, undefined, rig.combatClips);
    const at = (view: CharacterView, name: string) =>
      view.root
        .getObjectByName(PropertyBinding.sanitizeNodeName(name))!
        .getWorldPosition(new Vector3());
    // Each hand's height below the chest: the guard.
    const guard = (view: CharacterView) => {
      view.root.updateMatrixWorld(true);
      const chest = at(view, 'Chest').y;
      return ['Hand.L', 'Hand.R'].map((h) => at(view, h).y - chest);
    };
    const standing = make();
    for (let i = 0; i < SETTLE * 3; i++) standing.update({ ...GAITS.idle!, action: 'BLOCK' }, DT);
    const held = guard(standing);

    const view = make();
    const sideStep: LocomotionInput = { ...GAITS.walk!, heading: Math.PI / 2, action: 'BLOCK' };
    for (let i = 0; i < SETTLE; i++) view.update(sideStep, DT);
    let lo = Infinity;
    let hi = -Infinity;
    let drift = 0;
    for (let i = 0; i < FRAMES; i++) {
      view.update(sideStep, DT);
      // Sideways, the left foot swings out and back across a side-step.
      const x = at(view, 'Foot.L').x;
      lo = Math.min(lo, x);
      hi = Math.max(hi, x);
      guard(view).forEach((d, k) => (drift = Math.max(drift, Math.abs(d - held[k]!))));
    }
    expect(hi - lo, 'left foot side-to-side travel (m)').toBeGreaterThan(0.1);
    expect(drift, 'hands off the standing guard (m)').toBeLessThan(0.05);
  });

  it.each(Object.keys(COMBAT))('%s: grounded, arms clear of the body', async (name) => {
    const rig = await loadRealRig(frame);
    const { action, flinch, gait = GAITS.idle! } = COMBAT[name]!;
    const view = new CharacterView(
      PLAYER_RIGS[frame],
      rig.source,
      rig.clips,
      undefined,
      rig.combatClips,
    );
    view.dodgeTravel = DODGE_TRAVEL;
    for (let i = 0; i < SETTLE; i++) view.update(gait, DT);
    if (flinch) view.flinch();
    const skins = visibleSkins(view.root);
    // Each limb joint's distance from its parent, standing: no clip may pull a limb off the body.
    const bones: Bone[] = [];
    view.root.traverse((o) => {
      if ((o as Bone).isBone && LIMB_JOINTS.has(o.name)) bones.push(o as Bone);
    });
    const at = (b: Object3D) => b.getWorldPosition(new Vector3());
    const length = (b: Bone) => at(b).distanceTo(at(b.parent!));
    view.root.updateMatrixWorld(true);
    const standing = bones.map(length);
    let stretch = 0;
    let deepest = 0;
    let low = Infinity;
    let high = -Infinity;
    // 2.6 s: the longest clip (the death fall) plays through and holds its last pose.
    for (let i = 0; i < 26; i++) {
      view.update({ ...gait, action }, DT);
      deepest = Math.max(deepest, armPenetration(view.root, SKIN));
      view.root.updateMatrixWorld(true);
      bones.forEach((b, j) => (stretch = Math.max(stretch, Math.abs(length(b) - standing[j]!))));
      const gap = ON_BODY.has(name) ? lowestPoint(view.root, skins) : view.groundClearance();
      low = Math.min(low, gap);
      high = Math.max(high, gap);
    }
    expect(deepest, 'deepest clip').toBeLessThanOrEqual(MAX_PENETRATION);
    expect(stretch, 'a bone pulled off its parent (m)').toBeLessThanOrEqual(0.01);
    expect(low, ON_BODY.has(name) ? 'lowest point' : 'lowest sole').toBeGreaterThanOrEqual(
      GROUND.below,
    );
    expect(high, ON_BODY.has(name) ? 'lowest point' : 'lowest sole').toBeLessThanOrEqual(
      name === 'dodge' ? SPRING : gait === GAITS.idle ? GROUND.above : 0.05,
    );
  });
});
