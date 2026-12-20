import { AnimationClip, Bone, Group, VectorKeyframeTrack } from 'three';
import { PLACEHOLDER_RIG, type CharacterRig } from '../../src/characters/rigs';

/** A tiny skeleton (body, leg, arm) with one clip per locomotion source, for character tests. */
export function testRig(): { rig: CharacterRig; root: Group; animations: AnimationClip[] } {
  const root = new Group();
  const body = new Bone();
  body.name = 'Body';
  body.position.set(0, 1, 0);
  const leg = new Bone();
  leg.name = 'UpperLeg.L';
  const arm = new Bone();
  arm.name = 'Arm';
  body.add(leg, arm);
  root.add(body);
  const clip = (name: string, y: number) =>
    new AnimationClip(name, 1, [
      new VectorKeyframeTrack('Body.position', [0, 1], [0, y, 0, 0, y, 0]),
    ]);
  const animations = [clip('Idle', 1), clip('Walk', 1.01), clip('Run', 1.02), clip('Jump', 1.5)];
  const rig: CharacterRig = {
    asset: 'models/test',
    scale: 1,
    facing: 0,
    clips: {
      idle: { clip: 'Idle' },
      walk: { clip: 'Walk' },
      run: { clip: 'Run' },
      sprint: { clip: 'Run', rate: 1.2 },
      crouchIdle: { clip: 'Idle', pose: { translate: { Body: { x: 0, y: -0.5, z: 0 } } } },
      crouchWalk: { clip: 'Walk', pose: { translate: { Body: { x: 0, y: -0.5, z: 0 } } } },
      jump: { clip: 'Jump', once: true },
      fall: { clip: 'Jump', holdAt: 0.5 },
    },
    appearance: PLACEHOLDER_RIG.appearance,
  };
  return { rig, root, animations };
}
