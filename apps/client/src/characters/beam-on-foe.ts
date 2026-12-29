/**
 * The beam in a fight (#310): while the player strikes or stands on guard, their light as drawn eases
 * onto the chest of whoever they fight. It went past them, as the picture is moved so that they stay
 * clear of the buttons, and whoever was being hit stood in the dark.
 *
 * Drawing only, and it promises no more than the rules (ADR 0092, 6): it goes to nobody outside the
 * cone their light has.
 */
import { Vector3 } from 'three';
import type { Trunk } from './arm-stop';

/** No further off than this (m). */
const WITHIN = 3;
/** They are lit when they are this near the middle of the beam: it goes round no further (rad). */
const WELL_IN = 0.05;
/** It is there, and back again, in about this long (s): three times the time constant. */
const THERE_IN = 0.15;
const BACK_IN = 0.3;
/** Another one has to be this much nearer to have the light (m). */
const KEEPS = 0.4;

export interface LitFoe {
  readonly id: number;
  readonly trunk: Trunk | null;
}

const low = new Vector3();
const chest = new Vector3();
const best = new Vector3();
const want = new Vector3();
const eased = new Vector3();

export class BeamOnFoe {
  /** What is added to where the light points (unit vectors). */
  private readonly bend = new Vector3();
  private id: number | null = null;

  /**
   * Turn `aim` (a unit vector, from `lens`) onto the nearest of `foes`. `eye` and `rule`: where the
   * rules have the light, and the way it points for them; `half`: half the angle of its cone (rad).
   */
  update(
    aim: Vector3,
    lens: Vector3,
    foes: readonly LitFoe[] | null,
    eye: Vector3,
    rule: Vector3,
    half: number,
    dt: number,
  ): void {
    let least = Infinity;
    let id: number | null = null;
    const inside = Math.cos(half);
    for (let i = 0; foes && i < foes.length; i++) {
      const { trunk, id: who } = foes[i]!;
      if (!trunk) continue;
      low.setFromMatrixPosition(trunk.hips.matrixWorld);
      chest.setFromMatrixPosition(trunk.head.matrixWorld).lerp(low, 0.4);
      low.copy(chest).sub(eye);
      const d = low.length();
      const counts = who === this.id ? d - KEEPS : d;
      if (d > WITHIN || counts >= least || low.dot(rule) < inside * d) continue;
      least = counts;
      id = who;
      best.copy(chest);
    }
    this.id = id;
    want.set(0, 0, 0);
    if (id !== null) {
      best.sub(lens).normalize();
      const off = aim.angleTo(best);
      if (off > WELL_IN)
        want
          .copy(best)
          .sub(aim)
          .multiplyScalar(1 - WELL_IN / off);
    }
    const tau = (id === null ? BACK_IN : THERE_IN) / 3;
    this.bend.lerp(want, 1 - Math.exp(-dt / tau));
    if (id === null && this.bend.lengthSq() < 1e-6) this.bend.set(0, 0, 0);
    eased.copy(aim).add(this.bend);
    if (eased.lengthSq() > 1e-6) aim.copy(eased).normalize();
  }
}
