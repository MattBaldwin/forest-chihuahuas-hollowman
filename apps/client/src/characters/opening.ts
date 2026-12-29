/**
 * A soft opening in an enemy who hides the player (#372): the body stays solid, and lets through only
 * where the middle of its own trunk lies over the player's head and trunk. Its head, its arms and its
 * outline are never opened. For the material patch in `ghost-rim.ts`.
 *
 * Both shapes are a line with a breadth, measured as the camera sees them: across and up for each metre
 * away (`at / depth`), so a lens shift changes nothing. Allocates nothing per frame.
 */
import { type Matrix4, Vector3, Vector4 } from 'three';

/** Half the breadth of the opening at the player, and of what may open of a trunk (m, at a person's size). */
const PLAYER = 0.42;
const TRUNK = 0.27;
/** How far up its trunk it goes (0: hips, 1: head), and how far below the hips. */
const SHOULDERS = 0.72;
const THIGHS = -0.35;
/** What is left of the body in the middle of it. */
const LEFT = 0.06;
const PERSON = 1.8;

const p = new Vector3();
const q = new Vector3();

export class Opening {
  /**
   * What the shader reads. [0]: the player's head and hips. [1]: how far away the player is, half
   * the breadth there, how far it is open, what is left. [2]: the trunk's ends. [3]: half its breadth.
   */
  readonly value = [new Vector4(), new Vector4(0, 1, 0, LEFT), new Vector4(), new Vector4(1)];

  /**
   * Open it by `share`, as `view` (the camera's inverse) sees the player's `head` and `hips` and the
   * enemy's own, `height` metres tall.
   */
  set(
    share: number,
    view: Matrix4,
    head: Vector3,
    hips: Vector3,
    ownHead: Vector3,
    ownHips: Vector3,
    height: number,
  ): void {
    const [player, breadth, trunk, own] = this.value as [Vector4, Vector4, Vector4, Vector4];
    const near = this.line(player, view, p.copy(head), q.copy(hips));
    breadth.set(near, PLAYER / near, share, LEFT);
    p.lerpVectors(ownHips, ownHead, SHOULDERS);
    q.lerpVectors(ownHips, ownHead, THIGHS);
    const at = this.line(trunk, view, p, q);
    own.x = (TRUNK * Math.max(1, height / PERSON)) / at;
  }

  /** From `a` to `b` (world; changed) as the camera sees it; returns how far away its middle is. */
  private line(out: Vector4, view: Matrix4, a: Vector3, b: Vector3): number {
    a.applyMatrix4(view);
    b.applyMatrix4(view);
    const da = Math.max(0.1, -a.z);
    const db = Math.max(0.1, -b.z);
    out.set(a.x / da, a.y / da, b.x / db, b.y / db);
    return (da + db) / 2;
  }
}
