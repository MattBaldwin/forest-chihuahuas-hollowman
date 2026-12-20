/** Named camera set-ups for the look-dev screenshots (`/lookdev?shot=<name>`). */
export interface LookdevShot {
  player: { x: number; z: number; yaw: number; pitch: number };
  flashlight: boolean;
  /** Camera shoulder (+1 right, -1 left). */
  side?: 1 | -1;
  /** A free camera instead of over-the-shoulder (wide shot). */
  camera?: { position: [number, number, number]; target: [number, number, number] };
  /**
   * A free camera placed relative to the player instead: `[right, up, forward]` metres in the
   * player's frame (up from the ground under them), for close-ups that follow the player.
   */
  orbit?: { position: [number, number, number]; target: [number, number, number] };
  /** Walking speed (m/s) the player animates at in place (0 or absent: standing). */
  walk?: number;
}

export const SHOTS = {
  wide: {
    player: { x: 2.4, z: 1.2, yaw: 1.1, pitch: -0.05 },
    flashlight: false,
    camera: { position: [-5.5, 3.6, 8.5], target: [0, 0.4, -2.5] },
  },
  fire: { player: { x: 2.6, z: 2.0, yaw: 0.4, pitch: -0.22 }, flashlight: false },
  hollowman: { player: { x: 0.9, z: 1.7, yaw: 0.6, pitch: 0.06 }, flashlight: false },
  flashlight: { player: { x: -4.5, z: -7.5, yaw: 1.9, pitch: 0.08 }, flashlight: true, side: -1 },
  /** Close on the Hollowman at the treeline: dark chest, eyes his only light. */
  hollowmanClose: {
    player: { x: 2.4, z: 1.2, yaw: 1.1, pitch: -0.05 },
    flashlight: false,
    camera: { position: [-2.3, 2.2, -6.9], target: [-3.2, 1.95, -9.6] },
  },
  /** The treeline around the camp: the mixed late-autumn forest (conifers, bare hardwoods, snags). */
  forest: {
    player: { x: 2.4, z: 1.2, yaw: 1.1, pitch: -0.05 },
    flashlight: false,
    camera: { position: [3, 1.9, 7.5], target: [-6, 5.5, -28] },
  },
  /** The held flashlight from the side, close up: hand, flashlight and the beam leaving the lens. */
  heldClose: {
    player: { x: 3.0, z: 5.5, yaw: Math.PI + 0.5, pitch: -0.05 },
    flashlight: true,
    orbit: { position: [1.35, 1.45, 0.55], target: [0.15, 1.2, 0.45] },
  },
  /** The held flashlight at gameplay distance, three-quarter front: whole body and beam. */
  heldMid: {
    player: { x: 3.0, z: 5.5, yaw: Math.PI + 0.5, pitch: -0.05 },
    flashlight: true,
    orbit: { position: [3.0, 1.7, 2.6], target: [0, 1.0, 1.4] },
  },
  /** The beam from the side, away from the player: the cone through the fog and its pool. */
  beamSide: {
    player: { x: 3.0, z: 5.5, yaw: Math.PI + 0.5, pitch: -0.05 },
    flashlight: true,
    orbit: { position: [5.5, 1.5, 4.5], target: [0, 0.9, 4.5] },
  },
  /** The campfire close up: flames, coals, charred logs and the stone ring. */
  fireClose: {
    player: { x: 2.6, z: 2.0, yaw: 0.4, pitch: -0.22 },
    flashlight: false,
    camera: { position: [1.25, 0.95, 1.55], target: [0, 0.42, 0] },
  },
  /** As `heldMid`, walking: the hold pose layered on the walk cycle. */
  heldWalk: {
    player: { x: 3.0, z: 5.5, yaw: Math.PI + 0.5, pitch: -0.05 },
    flashlight: true,
    orbit: { position: [3.0, 1.7, 2.6], target: [0, 1.0, 1.4] },
    walk: 2.2,
  },
  /**
   * Gameplay distance at the camp (#151), the default over-the-shoulder camera: the fire on the
   * left of the frame, lighting a second player (`?other=`) who faces the camera.
   */
  campFire: { player: { x: 2.5, z: 2.5, yaw: 0, pitch: -0.08 }, flashlight: false },
  /** As `campFire`, out past the fire's light: moonlight only. */
  campMoon: { player: { x: 10, z: 9, yaw: -2.31, pitch: -0.08 }, flashlight: false },
} as const satisfies Record<string, LookdevShot>;

/** Turn an `orbit` offset in a player's frame into a world position. */
export function orbitPoint(
  player: { x: number; y: number; z: number; yaw: number },
  [right, up, forward]: readonly [number, number, number],
): [number, number, number] {
  const fx = -Math.sin(player.yaw);
  const fz = -Math.cos(player.yaw);
  // Right of a player facing (fx, fz) is (-fz, fx).
  return [
    player.x - fz * right + fx * forward,
    player.y + up,
    player.z + fx * right + fz * forward,
  ];
}

export type ShotName = keyof typeof SHOTS;

export function shotFromSearch(search: string): ShotName | null {
  const name = new URLSearchParams(search).get('shot');
  return name && name in SHOTS ? (name as ShotName) : null;
}
