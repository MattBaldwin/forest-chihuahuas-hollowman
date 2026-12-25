/** Something round the player can't walk into: metres. */
export interface Post {
  x: number;
  z: number;
  r: number;
}

/** Where the forest is deep enough to walk in: an oval round the trail, ending before the tower. */
const WOOD = { x: 0, z: -22, rx: 34, rz: 48 };
/** The player's own width, and how early they start to turn. */
const BODY = 0.38;

/**
 * Bends the player's own movement round the trial's trees and back from the edge of its forest
 * (#315). The authority walks the ordinary world and knows neither, so this changes only what the
 * player asks for, before it is sent: where they end up is still the simulation's answer.
 */
export function steer(
  cmd: { moveX: number; moveY: number; yaw: number },
  at: { x: number; z: number },
  posts: readonly Post[],
): void {
  if (cmd.moveX === 0 && cmd.moveY === 0) return;
  const [s, c] = [Math.sin(cmd.yaw), Math.cos(cmd.yaw)];
  let dx = cmd.moveX * c - cmd.moveY * s;
  let dz = -cmd.moveX * s - cmd.moveY * c;
  /** Takes out the part of the movement that goes along (nx, nz). */
  const block = (nx: number, nz: number, push: number) => {
    const into = dx * nx + dz * nz;
    if (into <= 0) return;
    dx -= nx * (into + push);
    dz -= nz * (into + push);
  };
  for (const p of posts) {
    const [px, pz] = [p.x - at.x, p.z - at.z];
    const d = Math.hypot(px, pz);
    const gap = d - p.r - BODY;
    if (gap < 0.12 && d > 1e-3) block(px / d, pz / d, gap < 0 ? 0.3 : 0);
  }
  const [ex, ez] = [(at.x - WOOD.x) / WOOD.rx, (at.z - WOOD.z) / WOOD.rz];
  if (Math.hypot(ex, ez) > 1) {
    const [nx, nz] = [ex / WOOD.rx, ez / WOOD.rz];
    const n = Math.hypot(nx, nz);
    block(nx / n, nz / n, 0);
  }
  const length = Math.max(1, Math.hypot(dx, dz));
  cmd.moveX = (dx * c - dz * s) / length;
  cmd.moveY = (-dx * s - dz * c) / length;
}
