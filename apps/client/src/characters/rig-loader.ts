import type { AnimationClip, Object3D } from 'three';
import type { AssetManager } from '../assets/asset-manager';
import type { GLTF } from '../assets/three-loaders';
import { resolveRigClips } from './character-view';
import type { LocomotionState } from './locomotion';
import { hipAtStart, retargetClip } from './retarget';
import type { CharacterRig } from './rigs';

export interface LoadedRig {
  /** The model to clone per character. */
  source: Object3D;
  clips: Record<LocomotionState, AnimationClip>;
}

/** Every asset a rig needs: its model, and the GLB its clips come from if separate. */
export function rigAssets(rig: CharacterRig): string[] {
  return rig.animations ? [rig.asset, rig.animations.asset] : [rig.asset];
}

/** Clips per loaded model: retargeting runs once, however many scenes load the rig. */
const resolved = new WeakMap<Object3D, Record<LocomotionState, AnimationClip>>();

/** The clips a rig plays, retargeted from its animation source when it has one. */
export function rigClips(
  rig: CharacterRig,
  model: GLTF,
  animationSource?: GLTF,
): Record<LocomotionState, AnimationClip> {
  const cached = resolved.get(model.scene);
  if (cached) return cached;
  let animations = model.animations;
  if (rig.animations) {
    if (!animationSource) throw new Error(`Rig ${rig.asset} needs ${rig.animations.asset}`);
    const { hip, inPlace = [], rest } = rig.animations;
    const restClip = animationSource.animations.find((a) => a.name === rest);
    if (!restClip) throw new Error(`${rig.animations.asset} has no rest clip "${rest}"`);
    const sourceHipRest = hipAtStart(animationSource.scene, restClip, hip);
    const names = new Set(Object.values(rig.clips).map((c) => c.clip));
    animations = [...names].map((name) => {
      const clip = animationSource.animations.find((a) => a.name === name);
      if (!clip) throw new Error(`${rig.animations!.asset} has no clip "${name}"`);
      return retargetClip(model.scene, animationSource.scene, clip, {
        hip,
        inPlace: inPlace.includes(name),
        sourceHipRest,
      });
    });
  }
  const clips = resolveRigClips(rig, model.scene, animations);
  resolved.set(model.scene, clips);
  return clips;
}

/** Acquire a rig's assets and resolve its clips. Pair with `releaseRig`. */
export async function loadRig(assets: AssetManager, rig: CharacterRig): Promise<LoadedRig> {
  const [model, animationSource] = await Promise.all(
    rigAssets(rig).map((ref) => assets.acquire<GLTF>(ref)),
  );
  return { source: model!.scene, clips: rigClips(rig, model!, animationSource) };
}

export function releaseRig(assets: AssetManager, rig: CharacterRig): void {
  for (const ref of rigAssets(rig)) assets.release(ref);
}
