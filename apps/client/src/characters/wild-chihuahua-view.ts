import { Group, type Material, type Mesh, type Object3D } from 'three';
import type { Footprint } from '../engine/contact-shadows';
import type { DrawnView } from '../scenes/entity-drawer';
import { createChihuahua } from '../lookdev/stand-ins';
import type { LocomotionInput } from './locomotion';

/** Half the width of its contact shadow, metres: about its body's length from above. */
export const WILD_CHIHUAHUA_FOOTPRINT = 0.14;

/**
 * A wild chihuahua (#64), drawn as the look-dev stand-in (#108: real-life size, tan coat, big
 * ears, flame-core eyes) until chihuahuas have their models. Placeholder art: it carries no rules.
 * The sim says what it does; this only poses it: a quick trot bob while it moves, a lunge when it
 * bites, a flinch back when a blow staggers it. It never shows a wound (its gore profile is none).
 */
export class WildChihuahuaView implements DrawnView {
  readonly root = new Group();
  /** The posed body, under the root the drawer places and turns. */
  private readonly body = new Group();
  private readonly model: Object3D;
  private phase = 0;

  constructor() {
    const { root } = createChihuahua();
    // The stand-in faces +Z; the sim's yaw 0 faces -Z.
    root.rotation.y = Math.PI;
    this.model = root;
    this.body.add(root);
    this.root.add(this.body);
  }

  update(input: LocomotionInput, dt: number): void {
    const moving = input.speed > 0.2;
    // Short legs: many small steps, faster the faster it goes.
    this.phase = (this.phase + dt * (8 + input.speed * 4)) % (Math.PI * 2);
    const bob = moving ? Math.abs(Math.sin(this.phase)) * 0.012 : 0;
    const attacking = input.action === 'LIGHT_ATTACK' || input.action === 'HEAVY_ATTACK';
    const flinching = input.action === 'STAGGER';
    // Head down and forward into a bite; up and back from a blow.
    // (About X, a positive angle raises its front, the -Z end.)
    this.body.rotation.x = attacking ? -0.18 : flinching ? 0.3 : 0;
    this.body.position.set(0, bob, attacking ? -0.06 : flinching ? 0.05 : 0);
  }

  /** Its soft contact shadow (#198): a small blob under the body, on the ground. */
  footprint(out: Footprint, groundAt: (x: number, z: number) => number): Footprint {
    const { x, y, z } = this.root.position;
    const ground = groundAt(x, z);
    out.x = x;
    out.z = z;
    out.ground = Number.isFinite(ground) ? ground : y;
    out.slopeX = 0;
    out.slopeZ = 0;
    out.long = 1;
    out.shown = 1;
    out.radius = WILD_CHIHUAHUA_FOOTPRINT;
    out.apart = 0;
    out.height = y + this.body.position.y - out.ground;
    return out;
  }

  dispose(): void {
    this.model.traverse((o) => {
      const mesh = o as Partial<Mesh>;
      mesh.geometry?.dispose();
      const m = mesh.material as Material | Material[] | undefined;
      for (const mat of Array.isArray(m) ? m : m ? [m] : []) mat.dispose();
    });
    this.root.removeFromParent();
  }
}
