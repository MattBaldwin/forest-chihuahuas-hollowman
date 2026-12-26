/**
 * A carried weapon has weight (#310): the jog's arms pump, and a club locked in the fist went from
 * level to upright and back with every stride. The wrist gives, so the weapon lags behind the arm and
 * points nearly the same way throughout. On the skeleton, over whatever poses it; allocates nothing.
 */
import { type Object3D, Quaternion, Vector3 } from 'three';

/** How fast the weapon comes to where the arm points it (1/s): well under two steps a second. */
const FOLLOW = 5;
/** The wrist gives this far (rad). */
const GIVE = (40 * Math.PI) / 180;
/** How fast the wrist takes over, and lets go as the arm has something else to do (1/s). */
const TAKE = 10;
const LET_GO = 30;

const posed = new Vector3();
const lagging = new Vector3();
const root = new Quaternion();
const turn = new Quaternion();
const parent = new Quaternion();
const STRAIGHT = new Quaternion();

export class SteadyWeapon {
  private readonly body: Object3D;
  private readonly hand: Object3D;
  /** Where the weapon points, in the body's own frame: turning round is no reason to lag. */
  private readonly points = new Vector3();
  /** How far the wrist gives now, in the forearm's frame. */
  private readonly give = new Quaternion();
  /** [0]: the wrist's share. In a typed array: a changing number field allocates. */
  private readonly share = new Float64Array(1);

  constructor(body: Object3D, hand: Object3D) {
    this.body = body;
    this.hand = hand;
  }

  /** `axis`: the way the weapon points out of the hand, in the hand's own frame. */
  update(dt: number, carried: boolean, axis: Vector3): void {
    const { hand, points, share, give } = this;
    if (!carried) {
      // It goes on from where it was, and never touches a blow.
      if (share[0] === 0) return;
      share[0] = share[0]! * Math.exp(-LET_GO * dt);
      if (share[0]! < 0.02) share[0] = 0;
      hand.quaternion.premultiply(turn.copy(STRAIGHT).slerp(give, share[0]!));
      hand.updateMatrixWorld(true);
      return;
    }
    hand.updateWorldMatrix(true, false);
    this.body.getWorldQuaternion(root);
    posed
      .copy(axis)
      .transformDirection(hand.matrixWorld)
      .applyQuaternion(turn.copy(root).conjugate());
    if (share[0] === 0) points.copy(posed);
    share[0] = share[0]! + (1 - share[0]!) * (1 - Math.exp(-TAKE * dt));
    points.lerp(posed, 1 - Math.exp(-FOLLOW * dt)).normalize();
    const off = points.angleTo(posed);
    // No further than the wrist gives: beyond that the arm takes it along.
    if (off > GIVE) points.lerp(posed, 1 - GIVE / off).normalize();
    // From where the arm points it to where it lags, in the forearm's own terms.
    hand.parent!.getWorldQuaternion(parent).conjugate().multiply(root);
    give.setFromUnitVectors(
      posed.applyQuaternion(parent),
      lagging.copy(points).applyQuaternion(parent),
    );
    hand.quaternion.premultiply(turn.copy(STRAIGHT).slerp(give, share[0]!));
    hand.updateMatrixWorld(true);
  }
}
