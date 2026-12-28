import { BODY_FRAMES, type BodyFrame } from '@fch/protocol';
import type { AnimationClip, Object3D, Texture } from 'three';
import type { AssetManager } from '../assets/asset-manager';
import type { GLTF } from '../assets/three-loaders';
import { resolveCombatClips, resolveRigClips } from './character-view';
import { COMBAT_CLIPS, type CombatClip } from './combat-pose';
import type { LocomotionState } from './locomotion';
import { groundToBody, layLegs } from './body-ground';
import { hipAtStart, retargetClip } from './retarget';
import { buildGaitClips } from './gait';
import { buildCapturedSwings } from './captured-swing';
import type { SwingClip } from './swing';
import { PLAYER_RIGS, type CharacterRig } from './rigs';
import { loadSimplifier, prepareLowDetail, setLowDetail } from './low-detail';
import { applySurfaces, prepareDetailMap } from './surfaces';

export interface LoadedRig {
  /** The model to clone per character. */
  source: Object3D;
  clips: Record<LocomotionState, AnimationClip>;
  /** Combat clips (#40), when the rig has them. */
  combatClips?: Record<CombatClip, AnimationClip>;
  /** The clip whose first frame the authored gaits start from (their neutral pose). */
  neutral?: AnimationClip;
  /** Authored swings (#310), by motion name, when the rig has authored gaits. */
  swings?: Readonly<Record<string, SwingClip>>;
}

/** The detail maps a rig's surfaces use (each once). */
export function rigTextures(rig: CharacterRig): string[] {
  const surfaces = Object.values(rig.appearance.surfaces ?? {});
  return [...new Set(surfaces.flatMap((s) => (s.macro ? [s.detail, s.macro.detail] : [s.detail])))];
}

/**
 * Every asset a rig needs: its model, the GLB its clips come from if separate, and its surface
 * detail maps.
 */
export function rigAssets(rig: CharacterRig): string[] {
  const models = rig.animations ? [rig.asset, rig.animations.asset] : [rig.asset];
  return [...models, ...rigTextures(rig)];
}

/** Models whose materials already carry their surfaces (clones share them). */
const surfaced = new WeakSet<Object3D>();

/** A rig's resolved clips: locomotion, and combat when the rig has it. */
export type RigClips = Pick<LoadedRig, 'clips' | 'combatClips' | 'neutral' | 'swings'>;

/** Thigh, shin and foot of each leg, on every body with a death fall. */
const LEGS = ['L', 'R'].map((s) => [`UpperLeg.${s}`, `LowerLeg.${s}`, `Foot.${s}`]);

/** Clips per loaded model: retargeting runs once, however many scenes load the rig. */
const resolved = new WeakMap<Object3D, RigClips>();

/** The clips a rig plays, retargeted from its animation source when it has one. */
export function rigClips(rig: CharacterRig, model: GLTF, animationSource?: GLTF): RigClips {
  const cached = resolved.get(model.scene);
  if (cached) return cached;
  let animations = model.animations;
  let neutral: AnimationClip | undefined;
  let swings: Readonly<Record<string, SwingClip>> | undefined;
  if (rig.animations) {
    if (!animationSource) throw new Error(`Rig ${rig.asset} needs ${rig.animations.asset}`);
    const { hip, inPlace = [], groundedInPlace = [], rest, withHip = [] } = rig.animations;
    const restClip = animationSource.animations.find((a) => a.name === rest);
    if (!restClip) throw new Error(`${rig.animations.asset} has no rest clip "${rest}"`);
    const sourceHipRest = hipAtStart(animationSource.scene, restClip, hip);
    const authored = new Set(rig.gaits?.map((g) => g.name));
    for (const s of rig.stances ?? []) authored.add(s.name);
    const names = new Set(
      [...Object.values(rig.clips), ...Object.values(rig.combatClips ?? {})]
        .map((c) => c.clip)
        .filter((name) => !authored.has(name)),
    );
    // The gaits and the stances are authored from it, played or not.
    if (rig.gaits?.length) names.add(rest);
    animations = [...names].map((name) => {
      const clip = animationSource.animations.find((a) => a.name === name);
      if (!clip) throw new Error(`${rig.animations!.asset} has no clip "${name}"`);
      return retargetClip(model.scene, animationSource.scene, clip, {
        hip,
        withHip,
        inPlace: inPlace.includes(name)
          ? true
          : groundedInPlace.includes(name)
            ? 'HORIZONTAL'
            : false,
        sourceHipRest,
      });
    });
  }
  if (rig.gaits?.length) {
    // Authored on this skeleton, from the pose its idle starts in (#231).
    neutral = animations.find((a) => a.name === rig.animations?.rest);
    animations = [
      ...animations,
      ...buildGaitClips(model.scene, rig.gaits, {
        scale: rig.scale,
        ...(neutral ? { neutral } : {}),
        riders: rig.animations?.withHip ?? [],
        armSpread: rig.armSpread ?? 0,
        stances: rig.stances ?? [],
      }),
    ];
    swings = buildCapturedSwings(model.scene, {
      scale: rig.scale,
      ...(neutral ? { neutral } : {}),
      riders: rig.animations?.withHip ?? [],
      armSpread: rig.armSpread ?? 0,
      idle: animations.find((a) => a.name === rig.stances?.[0]?.name),
    });
  }
  const clips = resolveRigClips(rig, model.scene, animations);
  const combatClips = resolveCombatClips(rig, model.scene, animations);
  // Clips that leave the feet are fitted to the ground as they play, pose offsets included.
  const bodyContact = rig.animations?.bodyContact ?? [];
  if (combatClips && rig.combatClips) {
    for (const clip of COMBAT_CLIPS) {
      if (bodyContact.includes(rig.combatClips[clip].clip))
        combatClips[clip] = groundToBody(
          model.scene,
          clip === 'defeated'
            ? layLegs(model.scene, combatClips[clip], 'Chest', LEGS)
            : combatClips[clip],
        );
    }
  }
  const out: RigClips = {
    clips,
    ...(combatClips ? { combatClips } : {}),
    ...(neutral ? { neutral } : {}),
    ...(swings ? { swings } : {}),
  };
  resolved.set(model.scene, out);
  return out;
}

/** Acquire a rig's assets and resolve its clips. Pair with `releaseRig`. */
export async function loadRig(assets: AssetManager, rig: CharacterRig): Promise<LoadedRig> {
  const textureRefs = rigTextures(rig);
  const [loaded, maps] = await Promise.all([
    Promise.all(
      rigAssets(rig)
        .filter((ref) => !textureRefs.includes(ref))
        .map((ref) => assets.acquire<GLTF>(ref)),
    ),
    Promise.all(textureRefs.map((ref) => assets.acquire<Texture>(ref))),
  ]);
  const [model, animationSource] = loaded;
  if (rig.appearance.surfaces && !surfaced.has(model!.scene)) {
    const byRef = new Map(textureRefs.map((ref, i) => [ref, prepareDetailMap(maps[i]!)]));
    applySurfaces(model!.scene, rig.appearance.surfaces, byRef);
    surfaced.add(model!.scene);
  }
  return { source: model!.scene, ...rigClips(rig, model!, animationSource) };
}

export function releaseRig(assets: AssetManager, rig: CharacterRig): void {
  for (const ref of rigAssets(rig)) assets.release(ref);
}

/** Both player bodies, loaded. */
export type LoadedPlayerRigs = Readonly<Record<BodyFrame, LoadedRig>>;

/** Every asset the player bodies need (each listed once). */
export function playerRigAssets(): string[] {
  return [...new Set(BODY_FRAMES.flatMap((frame) => rigAssets(PLAYER_RIGS[frame])))];
}

/**
 * Load both player bodies: any player can change frame, and remote players use either.
 * `lowDetail` (the LOW preset) draws the lighter meshes of `low-detail.ts`; clones share the
 * geometry, so set it before any character is built.
 */
export async function loadPlayerRigs(
  assets: AssetManager,
  options: { lowDetail?: boolean } = {},
): Promise<LoadedPlayerRigs> {
  const [loaded, simplify] = await Promise.all([
    Promise.all(BODY_FRAMES.map((frame) => loadRig(assets, PLAYER_RIGS[frame]))),
    options.lowDetail ? loadSimplifier() : null,
  ]);
  BODY_FRAMES.forEach((frame, i) => {
    const { source } = loaded[i]!;
    const surfaces = PLAYER_RIGS[frame].appearance.surfaces ?? {};
    if (simplify) prepareLowDetail(source, surfaces, simplify);
    setLowDetail(source, options.lowDetail ?? false);
  });
  return Object.fromEntries(BODY_FRAMES.map((frame, i) => [frame, loaded[i]!])) as Record<
    BodyFrame,
    LoadedRig
  >;
}

export function releasePlayerRigs(assets: AssetManager): void {
  for (const frame of BODY_FRAMES) releaseRig(assets, PLAYER_RIGS[frame]);
}
