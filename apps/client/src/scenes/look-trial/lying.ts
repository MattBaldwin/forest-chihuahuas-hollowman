import { MathUtils, type Object3D, Quaternion, Vector3 } from 'three';
import { offItsFeet } from './fighting';
import { underfoot } from './footing';

/** Half of how much ground a lying body goes by (metres). */
const SPAN = 0.6;
/** How far it sinks into moss and leaves (metres). */
const GIVES = 0.04;

/**
 * Rolling or lying, a body is put on the ground as drawn, and slopes with it (#326): its clip knows
 * level ground only, at the height the rules have it, and there is no foot to go by.
 */
export class Lying {
  private much = 0;

  lay(model: Object3D, hips: Object3D, dt: number): void {
    this.much += (Number(offItsFeet(model)) - this.much) * (1 - Math.exp(-20 * dt));
    if (this.much >= 0.002) this.put(model, hips, this.much);
  }

  /** The same, all at once and only so `much` (0 to 1): on its way up it is held to the ground too. */
  put(model: Object3D, hips: Object3D, much: number): void {
    model.updateWorldMatrix(true, true);
    const level = model.matrixWorld.elements[13]!;
    at.setFromMatrixPosition(hips.matrixWorld);
    const { x, z } = at;
    const high = at.y - level;
    // The lower it is, the more of it touches: kneeling, it still stands up straight.
    const flat = much * (1 - MathUtils.smoothstep(high, 0.25, 0.55));
    const slope = (dx: number, dz: number) =>
      ((underfoot(x - dx, z - dz) - underfoot(x + dx, z + dz)) / (2 * SPAN)) * flat;
    up.set(slope(SPAN, 0), 1, slope(0, SPAN)).normalize();
    turn.setFromUnitVectors(UP, up);
    const down = (underfoot(x, z) - level) * much - GIVES * flat;
    // (The thighs hang beside the hips, not from them.)
    for (const bone of hips.parent!.children) {
      if (bone !== hips && !bone.name.startsWith('UpperLeg')) continue;
      at.setFromMatrixPosition(bone.matrixWorld).sub(foot.set(x, level, z));
      at.applyQuaternion(turn).add(foot);
      at.y += down;
      bone.getWorldQuaternion(own).premultiply(turn);
      bone.position.copy(bone.parent!.worldToLocal(at));
      bone.quaternion.copy(bone.parent!.getWorldQuaternion(back).invert().multiply(own));
      bone.updateMatrixWorld(true);
    }
  }
}

const UP = new Vector3(0, 1, 0);
const up = new Vector3();
const at = new Vector3();
const foot = new Vector3();
const turn = new Quaternion();
const own = new Quaternion();
const back = new Quaternion();
