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
    case 'HULL':
      return new R.ConvexPolyhedron(Float32Array.from(s.points), null);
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
  /**
   * The width tried next by someone on the ground who gets no further. A log met head-on needs the
   * narrow step; met at a slant, that much ahead is still its steep side, and they slid along it (#483).
   */
  autostepSlantWidth: number;
  /** Distance within which the character sticks to the ground when walking down slopes. */
  snapToGround: number;
}

type Vec = { x: number; y: number; z: number };

/** Getting less than this much of the way they wanted, a walker is held up by something. */
const HELD_UP = 0.9;
/** And less than this much, they get nowhere. */
const NOWHERE = 0.25;
/** A walker who gets this little of their stride, whichever way, as good as stands still. */
const STUCK = 0.1;
/** What leans no further than this is a wall: so much of its normal is level. */
const WALL = 0.7;
/** How far off it a walker is kept who slides along it. */
const OFF = 0.001;

export const DEFAULT_CHARACTER: CharacterConfig = {
  radius: 0.35,
  halfHeight: 0.55,
  skinOffset: 0.02,
  maxSlopeClimbRadians: (45 * Math.PI) / 180,
  minSlopeSlideRadians: (50 * Math.PI) / 180,
  autostepMaxHeight: 0.35,
  autostepMinWidth: 0.2,
  autostepSlantWidth: 0.3,
  snapToGround: 0.3,
};

export const GRAVITY = -20;

interface CharacterSlot {
  body: RigidBody;
  collider: Collider;
  /** Offset from feet (Transform position) to the capsule centre. */
  centerOffset: number;
  /** The capsule's radius, m. */
  radius: number;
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
/*
 * Rapier interaction groups: memberships in the high 16 bits, the groups it meets in the low 16.
 * A query meets a collider when each one's memberships are in the other's filter. Colliders are in
 * every group by default; characters' capsules are in the CHARACTER group alone, and character moves
 * filter that group out: they meet only the static world, which the client has too. What keeps
 * players and enemies apart is the soft push (`soft-bodies`, #331); players pass through each other.
 */
const CHARACTER_GROUP = 0x0002;
const CHARACTER_COLLIDER_GROUPS = (CHARACTER_GROUP << 16) | 0xffff;
const CHARACTER_MOVE_GROUPS = ((0xffff << 16) | (0xffff & ~CHARACTER_GROUP)) >>> 0;

export class PhysicsWorld {
  readonly world: World;
  private readonly controller: KinematicCharacterController;
  private readonly characters = new Map<number, CharacterSlot>();
  readonly character: CharacterConfig;
  /** Raw (wasm) inputs reused by the static queries below; see `StaticQueryScratch`. */
  private query: StaticQueryScratch | null = null;
  /**
   * Counts every change to the static world: a collider added or removed through this class.
   * The character motor wakes every resting body when it changes (#381), so the static world is
   * changed only here, never through `world` directly.
   */
  staticEpoch = 0;
  /**
   * Whether the character motor may skip bodies at rest (#381). On in play; tests and the bench
   * switch it off to compare a run without the skip.
   */
  restBodies = true;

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
      this.staticEpoch++;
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
    this.staticEpoch++;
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
      case 'HULL':
        desc = R.ColliderDesc.convexHull(Float32Array.from(s.points));
        if (!desc) throw new RangeError('A hull needs points that span a volume');
        break;
    }
    desc.setTranslation(p.position.x, p.position.y, p.position.z);
    if (p.rotation) desc.setRotation(p.rotation);
    this.staticEpoch++;
    return this.world.createCollider(desc);
  }

  /** Remove a static collider (from `addPrimitive` or `addHeightfield`): a door or wall gone. */
  removeStatic(collider: Collider): void {
    this.world.removeCollider(collider, true);
    this.staticEpoch++;
  }

  /** A character capsule's radius, m, or undefined if the entity has none. */
  characterRadius(eid: number): number | undefined {
    return this.characters.get(eid)?.radius;
  }

  /**
   * Give an entity a character capsule standing at `feet`. `shape` sizes it (an enemy's body,
   * #44); players use the controller's configured capsule.
   */
  addCharacter(
    eid: number,
    feet: { x: number; y: number; z: number },
    shape: { radius: number; halfHeight: number } = this.character,
  ): void {
    if (this.characters.has(eid)) throw new Error(`Entity ${eid} already has a character body`);
    const R = requireRapier();
    const centerOffset = shape.halfHeight + shape.radius;
    const body = this.world.createRigidBody(
      R.RigidBodyDesc.kinematicPositionBased().setTranslation(
        feet.x,
        feet.y + centerOffset,
        feet.z,
      ),
    );
    const desc = R.ColliderDesc.capsule(shape.halfHeight, shape.radius);
    // Only its shape for the controller: no character move collides with it.
    desc.setCollisionGroups(CHARACTER_COLLIDER_GROUPS);
    const collider = this.world.createCollider(desc, body);
    this.characters.set(eid, { body, collider, centerOffset, radius: shape.radius });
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

  /** Make a character `height` metres tall (#333), its feet where they are. */
  setCharacterHeight(eid: number, height: number): void {
    const slot = this.characters.get(eid);
    if (!slot) throw new Error(`Entity ${eid} has no character body`);
    const offset = height / 2;
    if (offset === slot.centerOffset) return;
    const t = slot.body.translation();
    const feet = { x: t.x, y: t.y - slot.centerOffset, z: t.z };
    slot.collider.setHalfHeight(Math.max(0, offset - slot.collider.radius()));
    slot.centerOffset = offset;
    this.setCharacterPosition(eid, feet);
  }

  /** Whether something static is in the way of a player at `feet`, `low` metres tall, standing up. */
  cramped(feet: { x: number; y: number; z: number }, low: number): boolean {
    const { radius, halfHeight, skinOffset } = this.character;
    const rise = 2 * (halfHeight + radius) - low + skinOffset;
    // A hair thinner than the body, so a wall it leans on is no roof.
    const r = radius - skinOffset / 2;
    return this.sweepStaticSphere(feet.x, feet.y + low - r, feet.z, 0, 1, 0, rise, r) !== null;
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
    let move = { x: 0, y: 0, z: 0 };
    let grounded = false;
    let airborne = false;
    if (wasGrounded && delta.y < 0) {
      // A grounded character first moves level, and snap-to-ground keeps its feet down. Resting
      // on the controller's skin, a sweep that also presses down (gravity) is unreliable: at
      // random sub-millimetre rest heights Rapier stops it dead, or misses the ground and sinks
      // the feet a gravity step into it. Either way the client's prediction, a tick off in that
      // rest height, took the other path (#294, ADR 0064).
      this.controller.computeColliderMovement(
        slot.collider,
        { x: delta.x, y: 0, z: delta.z },
        undefined,
        CHARACTER_MOVE_GROUPS,
      );
      move = this.controller.computedMovement();
      grounded = this.controller.computedGrounded();
      const wanted = delta.x * delta.x + delta.z * delta.z;
      const got = move.x * delta.x + move.z * delta.z;
      if (got < HELD_UP * wanted) {
        const { autostepMaxHeight: high, autostepMinWidth, autostepSlantWidth } = this.character;
        this.controller.enableAutostep(high, autostepSlantWidth, false);
        this.controller.computeColliderMovement(
          slot.collider,
          { x: delta.x, y: 0, z: delta.z },
          undefined,
          CHARACTER_MOVE_GROUPS,
        );
        this.controller.enableAutostep(high, autostepMinWidth, false);
        const over = this.controller.computedMovement();
        // Only for a step up: along a wall both come to the same.
        if (
          this.controller.computedGrounded() &&
          over.y > move.y + 0.01 &&
          over.x * delta.x + over.z * delta.z > got
        ) {
          move = over;
          grounded = true;
        }
      }
      const on = move.x * delta.x + move.z * delta.z;
      if (on < NOWHERE * wanted) {
        const way = Math.hypot(move.x, move.z);
        // Up and not on, or thrown aside: in a corner they would bob and shake for as long as they
        // push. Sliding along a wall is neither, as slow as it may be: however flat they push,
        // what they get on is their way along it squared.
        const thrown = (move.y > 0.002 && move.y > way) || on < (way * way) / 2;
        if (thrown || way < STUCK * Math.sqrt(wanted)) {
          const along = this.alongWall(slot.collider, delta);
          if (along) {
            move = along.move;
            grounded = along.grounded;
            // Off an edge: they fall from the next tick on. Pressing down here would hold them.
            airborne = !grounded;
          } else if (thrown) {
            move = { x: 0, y: 0, z: 0 };
            grounded = true;
          }
        }
      }
    }
    if (!grounded && !airborne) {
      // In the air, or the level move left the ground (off an edge, or down a slope steeper than
      // the snap reaches): the full move, gravity included, as always.
      this.controller.computeColliderMovement(
        slot.collider,
        delta,
        undefined,
        CHARACTER_MOVE_GROUPS,
      );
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
   * The level move along the wall that holds a walker up, if they get on along it. Where a wall
   * stands on ground that rises a little, Rapier slides them off the one into the other and back
   * until it gives up, and they stood still however long they pushed. Null: a corner, or head-on.
   */
  private alongWall(
    collider: Collider,
    delta: { x: number; z: number },
  ): { move: Vec; grounded: boolean } | null {
    const walls: { x: number; z: number }[] = [];
    const grounds: { x: number; y: number; z: number }[] = [];
    for (let i = this.controller.numComputedCollisions() - 1; i >= 0; i--) {
      const n = this.controller.computedCollision(i)?.normal1;
      if (!n) continue;
      const flat = Math.hypot(n.x, n.z);
      if (flat < WALL) {
        if (n.y > 0) grounds.push(n);
        continue;
      }
      const wall = { x: n.x / flat, z: n.z / flat };
      const pushes = wall.x * delta.x + wall.z * delta.z < 0;
      if (pushes && !walls.some((w) => w.x * wall.x + w.z * wall.z > 0.999)) walls.push(wall);
    }
    const wanted = Math.hypot(delta.x, delta.z);
    let best: { move: Vec; grounded: boolean } | null = null;
    let most = STUCK * wanted;
    for (const { x, z } of walls) {
      // A hair off the wall, and as steep as the ground there, so that neither is run into.
      const into = x * delta.x + z * delta.z - OFF;
      const slide = { x: delta.x - into * x, y: 0, z: delta.z - into * z };
      for (const n of grounds) slide.y = Math.max(slide.y, -(slide.x * n.x + slide.z * n.z) / n.y);
      if (Math.hypot(slide.x, slide.z) <= most) continue;
      this.controller.computeColliderMovement(collider, slide, undefined, CHARACTER_MOVE_GROUPS);
      const move = this.controller.computedMovement();
      const way = Math.hypot(move.x, move.z);
      // Not back from where they push, and not up instead of on.
      const on = move.x * delta.x + move.z * delta.z;
      if (on < (way * way) / 2 || move.y > way || way <= most) continue;
      best = { move, grounded: this.controller.computedGrounded() };
      most = way;
    }
    return best;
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
