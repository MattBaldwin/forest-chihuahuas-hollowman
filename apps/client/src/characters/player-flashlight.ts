import { type Object3D, Vector3 } from 'three';
import { createFlashlightModel } from '../engine/lighting/flashlight-model';
import {
  type FlashlightSource,
  keepFromOwnBeam,
  type SceneLighting,
} from '../engine/lighting/scene-lighting';
import { FlashlightHold, type HoldSide } from './flashlight-hold';

/** The unit direction for a yaw and pitch (yaw 0 faces -Z, positive pitch looks up). */
export function aimFromYawPitch(yaw: number, pitch: number, out: Vector3): Vector3 {
  const c = Math.cos(pitch);
  return out.set(-Math.sin(yaw) * c, Math.sin(pitch), -Math.cos(yaw) * c);
}

/**
 * A player's flashlight, end to end: the model in their hand, the arm holding it up, and the
 * light and beam leaving the lens. The same for the local player and remote ones; only the local
 * one is `local` (shadowed, always a real light).
 */
export class PlayerFlashlight {
  readonly hold: FlashlightHold;
  readonly source: FlashlightSource;
  private readonly lighting: SceneLighting;
  private readonly lens = new Vector3();
  private readonly dir = new Vector3();
  /** Where its light came from and went before its holder was struck down. */
  private readonly was = { lens: new Vector3(), dir: new Vector3() };

  constructor(lighting: SceneLighting, local: boolean) {
    this.lighting = lighting;
    this.hold = new FlashlightHold(createFlashlightModel(lighting.modelSegments));
    this.source = lighting.addFlashlight(local);
  }

  get on(): boolean {
    return this.source.on;
  }

  set on(value: boolean) {
    this.source.on = value;
  }

  /** Brightness while on, 0..1: below 1 as it falters running low (#380), or as its holder falls (#326). */
  get level(): number {
    return this.source.level;
  }

  set level(value: number) {
    this.source.level = Math.min(1, Math.max(0, value)) * this.hold.shines;
  }

  /**
   * Put the flashlight in the character's hand now. Call when the view is created, so the model
   * is in the scene when the game compiles its shaders behind the loading screen (#157), not on
   * the first frame of play. `update` re-binds by itself after a body swap.
   */
  attach(root: Object3D): void {
    const body = root.children[0];
    if (body) this.hold.bind(body, this.side);
  }

  /** The hand it is in: the right one is for striking, with a weapon or without (#310). */
  side: HoldSide = 'L';

  /**
   * After the character's animation update: pose the hold and aim the light. `root` is the
   * character's root (a `PlayerView.root`); its first child is the current body, so a body
   * swap re-binds. `aim` is the unit direction to point the beam; `yaw` the body's facing;
   * `loose` as in `FlashlightHold.update`.
   */
  update(root: Object3D, aim: Vector3, yaw: number, dt: number, loose = 0): void {
    this.attach(root);
    if (this.source.local) keepFromOwnBeam(root);
    this.hold.update(aim, yaw, this.source.on, dt, this.lens, this.dir, loose);
    if (!this.hold.bound) {
      // A body without the hold bones: shine from chest height so the light still works.
      root.getWorldPosition(this.lens);
      this.lens.y += 1.3;
      this.lens.addScaledVector(aim, 0.4);
      this.dir.copy(aim);
    }
    this.hold.model.setGlow(this.source.on ? this.source.level : 0);
    // (It goes out in a few pictures. With the hand it would swing up, and back over the ground: a flash.)
    const { was } = this;
    if (!this.hold.goesDown) {
      was.lens.copy(this.lens);
      was.dir.copy(this.dir);
    }
    if (this.hold.goesDown && was.dir.lengthSq() > 0) this.source.aim(was.lens, was.dir);
    else this.source.aim(this.lens, this.dir);
  }

  /** Where the beam starts (the lens) this frame. */
  get lensPosition(): Vector3 {
    return this.lens;
  }

  dispose(): void {
    this.lighting.remove(this.source);
    this.hold.dispose();
  }
}
