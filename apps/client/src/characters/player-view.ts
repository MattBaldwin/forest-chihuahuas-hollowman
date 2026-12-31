import type { Appearance, BodyFrame } from '@fch/protocol';
import { Group, type Vector3 } from 'three';
import { CharacterView } from './character-view';
import { DODGE_TRAVEL } from './dodge-travel';
import type { LocomotionInput } from './locomotion';
import type { LoadedPlayerRigs } from './rig-loader';
import type { GroundAt } from './ground-contact';
import type { SwingAim } from './swing-layer';
import type { NearBody } from './weapon-tuck';
import { type CharacterRig, PLAYER_RIGS } from './rigs';

/**
 * A player character: the body for their frame (male or female), rebuilt when the frame
 * changes. Everything else in the appearance applies the same way on either body.
 */
export class PlayerView {
  readonly root = new Group();
  private body: CharacterView | null = null;
  private frame: BodyFrame | null = null;
  private ground: GroundAt = null;
  private eye: Vector3 | null = null;
  private aim: SwingAim | null = null;
  private near: (() => readonly NearBody[]) | null = null;
  /** An enemy sways while it waits (`CharacterView.swayAs`): its seed, set before its first appearance. */
  waits: number | null = null;

  private readonly rigs: LoadedPlayerRigs;

  constructor(rigs: LoadedPlayerRigs) {
    this.rigs = rigs;
  }

  /** The body frame currently shown (null before the first appearance). */
  get bodyFrame(): BodyFrame | null {
    return this.frame;
  }

  setAppearance(appearance: Appearance): void {
    if (appearance.bodyFrame !== this.frame || !this.body) {
      this.body?.dispose();
      const rig = PLAYER_RIGS[appearance.bodyFrame];
      const loaded = this.rigs[appearance.bodyFrame];
      this.body = new CharacterView(
        rig,
        loaded.source,
        loaded.clips,
        undefined,
        loaded.combatClips,
        loaded.swings,
      );
      this.body.groundAt = this.ground;
      this.body.seenFrom = this.eye;
      this.body.swingAim = this.aim;
      if (this.waits !== null) {
        this.body.swayAs(this.waits);
        this.body.fallsClear();
      }
      this.body.dodgeTravel = DODGE_TRAVEL;
      this.body.bodiesNear = this.near;
      this.root.add(this.body.root);
      this.frame = appearance.bodyFrame;
    }
    this.body.setAppearance(appearance);
  }

  /** The terrain under a point, so the feet meet it (null: flat at the root's height). */
  set groundAt(ground: GroundAt) {
    this.ground = ground;
    if (this.body) this.body.groundAt = ground;
  }

  /** Where one looks at it from (`CharacterView.seenFrom`): kept, and read every frame. */
  set seenFrom(eye: Vector3) {
    this.eye = eye;
    if (this.body) this.body.seenFrom = eye;
  }

  /** Finds what this fighter's strikes are about to hit (`CharacterView.swingAim`). */
  set swingAim(aim: SwingAim | null) {
    this.aim = aim;
    if (this.body) this.body.swingAim = aim;
  }

  /** Who stands around this fighter (`CharacterView.bodiesNear`). */
  set bodiesNear(near: (() => readonly NearBody[]) | null) {
    this.near = near;
    if (this.body) this.body.bodiesNear = near;
  }

  /** The rig of the current body (null before the first appearance). */
  get rig(): CharacterRig | null {
    return this.frame ? PLAYER_RIGS[this.frame] : null;
  }

  /** The current body (null before the first appearance). */
  get character(): CharacterView | null {
    return this.body;
  }

  update(input: LocomotionInput, dt: number): void {
    this.body?.update(input, dt);
  }

  dispose(): void {
    this.body?.dispose();
    this.body = null;
    this.root.removeFromParent();
  }
}
