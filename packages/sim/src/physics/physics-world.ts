import type {
  Collider,
  KinematicCharacterController,
  RigidBody,
  Shape,
  World,
} from '@dimforge/rapier3d-compat';
import { requireRapier } from './rapier';
import type {
  HeightfieldData,
  PrimitiveShape,
  StaticPrimitive,
  StaticWorldData,
} from './static-world';

/** Static primitives are grouped into one compound collider per square this wide (metres). */
export const STATIC_CHUNK = 128;

function primitiveShape(R: ReturnType<typeof requireRapier>, s: PrimitiveShape): Shape {
  switch (s.type) {
    case 'BOX':
      return new R.Cuboid(s.halfExtents.x, s.halfExtents.y, s.halfExtents.z);
    case 'SPHERE':
      return new R.Ball(s.radius);
    case 'CAPSULE':
      return new R.Capsule(s.halfHeight, s.radius);
    case 'CYLINDER':
      return new R.Cylinder(s.halfHeight, s.radius);
  }
}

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

/** How fast a character is pushed off a top nobody may stand on (#280), m/s. */
export const SLIDE_OFF_SPEED = 5;
/** How far past such a top's edge a character off the ground cannot move inward, metres. */
export const SLIDE_OFF_KEEP_OUT = 0.4;

/** The top of an upright cylinder nobody may stand on: centre, radius and top height. */
interface NoStandTop {
  x: number;
  z: number;
  radius: number;
  top: number;
}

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
  /** Not-standable tops, in the order the static world added them (#280). */
  private readonly noStand: NoStandTop[] = [];
  readonly character: CharacterConfig;
  /** Raw (wasm) inputs reused by the static queries below; see `StaticQueryScratch`. */
  private query: StaticQueryScratch | null = null;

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
    for (const _ of this.addStaticWorldSteps(data));
  }

  /**
   * `addStaticWorld` one collider at a time: each `next()` adds one heightfield or one chunk's
   * compound and returns. The colliders, and their order, are exactly `addStaticWorld`'s, so a
   * caller can spread the work over several event-loop turns (`buildStaticPhysics`, #149).
   */
  *addStaticWorldSteps(data: StaticWorldData): Generator<void, void, undefined> {
    for (const hf of data.heightfields ?? []) {
      this.addHeightfield(hf);
      yield;
    }
    yield* this.addPrimitiveSteps(data.primitives ?? []);
  }

  /**
   * Add many static primitives as one compound collider per `STATIC_CHUNK` square of the world.
   * Rapier's `step()` costs time per collider even for static ones (≈3 ms for a forest's 23k
   * trunks), so a forest of separate colliders would slow every tick on the server and every
   * prediction replay on the client. A compound keeps each primitive's exact shape, so
   * collisions and ray hits are unchanged, and it finds the parts near a query through its own
   * tree. Grouping follows the input order, so every engine builds the same colliders.
   */
  addPrimitives(primitives: readonly StaticPrimitive[]): void {
    for (const _ of this.addPrimitiveSteps(primitives));
  }

  /** `addPrimitives`, yielding after each collider it creates (see `addStaticWorldSteps`). */
  *addPrimitiveSteps(primitives: readonly StaticPrimitive[]): Generator<void, void, undefined> {
    const R = requireRapier();
    const chunks = new Map<string, StaticPrimitive[]>();
    for (const p of primitives) {
      // Compounds cannot tell which part a character rests on, so keep these tops on the side.
      if (p.standable === false && p.shape.type === 'CYLINDER' && isUpright(p.rotation)) {
        const { radius, halfHeight } = p.shape;
        this.noStand.push({
          x: p.position.x,
          z: p.position.z,
          radius,
          top: p.position.y + halfHeight,
        });
      }
      const key = `${Math.floor(p.position.x / STATIC_CHUNK)},${Math.floor(p.position.z / STATIC_CHUNK)}`;
      const list = chunks.get(key);
      if (list) list.push(p);
      else chunks.set(key, [p]);
    }
    for (const list of chunks.values()) {
      if (list.length === 1) {
        this.addPrimitive(list[0]!);
        yield;
        continue;
      }
      // Parts sit at their absolute positions (the compound at the origin), so every part lands
      // on exactly the same float coordinates as a separate collider would.
      const shapes = list.map((p) => primitiveShape(R, p.shape));
      const positions = list.map((p) => ({ x: p.position.x, y: p.position.y, z: p.position.z }));
      const rotations = list.map((p) => p.rotation ?? { x: 0, y: 0, z: 0, w: 1 });
      this.world.createCollider(R.ColliderDesc.compound(shapes, positions, rotations));
      yield;
    }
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
   * The body is moved to that position at the next `step()`. `wasGrounded` (the
   * character's grounded flag from its last move) picks a level move first
   * (ADR 0064).
   */
  moveCharacter(
    eid: number,
    delta: { x: number; y: number; z: number },
    wasGrounded = false,
  ): CharacterMoveResult {
    const slot = this.characters.get(eid);
    if (!slot) throw new Error(`Entity ${eid} has no character body`);
    this.slideOff(slot, delta);
    let move = { x: 0, y: 0, z: 0 };
    let grounded = false;
    if (wasGrounded && delta.y < 0) {
      // A grounded character first moves level, and snap-to-ground keeps its feet down. Resting
      // on the controller's skin, a sweep that also presses down (gravity) is unreliable: at
      // random sub-millimetre rest heights Rapier stops it dead, or misses the ground and sinks
      // the feet a gravity step into it. Either way the client's prediction, a tick off in that
      // rest height, took the other path (#294, ADR 0064).
      this.controller.computeColliderMovement(slot.collider, { x: delta.x, y: 0, z: delta.z });
      move = this.controller.computedMovement();
      grounded = this.controller.computedGrounded();
    }
    if (!grounded) {
      // In the air, or the level move left the ground (off an edge, or down a slope steeper than
      // the snap reaches): the full move, gravity included, as always.
      this.controller.computeColliderMovement(slot.collider, delta);
      move = this.controller.computedMovement();
      grounded = this.controller.computedGrounded();
    }
    const pos = slot.body.translation();
    const next = { x: pos.x + move.x, y: pos.y + move.y, z: pos.z + move.z };
    // Takes effect at the next step(); characters moved later in the same tick
    // collide with this one's previous position (one tick of latency is fine at 20 Hz).
    slot.body.setNextKinematicTranslation(next);
    return { x: next.x, y: next.y - slot.centerOffset, z: next.z, grounded };
  }

  /**
   * Push a character resting on a top nobody may stand on (#280) outward, toward its edge, at up
   * to `SLIDE_OFF_SPEED`; it then falls off. "Resting" means its feet are at the top (down to a
   * capsule radius below it, when the round bottom sits on the rim) and it is within the top's
   * radius plus its own. Someone standing on the ground beside it is lower than that.
   * Deterministic: only positions and the fixed timestep go in.
   */
  private slideOff(slot: CharacterSlot, delta: { x: number; y: number; z: number }): void {
    if (this.noStand.length === 0) return;
    const pos = slot.body.translation();
    const feet = pos.y - slot.centerOffset;
    const r = this.character.radius;
    for (const t of this.noStand) {
      if (feet > t.top + 0.2 || feet < t.top - r - 0.05) continue;
      const dx = pos.x - t.x;
      const dz = pos.z - t.z;
      const d = Math.hypot(dx, dz);
      // Past the rim by a margin: a capsule bottom resting on the rim corner must drop, too.
      const clear = t.radius + r + 0.1;
      // Coming down beside the top (falling past it, or about to step back up): no moving in, a
      // sprint's step further out than the push, or autostep lifts them back on. On the way up
      // nothing holds them back, so a jump can still carry someone over the fire.
      const keepOut = d < clear + SLIDE_OFF_KEEP_OUT && delta.y <= 0;
      if (d >= clear && !keepOut) continue;
      // Dead centre has no outward direction: go +X, the same on every machine.
      const ux = d > 1e-6 ? dx / d : 1;
      const uz = d > 1e-6 ? dz / d : 0;
      // Walking or sprinting inward cannot hold a character there: drop the inward part first.
      const inward = d < clear || keepOut ? Math.min(0, delta.x * ux + delta.z * uz) : 0;
      const push = d < clear ? Math.min(clear - d, SLIDE_OFF_SPEED * this.world.timestep) : 0;
      delta.x += ux * (push - inward);
      delta.z += uz * (push - inward);
      return;
    }
  }

  /**
   * Whether a character standing with its feet at (`x`, `y`, `z`) would overlap any static
   * collider other than the terrain, with `margin` metres to spare. Spawns use it (#280).
   */
  staticSolidAt(x: number, y: number, z: number, margin = 0): boolean {
    const R = requireRapier();
    const c = this.character;
    const shape = new R.Capsule(c.halfHeight, c.radius + margin);
    const hit = this.world.intersectionWithShape(
      { x, y: y + c.halfHeight + c.radius + margin, z },
      { x: 0, y: 0, z: 0, w: 1 },
      shape,
      undefined,
      undefined,
      undefined,
      undefined,
      (col) => col.parent() === null && col.shape.type !== R.ShapeType.HeightField,
    );
    return hit !== null;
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

  /** The terrain's height alone at (x, z), ignoring everything standing on it (#280). */
  terrainHeightAt(x: number, z: number): number | null {
    const R = requireRapier();
    const terrain = (c: Collider) =>
      c.parent() === null && c.shape.type === R.ShapeType.HeightField;
    return (
      this.castDown(x, z, 1000, 2000, terrain) ??
      this.castDown(x + 1e-3, z + 7e-4, 1000, 2000, terrain)
    );
  }

  private castDown(
    x: number,
    z: number,
    fromY: number,
    maxDist: number,
    // Static geometry only: character capsules are attached to bodies.
    keep: (c: Collider) => boolean = (c) => c.parent() === null,
  ): number | null {
    const R = requireRapier();
    const ray = new R.Ray({ x, y: fromY, z }, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRay(
      ray,
      maxDist,
      true,
      undefined,
      undefined,
      undefined,
      undefined,
      keep,
    );
    return hit ? fromY - hit.timeOfImpact : null;
  }

  /**
   * Sweep a sphere through the **static** world (heightfield and scenery; character capsules are
   * ignored) from (`ox`, `oy`, `oz`) along the unit direction (`dx`, `dy`, `dz`). Returns how far
   * its centre travels before touching anything (0 when it starts touching), or null when it
   * travels `maxDist` freely. Presentation queries (the client's camera collision) use this: it
   * decides nothing in the game, and the broad phase keeps its cost flat as scenery grows.
   *
   * Called every frame, so it goes through Rapier's raw (wasm) query API with inputs made once
   * and reused: the wrapped API builds a wasm-bindgen object for every vector, rotation and shape
   * of every query (~1.5 KB of garbage per cast). Only a hit allocates its one result handle.
   */
  sweepStaticSphere(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number,
    radius: number,
  ): number | null {
    if (!(maxDist > 0)) return null;
    const q = this.scratch();
    if (q.radius !== radius) {
      q.ball.free();
      q.ball = new (requireRapier().Ball)(radius).intoRaw();
      q.radius = radius;
    }
    q.origin.x = ox;
    q.origin.y = oy;
    q.origin.z = oz;
    q.dir.x = dx;
    q.dir.y = dy;
    q.dir.z = dz;
    const w = this.world;
    const hit = w.broadPhase.raw.castShape(
      w.narrowPhase.raw,
      w.bodies.raw,
      w.colliders.raw,
      q.origin,
      q.rotation,
      q.dir,
      q.ball,
      0,
      maxDist,
      true,
      q.onlyFixed,
      undefined,
      undefined,
      undefined,
      undefined as unknown as () => boolean,
    );
    if (!hit) return null;
    hit.getComponents(q.hitBuffer);
    hit.free();
    return q.hitBuffer[0]!;
  }

  /**
   * Cast a ray through the static world (as `sweepStaticSphere`, for a point). Returns the
   * distance to the first hit, or null within `maxDist`.
   */
  castStaticRay(
    ox: number,
    oy: number,
    oz: number,
    dx: number,
    dy: number,
    dz: number,
    maxDist: number,
  ): number | null {
    if (!(maxDist > 0)) return null;
    const q = this.scratch();
    q.origin.x = ox;
    q.origin.y = oy;
    q.origin.z = oz;
    q.dir.x = dx;
    q.dir.y = dy;
    q.dir.z = dz;
    const w = this.world;
    const hit = w.broadPhase.raw.castRay(
      w.narrowPhase.raw,
      w.bodies.raw,
      w.colliders.raw,
      q.origin,
      q.dir,
      maxDist,
      true,
      q.onlyFixed,
      undefined,
      undefined,
      undefined,
      undefined as unknown as () => boolean,
    );
    if (!hit) return null;
    const toi = hit.timeOfImpact();
    hit.free();
    return toi;
  }

  private scratch(): StaticQueryScratch {
    if (this.query) return this.query;
    const R = requireRapier();
    this.query = {
      origin: R.VectorOps.intoRaw({ x: 0, y: 0, z: 0 }),
      dir: R.VectorOps.intoRaw({ x: 0, y: -1, z: 0 }),
      rotation: R.RotationOps.intoRaw({ x: 0, y: 0, z: 0, w: 1 }),
      ball: new R.Ball(0.25).intoRaw(),
      radius: 0.25,
      hitBuffer: new Float32Array(16),
      onlyFixed: R.QueryFilterFlags.ONLY_FIXED,
    };
    return this.query;
  }

  dispose(): void {
    if (this.query) {
      const q = this.query;
      for (const raw of [q.origin, q.dir, q.rotation, q.ball]) raw.free();
      this.query = null;
    }
    this.world.free();
    this.characters.clear();
  }
}

type RapierModule = ReturnType<typeof requireRapier>;

/** Raw (wasm) query inputs, made once per world and mutated in place for each query. */
interface StaticQueryScratch {
  origin: ReturnType<RapierModule['VectorOps']['intoRaw']>;
  dir: ReturnType<RapierModule['VectorOps']['intoRaw']>;
  rotation: ReturnType<RapierModule['RotationOps']['intoRaw']>;
  ball: ReturnType<InstanceType<RapierModule['Ball']>['intoRaw']>;
  radius: number;
  /** Receives a shape-cast hit's components: [0] is the time of impact. */
  hitBuffer: Float32Array;
  onlyFixed: number;
}

/** Whether a rotation leaves +Y up: absent, or a turn about +Y only. */
function isUpright(q: StaticPrimitive['rotation']): boolean {
  return !q || (q.x === 0 && q.z === 0);
}
