/**
 * Look-dev options for judging characters at gameplay distance (#151): the local player's
 * hairstyle, a second player standing a few metres in front of the camera, and the camp without
 * the placeholder stand-ins (tent, chihuahua, Hollowman), so only the real models are judged.
 *
 * URL: `?hair=<HairStyle>` for the local player, `?other=<HairStyle>` adds the second player
 * (the other body frame) `?otherAt=<metres ahead>,<metres right>` of the local player (default
 * `6,1.4`), turned to face them. `?standins=0` hides the stand-ins.
 */
import { BODY_FRAMES, HAIR_STYLES, type Appearance, type HairStyle } from '@fch/protocol';

export interface GameplayPair {
  hair: HairStyle | null;
  other: HairStyle | null;
  /** Metres ahead of and to the right of the local player. */
  otherAt: { ahead: number; right: number };
  standins: boolean;
}

const hairStyle = (value: string | null): HairStyle | null => {
  const v = value?.toUpperCase() ?? null;
  return v && (HAIR_STYLES as readonly string[]).includes(v) ? (v as HairStyle) : null;
};

export function gameplayPairFromSearch(search: string): GameplayPair {
  const p = new URLSearchParams(search);
  const [ahead, right] = (p.get('otherAt') ?? '').split(',').map(Number);
  return {
    hair: hairStyle(p.get('hair')),
    other: hairStyle(p.get('other')),
    otherAt: {
      ahead: Number.isFinite(ahead) && ahead !== 0 ? (ahead as number) : 6,
      right: Number.isFinite(right) ? (right as number) : 1.4,
    },
    standins: p.get('standins') !== '0',
  };
}

/** The second player's look: the other body frame, with the given hairstyle. */
export function otherAppearance(local: Appearance, hair: HairStyle): Appearance {
  const bodyFrame = BODY_FRAMES.find((f) => f !== local.bodyFrame) ?? local.bodyFrame;
  return { ...local, bodyFrame, hair: { ...local.hair, style: hair } };
}

/**
 * Where the second player stands: `ahead` metres along the local player's facing and `right`
 * metres to their right, turned to face the local player (yaw as `PlayerView` uses it: facing
 * `(-sin yaw, -cos yaw)`).
 */
export function otherPlacement(
  player: { x: number; z: number; yaw: number },
  at: { ahead: number; right: number },
): { x: number; z: number; yaw: number } {
  const fx = -Math.sin(player.yaw);
  const fz = -Math.cos(player.yaw);
  const x = player.x + fx * at.ahead - fz * at.right;
  const z = player.z + fz * at.ahead + fx * at.right;
  const yaw = Math.atan2(x - player.x, z - player.z);
  return { x, z, yaw };
}
