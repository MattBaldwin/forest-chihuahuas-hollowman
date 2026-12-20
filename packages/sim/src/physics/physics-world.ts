import type {
  Collider,
  KinematicCharacterController,
  RigidBody,
  World,
} from '@dimforge/rapier3d-compat';
import { requireRapier } from './rapier';
import type { HeightfieldData, StaticPrimitive, StaticWorldData } from './static-world';

/** Tunables for the kinematic character controller. Values are agent-chosen starting points. */
export interface CharacterConfig {
  radius: number;
  /** Half the length of the capsule's cylindrical part. Total height = 2 × (halfHeight + radius). */
  halfHeight: number;
  /** Gap kept between the character and obstacles. */
  skinOffset: number;
  maxSlopeClimbRadians: number;
  minSlopeSlideRadians: number;
  /** Highest step climbed automatically, and the minimum free width on top of it. */
  autostepMaxHeight: number;
  autostepMinWidth: number;
  /** Distance within which the character sticks to the ground when walking down slopes. */
  snapToGround: number;
}

export const DEFAULT_CHARACTER: CharacterConfig = {
  radius: 0.35,
  halfHeight: 0.55,
  skinOffset: 0.02,
  maxSlopeClimbRadians: (45 * Math.PI) / 180,
  minSlopeSlideRadians: (50 * Math.PI) / 180,
  autostepMaxHeight: 0.35,
  autostepMinWidth: 0.2,
  snapToGround: 0.3,
};

export const GRAVITY = -20;

interface CharacterSlot {
  body: RigidBody;
  collider: Collider;
  /** Offset from feet (Transform position) to the capsule centre. */
  centerOffset: number;
}

export interface CharacterMoveResult {
  x: number;
  y: number;
  z: number;
  grounded: boolean;
}

/**
 * The sim's physics world: static colliders from worldgen, kinematic character
 * capsules for players (and later enemies), and the character controller.
 * Positions passed in and out are **feet** positions (bottom of the capsule),
 * matching the sim's Transform.
 */
export class PhysicsWorld {
  readonly world: World;
  private readonly controller: KinematicCharacterController;
  private readonly characters = new Map<number, CharacterSlot>();
  readonly character: CharacterConfig;

  constructor(dt: number, character: CharacterConfig = DEFAULT_CHARACTER) {
    const R = requireRapier();
    this.character = character;
    this.world = new R.World({ x: 0, y: GRAVITY, z: 0 });
    this.world.timestep = dt;
    this.controller = this.world.createCharacterController(character.skinOffset);
    this.controller.setUp({ x: 0, y: 1, z: 0 });
    this.controller.setSlideEnabled(true);
    this.controller.setMaxSlopeClimbAngle(character.maxSlopeClimbRadians);
    this.controller.setMinSlopeSlideAngle(character.minSlopeSlideRadians);
    this.controller.enableAutostep(character.autostepMaxHeight, character.autostepMinWidth, false);
    this.controller.enableSnapToGround(character.snapToGround);
  }

  addStaticWorld(data: StaticWorldData): void {
    for (const hf of data.heightfields ?? []) this.addHeightfield(hf);
    for (const p of data.primitives ?? []) this.addPrimitive(p);
  }

  addHeightfield(hf: HeightfieldData): Collider {
    const R = requireRapier();
    const { rows, cols, cellSize } = hf;
    if (hf.heights.length !== (rows + 1) * (cols + 1)) {
      throw new RangeError(
        `Heightfield needs ${(rows + 1) * (cols + 1)} samples, got ${hf.heights.length}`,
      );
    }
    // Rapier wants column-major (index = col × (rows + 1) + row) with rows along Z.
    const heights = new Float32Array((rows + 1) * (cols + 1));
    for (let row = 0; row <= rows; row++) {
      for (let col = 0; col <= cols; col++) {
        heights[col * (rows + 1) + row] = hf.heights[row * (cols + 1) + col] as number;
      }
    }
    const desc = R.ColliderDesc.heightfield(rows, cols, heights, {
      x: cols * cellSize,
      y: 1,
      z: rows * cellSize,
    }).setTranslation(hf.centerX, 0, hf.centerZ);
    return this.world.createCollider(desc);
  }

  addPrimitive(p: StaticPrimitive): Collider {
    const R = requireRapier();
    const s = p.shape;
    let desc;
    switch (s.type) {
      case 'BOX':
        desc = R.ColliderDesc.cuboid(s.halfExtents.x, s.halfExtents.y, s.halfExtents.z);
        break;
      case 'SPHERE':
        desc = R.ColliderDesc.ball(s.radius);
        break;
      case 'CAPSULE':
        desc = R.ColliderDesc.capsule(s.halfHeight, s.radius);
        break;
      case 'CYLINDER':
        desc = R.ColliderDesc.cylinder(s.halfHeight, s.radius);
        break;
    }
    desc.setTranslation(p.position.x, p.position.y, p.position.z);
    if (p.rotation) desc.setRotation(p.rotation);
    return this.world.createCollider(desc);
  }

  addCharacter(eid: number, feet: { x: number; y: number; z: number }): void {
    if (this.characters.has(eid)) throw new Error(`Entity ${eid} already has a character body`);
    const R = requireRapier();
    const centerOffset = this.character.halfHeight + this.character.radius;
    const body = this.world.createRigidBody(
      R.RigidBodyDesc.kinematicPositionBased().setTranslation(
        feet.x,
        feet.y + centerOffset,
        feet.z,
      ),
    );
    const collider = this.world.createCollider(
      R.ColliderDesc.capsule(this.character.halfHeight, this.character.radius),
      body,
    );
    this.characters.set(eid, { body, collider, centerOffset });
  }

  removeCharacter(eid: number): void {
    const slot = this.characters.get(eid);
    if (!slot) return;
    this.world.removeRigidBody(slot.body);
    this.characters.delete(eid);
  }

  hasCharacter(eid: number): boolean {
    return this.characters.has(eid);
  }

  /** Teleport a character (spawn, respawn, reconciliation). */
  setCharacterPosition(eid: number, feet: { x: number; y: number; z: number }): void {
    const slot = this.characters.get(eid);
    if (!slot) throw new Error(`Entity ${eid} has no character body`);
    const t = { x: feet.x, y: feet.y + slot.centerOffset, z: feet.z };
    slot.body.setTranslation(t, true);
    slot.body.setNextKinematicTranslation(t);
    // The controller moves from the collider's position, which otherwise only syncs from the
    // body at the next step(); move it now so a move right after a teleport starts here.
    slot.collider.setTranslation(t);
  }

  /**
   * Move a character by a desired translation, resolving collisions, slopes,
   * steps and ground snapping. Returns the new feet position and grounded flag.
   * The body is moved to that position at the next `step()`.
   */
  moveCharacter(eid: number, delta: { x: number; y: number; z: number }): CharacterMoveResult {
    const slot = this.characters.get(eid);
    if (!slot) throw new Error(`Entity ${eid} has no character body`);
    this.controller.computeColliderMovement(slot.collider, delta);
    const move = this.controller.computedMovement();
    const grounded = this.controller.computedGrounded();
    const pos = slot.body.translation();
    const next = { x: pos.x + move.x, y: pos.y + move.y, z: pos.z + move.z };
    // Takes effect at the next step(); characters moved later in the same tick
    // collide with this one's previous position (one tick of latency is fine at 20 Hz).
    slot.body.setNextKinematicTranslation(next);
    return { x: next.x, y: next.y - slot.centerOffset, z: next.z, grounded };
  }

  /** Advance the physics world one fixed step. */
  step(): void {
    this.world.step();
  }

  /** Cast a ray down from (x, fromY, z); returns the hit height or null. Useful for spawning on terrain. */
  groundHeightAt(x: number, z: number, fromY = 1000, maxDist = 2000): number | null {
    // A ray exactly through a heightfield vertex can slip between its triangles; nudge it.
    return this.castDown(x, z, fromY, maxDist) ?? this.castDown(x + 1e-3, z + 7e-4, fromY, maxDist);
  }

  private castDown(x: number, z: number, fromY: number, maxDist: number): number | null {
    const R = requireRapier();
    const ray = new R.Ray({ x, y: fromY, z }, { x: 0, y: -1, z: 0 });
    // Static geometry only: character capsules are attached to bodies.
    const hit = this.world.castRay(
      ray,
      maxDist,
      true,
      undefined,
      undefined,
      undefined,
      undefined,
      (c) => c.parent() === null,
    );
    return hit ? fromY - hit.timeOfImpact : null;
  }

  dispose(): void {
    this.world.free();
    this.characters.clear();
  }
}
