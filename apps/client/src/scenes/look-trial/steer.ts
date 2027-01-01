/** Something round the player can't walk into: metres. */
export interface Post {
  x: number;
  z: number;
  r: number;
  /** Its height. */
  h: number;
  /** Its drawn shape stops whoever walks up to it, not this (`Standing`). */
  shaped?: true;
  /** A trunk, this thick to its bark (m): `r` keeps what is laid round it off its roots. */
  bark?: number;
}

/** The same with corners, a tent or a log: half its width and half its depth, turned by `yaw`. */
export interface Slab {
  x: number;
  z: number;
  yaw: number;
  w: number;
  d: number;
  h: number;
  shaped?: true;
  /** One goes into it: from inside it hides nothing. */
  hollow?: true;
}

/** Where the forest is deep enough to walk in: an oval round the trail, ending before the tower. */
export const WOOD = { x: 0, z: -22, rx: 34, rz: 50 };
/** How far past its closed edge a point is (m), under 0 inside. */
export function pastEdge(x: number, z: number): number {
  const [dx, dz] = [x - WOOD.x, z - WOOD.z];
  const k = Math.hypot(dx / WOOD.rx, dz / WOOD.rz);
  return k < 1e-3 ? -WOOD.rx : Math.hypot(dx, dz) * (1 - 1 / k);
}
/** The player's own width, and how early they start to turn. */
const BODY = 0.38;

/**
 * Bends the player's own movement round the trial's trees, tents and rocks and back from the edge of its forest
 * (#315). The authority walks the ordinary world and knows neither, so this changes only what the
 * player asks for, before it is sent: where they end up is still the simulation's answer.
 */
export function steer(
  cmd: { moveX: number; moveY: number; yaw: number },
  at: { x: number; z: number },
  posts: readonly Post[],
  slabs: readonly Slab[] = [],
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
  for (const p of slabs) {
    const [sin, cos] = [Math.sin(p.yaw), Math.cos(p.yaw)];
    const [x, z] = [at.x - p.x, at.z - p.z];
    // In its own measure: from the nearest place on its outline to the player.
    const [u, v] = [x * cos - z * sin, x * sin + z * cos];
    const [over, past] = [Math.abs(u) - p.w, Math.abs(v) - p.d];
    let [nu, nv] = [Math.max(0, over) * Math.sign(u), Math.max(0, past) * Math.sign(v)];
    let gap = Math.hypot(nu, nv);
    if (gap < 1e-6) {
      // Inside it: out by the nearest side.
      gap = Math.max(over, past);
      [nu, nv] = over > past ? [Math.sign(u) || 1, 0] : [0, Math.sign(v) || 1];
    }
    if (gap - BODY >= 0.12) continue;
    const n = Math.hypot(nu, nv);
    [nu, nv] = [nu / n, nv / n];
    block(-(nu * cos + nv * sin), -(nv * cos - nu * sin), gap < BODY ? 0.3 : 0);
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
