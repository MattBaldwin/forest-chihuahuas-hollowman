/**
 * A body struck gives way along the blow and springs back (#310): the spine, neck and head bend
 * away from where it came from, each a little later than the one below. It plays over any
 * animation and from any direction, so a hit always reads as coming from where it came from.
 */
import { type Object3D, Quaternion, Vector3 } from 'three';

/** How hard the spring pulls back (1/s) and how fast it settles (1 = without swinging past). */
const RATE = 11;
const DAMPING = 0.55;
/** Bones from the waist up: share of the bend, and how far behind the one below each follows (s). */
const SHARE = [0.22, 0.22, 0.2, 0.16, 0.3];
const LAG = [0, 0.012, 0.012, 0.02, 0.016];
/** The first so many of them carry the shoulders. */
const CHEST = 3;
/** The furthest it bends at full strength (rad). */
const BEND = 1;
/** The speed that sends the spring that far: an undisturbed swing out reaches this share of it. */
const KICK = RATE / 0.52;
/** A blow that staggers throws it at least this far, of the strongest one: a fist's gave half of that. */
const STAGGERS = 1.1;
/** ... which goes into it over so long (s): all at once the head left faster than the eye follows. */
const PUSHES = 0.07;
/** Several blows on top of each other bend it no further than this (rad). */
const MOST = 1.5;
/** Struck in the belly it bends forward by this share of what a blow to the head throws it back. */
const FOLDS = 2;
/** ... and with a blow of its own on the way, whose arm has to get there: the hips do the rest. */
const FOLDS_STRIKING = 1.1;
/** Already giving way on the frame the blow lands (s). */
const FIRST = 0.004;
/**
 * ... and one struck by a fist (s, at strength 1; the harder, the shorter): it moves in the very picture of
 * the blow, by no more than what leaves the fist on its skin. It stood still for that one.
 */
const FIRST_OF_A_FIST = 0.006;
/**
 * The head turns on the neck by so much in that very picture (rad). The word of a hit comes when the
 * bodies are posed, so the rest follows in the next: the whole body giving way at once left the hand
 * that struck it behind by up to 14 cm (#310).
 */
const SNAPS = 0.24;
/** The longest step the spring is worked out in (s). */
const STEP = 1 / 120;
/** At rest below this (rad, rad/s). */
const STILL = 2e-3;

const axis = new Vector3();
const turn = new Quaternion();
const parent = new Quaternion();
const own = new Quaternion();

export class HitJolt {
  private readonly bones: readonly Object3D[];
  /** World axis the body bends about, times how far; how fast that changes; where each bone is. */
  private readonly bend = new Vector3();
  private readonly speed = new Vector3();
  private readonly follow: readonly Vector3[];
  /** What it turned each bone by when it was drawn last, in its parent's frame. */
  private readonly drawn: readonly Quaternion[];
  /** What the last blow gave it. */
  private readonly gave = new Vector3();
  private strength = 0;
  /** ... and for how long it still pushes on (s). */
  private pushes = 0;
  private moving = false;

  constructor(bones: readonly Object3D[]) {
    this.bones = bones;
    this.follow = bones.map(() => new Vector3());
    this.drawn = bones.map(() => new Quaternion());
  }

  /**
   * A blow travelling along (x, z), of `strength` 0..1 (more: one that fells them); `swing` twists it (−1 left, 1 right). It
   * adds to what the last one left, so blows on top of each other never jump. `folds`: struck in the belly
   * the top comes forward over it, as the hips go.
   */
  hit(
    x: number,
    z: number,
    strength: number,
    swing = 0,
    folds = false,
    fist = false,
    strikes = false,
  ): void {
    const n = Math.hypot(x, z) || 1;
    const kick = BEND * KICK * strength;
    // Up × direction: the top goes the way the blow goes.
    const over = folds ? -(strikes ? FOLDS_STRIKING : FOLDS) : 1;
    axis.set((over * z) / n, swing * 0.8, (-over * x) / n).multiplyScalar(kick);
    this.gave.copy(axis);
    this.strength = strength;
    this.pushes = 0;
    // What was coming back the other way does not eat up the blow.
    const against = this.speed.dot(axis) / (kick * kick || 1);
    if (against < 0) this.speed.addScaledVector(axis, -against);
    // Two at once throw it no faster than one full blow does.
    this.speed.add(axis).clampLength(0, BEND * KICK * Math.max(1, strength));
    this.moving = true;
    this.advance(fist ? FIRST_OF_A_FIST / Math.max(0.3, strength) : FIRST);
    if (fist) this.bends();
    const size = this.speed.length();
    if (size > 1e-5)
      this.turns(
        this.bones.length - 1,
        axis.copy(this.speed).divideScalar(size),
        SNAPS * Math.min(1, strength),
      );
  }

  /** The blow just landed staggers it: head and chest are thrown back, not only moved. */
  stagger(): void {
    const lacks = STAGGERS - this.strength;
    if (lacks <= 0 || this.strength <= 0) return;
    this.gave.multiplyScalar(lacks / this.strength);
    this.pushes = PUSHES;
    this.moving = true;
  }

  /** What a blow already shown has yet to do to it: pushed there over `PUSHES`, and not struck again. */
  goesOn(x: number, z: number, strength: number, swing: number, folds: boolean): void {
    const n = Math.hypot(x, z) || 1;
    const over = folds ? -FOLDS : 1;
    this.gave.set((over * z) / n, swing * 0.8, (-over * x) / n);
    this.gave.multiplyScalar(BEND * KICK * strength);
    this.strength = strength;
    this.pushes = PUSHES;
    this.moving = true;
  }

  /** Only `share` of it is left: what poses the body now throws it back itself. */
  leaves(share: number): void {
    this.bend.multiplyScalar(share);
    this.speed.multiplyScalar(share);
    this.pushes = 0;
  }

  get active(): boolean {
    return this.moving;
  }

  /** How far round to its left the blow has the chest turned now (rad). */
  get turned(): number {
    let sum = 0;
    for (let i = 0; i < CHEST; i++) sum += this.follow[i]!.y * SHARE[i]!;
    return sum;
  }

  private advance(dt: number, damping = DAMPING): void {
    const { bend, speed, follow } = this;
    for (let left = dt; left > 1e-6; left -= STEP) {
      const h = Math.min(STEP, left);
      if (this.pushes > 0) {
        speed.addScaledVector(this.gave, Math.min(h, this.pushes) / PUSHES);
        this.pushes -= h;
      }
      speed
        .multiplyScalar(1 / (1 + 2 * damping * RATE * h))
        .addScaledVector(bend, -RATE * RATE * h);
      bend.addScaledVector(speed, h);
      if (bend.lengthSq() > MOST * MOST) bend.setLength(MOST);
      for (let i = 0; i < follow.length; i++) {
        const lag = LAG[i]!;
        follow[i]!.lerp(i ? follow[i - 1]! : bend, lag > 0 ? h / (h + lag) : 1);
      }
    }
    if (bend.lengthSq() < STILL * STILL && speed.lengthSq() < STILL) {
      this.moving = false;
      bend.set(0, 0, 0);
      speed.set(0, 0, 0);
      for (let i = 0; i < follow.length; i++) follow[i]!.set(0, 0, 0);
    }
  }

  /** `strikes`: it has a blow of its own on the way, and does not swing out past upright into it. */
  update(dt: number, strikes = false): void {
    for (let i = 0; i < this.drawn.length; i++) this.drawn[i]!.identity();
    if (!this.moving) return;
    this.advance(dt, strikes ? 1 : DAMPING);
    this.bends();
  }

  private bends(): void {
    for (let i = 0; i < this.bones.length; i++) {
      const size = this.follow[i]!.length();
      if (size < 1e-5) continue;
      this.turns(i, axis.copy(this.follow[i]!).multiplyScalar(1 / size), size * SHARE[i]!);
    }
  }

  /** Turn bone `i` about a world axis, written in its parent's frame. */
  private turns(i: number, about: Vector3, by: number): void {
    const bone = this.bones[i]!;
    if (!bone.parent) return;
    bone.parent.getWorldQuaternion(parent);
    turn.setFromAxisAngle(about, by);
    turn.premultiply(own.copy(parent).conjugate()).multiply(parent);
    this.drawn[i]!.premultiply(turn);
    bone.quaternion.premultiply(turn);
  }

  /**
   * Take its bend out of the body as it was drawn last. For whoever goes on from that body while the
   * bend plays on over them: it would be there twice, and threw the head half a metre (#393).
   */
  without(): void {
    for (let i = 0; i < this.bones.length; i++) {
      const by = this.drawn[i]!;
      this.bones[i]!.quaternion.premultiply(by.conjugate());
      by.identity();
    }
  }
}
