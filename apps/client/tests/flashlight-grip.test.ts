/**
 * The held flashlight's grip on the real player bodies (#211 targets): in idle, walk and aim
 * frames the wrist stays roughly neutral, no finger passes into the barrel, and the fist closes
 * round the middle of the barrel, not the tail.
 */
import { type Object3D, PropertyBinding, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { BODY_FRAMES } from '@fch/protocol';
import { CharacterView } from '../src/characters/character-view';
import { FlashlightHold } from '../src/characters/flashlight-hold';
import type { LocomotionInput } from '../src/characters/locomotion';
import { aimFromYawPitch } from '../src/characters/player-flashlight';
import { PLAYER_RIGS } from '../src/characters/rigs';
import { createFlashlightModel, FLASHLIGHT_LENGTH } from '../src/engine/lighting/flashlight-model';
import { loadRealRig } from './fixtures/real-rig';

const IDLE: LocomotionInput = { mode: 'IDLE', speed: 0, vy: 0 };
const WALK: LocomotionInput = { mode: 'WALK', speed: 3.6, vy: 0 };
const CASES: [string, LocomotionInput, number][] = [
  ['idle', IDLE, -0.1],
  ['walk', WALK, -0.1],
  ['aim up', IDLE, 0.35],
  ['aim down, walking', WALK, -0.5],
];
/** The barrel's radius (metres) and the most a finger's centre line may sit inside a finger's
 * half-thickness of it. */
const BARREL_RADIUS = 0.0125;
const FINGER_HALF = 0.006;
/** Wrist: the hand's line (wrist to middle knuckle) against the forearm's. */
const MAX_WRIST_DEG = 20;

const bone = (root: Object3D, name: string): Object3D =>
  (root.getObjectByName(name) ?? root.getObjectByName(PropertyBinding.sanitizeNodeName(name)))!;
const at = (o: Object3D) => o.getWorldPosition(new Vector3());

describe.each(BODY_FRAMES)('%s body', (frame) => {
  it.each(CASES)(
    '%s: neutral wrist, fingers round the middle of the barrel',
    async (_, gait, pitch) => {
      const rig = await loadRealRig(frame);
      const view = new CharacterView(PLAYER_RIGS[frame], rig.source, rig.clips);
      const light = new FlashlightHold(createFlashlightModel(8));
      light.bind(view.root.children[0]!);
      const aim = aimFromYawPitch(0, pitch, new Vector3());
      for (let i = 0; i < 15; i++) {
        view.update(gait, 0.1);
        light.update(aim, 0, true, 0.1, new Vector3(), new Vector3());
        if (i < 5) continue;
        view.root.updateMatrixWorld(true);
        const r = view.root;
        const elbow = at(bone(r, 'LowerArm.R'));
        const wrist = at(bone(r, 'Hand.R'));
        const knuckle = at(bone(r, 'Middle2.R'));
        const fore = wrist.clone().sub(elbow).normalize();
        const hand = knuckle.clone().sub(wrist).normalize();
        expect(Math.acos(Math.min(1, fore.dot(hand))) * (180 / Math.PI)).toBeLessThan(
          MAX_WRIST_DEG,
        );

        const tail = at(light.model.root);
        const axis = new Vector3(0, 1, 0).transformDirection(light.model.root.matrixWorld);
        const along: number[] = [];
        for (const f of ['Index', 'Middle', 'Ring', 'Pinky']) {
          for (const j of [2, 3, 4]) {
            const v = at(bone(r, `${f}${j}.R`)).sub(tail);
            const t = v.dot(axis);
            const off = v.addScaledVector(axis, -t).length();
            expect(off, `${f}${j} off the barrel axis`).toBeGreaterThan(
              BARREL_RADIUS + FINGER_HALF,
            );
            if (j === 2) along.push(t / FLASHLIGHT_LENGTH);
          }
        }
        // The four knuckles sit across the middle of the barrel: not at the tail, not on the head.
        expect(Math.min(...along)).toBeGreaterThan(0.15);
        expect(Math.max(...along)).toBeLessThan(0.65);
      }
    },
  );
});
