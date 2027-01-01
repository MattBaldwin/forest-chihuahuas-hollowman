import { type BufferGeometry, Color, Group, type Material, Mesh, Vector3 } from 'three';
import type { Footprint } from '../engine/contact-shadows';
import type { DrawnView } from '../scenes/entity-drawer';
import { showDetail } from '../scenes/look-trial/body';
import { type EyeShine, eyesLit, type Paint, paintedMaterial } from '../scenes/look-trial/painted';
import { idle, Stride } from '../scenes/look-trial/stride';
import type { LocomotionInput } from './locomotion';

/** The camp guardian's body (#326): its shape, with joints, and its paint. */
export interface GuardianBody {
  shape: BufferGeometry;
  paint: Paint;
}

/** The guardian's size: 1.4 times a real chihuahua, as the camp's own (the owner's choice). */
const SIZE = 1.4;

/** A type's coat (content's `chihuahua.coat`): its tint and its size against the mean. */
export interface Coat {
  tint: string;
  size: number;
}
const PLAIN: Coat = { tint: '#ffffff', size: 1 };
/** Ground a stride covers, as modelled (the guardian's trot). */
/** How long a growl shows (#465), seconds, and how low it crouches, as a share of its size. */
const GROWL_SECONDS = 1.6;
/** How far it sinks on its legs while growling, of its size (the supervisor: 1.5x the first cut's 0.06 at least). */
const CROUCH = 0.1;
/**
 * Its growl's set (#465 review: the crouch alone was lost in the grass): head and neck low, ears laid
 * back, tail held out stiff. Turns added to the idle face's, scaled by how far in the growl it is.
 */
/** How far neck and head turn it to look aside (#465, the lookout), radians; past it, its body. */
const HEAD_REACH = 1.3;
/** How much of a look past `HEAD_REACH` its body turns. */
const BODY_SHARE = 0.6;

const HUNCH: Readonly<Record<string, readonly [number, number, number]>> = {
  neck: [0.32, 0, 0],
  head: [0.22, 0, 0],
  'ear.l': [-0.75, 0, 0.25],
  'ear.r': [-0.75, 0, -0.25],
  'eartip.l': [-0.35, 0, 0],
  'eartip.r': [-0.35, 0, 0],
  tail: [-0.45, 0, 0],
};
const STRIDE = 0.31;
/**
 * A bite (#481), drawn on the body because the guardian has no bite clips: through the wind-up it
 * crouches, head low; through the strike it arcs up and forward, nose first, at the shin or arm;
 * through the recovery it hangs on and shakes its head. Shares of its size and radians.
 */
const BITE_CROUCH = 0.14;
const BITE_LIFT = 0.16;
const BITE_REACH = 0.32;
const BITE_ARC = 0.42;
const SHAKE = 0.38;
const SHAKE_HZ = 9;
/** Neck and head lowered at the crouch, raised into the bite (added to the idle face's turns). */
const BITE_HEAD: Readonly<Record<string, readonly [number, number, number]>> = {
  neck: [0.38, 0, 0],
  head: [0.24, 0, 0],
  'ear.l': [-0.55, 0, 0.2],
  'ear.r': [-0.55, 0, -0.2],
  tail: [-0.5, 0, 0],
};
const WARM = new Color('#ffb03c');

/**
 * A crew member in the world (#465), drawn with the camp guardian's body and trot (#326). It carries
 * no rules: the sim says where it is; this counts its strides by the ground it covers and lets the
 * guardian's gait set its feet. Each has its own copy of the guardian's surface (one program for
 * all), so its eyes and blinks are its own, and so is its coat: each type's tint and size, so a crew
 * can be told apart. No wound is ever shown (its gore profile is none).
 */
export class CrewChihuahuaView implements DrawnView {
  readonly root = new Group();
  private readonly body: Mesh;
  private readonly material: Material;
  private readonly stride: Stride;
  private readonly shine: EyeShine = {
    eyes: [new Vector3(), new Vector3()],
    color: new Color(0),
    size: 0.0186,
    blink: { value: 0 },
  };
  private strides = 0;
  /** Strides to run on to once it stops, so its feet step in under it. */
  private settle = 0;
  private last: { x: number; z: number } | null = null;
  private seconds = 0;
  private readonly size: number;
  /** A growl (#465): the way it faces (sim yaw) and the seconds left of it. */
  private growling: { yaw: number; left: number } | null = null;
  /** A look aside (#465, the lookout): radians from its facing (positive: left), seconds left. */
  private looking: { look: number; long: number; left: number } | null = null;
  /** A bite under way (#481): its phases' ends, seconds since it began, and seconds so far. */
  private biting: { windup: number; strike: number; end: number; at: number } | null = null;

  constructor(guardian: GuardianBody, coat: Coat = PLAIN) {
    this.size = SIZE * coat.size;
    // Its coat set to its type's colour (the paint keeps its brightness and light markings): a
    // uniform, so the same program as every painted body. The plain coat keeps the paint as it is.
    const set = coat.tint.toLowerCase() === PLAIN.tint ? undefined : coat.tint;
    this.material = paintedMaterial(guardian.paint, { roughness: 1 }, 2.4, this.shine, 0, 0, set);
    this.body = new Mesh(guardian.shape, this.material);
    this.body.castShadow = this.body.receiveShadow = true;
    this.body.onBeforeRender = (_r, _s, camera) =>
      showDetail(this.body, this.body.geometry, camera);
    this.body.onBeforeShadow = () => showDetail(this.body, this.body.geometry, null);
    // Its own copy of the shape, posed on the processor while it walks.
    this.stride = new Stride('guardian', this.body, guardian.shape);
    // The model faces +Z; the sim's yaw 0 faces -Z.
    this.body.rotation.y = Math.PI;
    this.body.scale.setScalar(this.size);
    this.root.add(this.body);
  }

  /**
   * It growls toward (dx, dz) (#465: at a threat its owner cannot see): for `GROWL_SECONDS` it turns
   * that way, crouches and shivers, whatever it was doing.
   */
  growl(dx: number, dz: number): void {
    // Yaw 0 faces -Z.
    this.growling = { yaw: Math.atan2(-dx, -dz), left: GROWL_SECONDS };
  }

  /**
   * It looks aside (#465, the lookout): `look` radians from its facing (positive: to its left) for
   * `seconds`. Neck and head take up to `HEAD_REACH` of it; past that, its body turns some way too.
   */
  look(look: number, seconds: number): void {
    this.looking = { look, long: seconds, left: seconds };
  }

  /** It bites (#481: its own `ATTACK_STARTED`), its phases as the combat rules time them. */
  bite(windupMs: number, activeMs: number, recoveryMs: number): void {
    const windup = windupMs / 1000;
    const strike = windup + activeMs / 1000;
    this.biting = { windup, strike, end: strike + recoveryMs / 1000, at: 0 };
  }

  update(input: LocomotionInput, dt: number): void {
    const { x, z } = this.root.position;
    const heading = this.root.rotation.y + Math.PI;
    // In and out over a fifth of a second; 0 when not growling.
    const g = this.growling;
    if (g) g.left -= dt;
    if (g && g.left <= 0) this.growling = null;
    const held = g && g.left > 0 ? Math.min(1, g.left / 0.2, (GROWL_SECONDS - g.left) / 0.2) : 0;
    const l = this.looking;
    if (l) l.left -= dt;
    if (l && l.left <= 0) this.looking = null;
    // In and out over a quarter of a second; a growl takes over from it.
    const lookHeld =
      l && l.left > 0 && held === 0 ? Math.min(1, l.left / 0.25, (l.long - l.left) / 0.25) : 0;
    const head = l ? Math.max(-HEAD_REACH, Math.min(HEAD_REACH, l.look)) * lookHeld : 0;
    const beyond = l
      ? (l.look - Math.max(-HEAD_REACH, Math.min(HEAD_REACH, l.look))) * lookHeld
      : 0;
    const turn =
      (g ? Math.atan2(Math.sin(g.yaw - heading), Math.cos(g.yaw - heading)) * held : 0) +
      BODY_SHARE * beyond;
    const yaw = heading + turn;
    this.body.rotation.y = Math.PI + turn;
    // Low on its legs, with a shiver along its back.
    this.body.position.y = -CROUCH * this.size * held;
    this.body.rotation.z = Math.sin(this.seconds * 46) * 0.035 * held;
    // A bite: crouch, the arc up and in, then the shake (#481).
    const bite = this.biting;
    if (bite) bite.at += dt;
    if (bite && bite.at >= bite.end) this.biting = null;
    const b = this.biting ? bitePose(this.biting) : null;
    if (b) {
      this.body.position.y += (b.lift - BITE_CROUCH * b.crouch) * this.size;
      // Forward is -Z here (the body is turned to face the way the sim's yaw 0 does).
      this.body.position.z = -BITE_REACH * b.reach * this.size;
      this.body.rotation.x = BITE_ARC * b.arc;
      this.body.rotation.y += SHAKE * b.shake * Math.sin(bite!.at * SHAKE_HZ * 2 * Math.PI);
    } else {
      this.body.position.z = 0;
      this.body.rotation.x = 0;
    }
    const moved = this.last ? Math.hypot(x - this.last.x, z - this.last.z) : 0;
    this.last = { x, z };
    if (input.speed > 0.2 && moved > 1e-4) {
      this.strides += moved / (STRIDE * this.size);
      this.settle = Math.floor(this.strides) + 1;
    } else if (this.strides < this.settle) {
      this.strides = Math.min(this.settle, this.strides + dt * 2.5);
    }
    this.seconds += dt;
    const { blink, turns: face } = idle(this.seconds);
    const posed = held > 0 ? hunched(face, held) : head !== 0 ? lookingAside(face, head) : face;
    const turns = b ? withBite(posed, b.crouch - b.arc) : posed;
    this.shine.blink.value = blink;
    this.stride.follow(this.strides, { x, z, yaw, size: this.size }, undefined, turns, {
      passed: Math.min(0.1, Math.max(1e-3, dt)),
      watcher: 0,
    });
    this.root.updateMatrixWorld(true);
    for (const i of [0, 1] as const)
      this.shine.eyes[i].copy(this.stride.eye(i)).applyMatrix4(this.body.matrixWorld);
  }

  /** Its eyes take the fire's warm light as the day goes (as the camp guardian's do). */
  light(daylight: number): void {
    const lit = eyesLit(daylight) * (1 - daylight);
    this.shine.color.copy(WARM).multiplyScalar(1.15 * lit);
  }

  /** Its soft contact shadow (#198): one patch under the body, on the ground. */
  footprint(out: Footprint, groundAt: (x: number, z: number) => number): Footprint {
    const { x, y, z } = this.root.position;
    const ground = groundAt(x, z);
    out.x = x;
    out.z = z;
    out.ground = Number.isFinite(ground) ? ground : y;
    out.slopeX = 0;
    out.slopeZ = 0;
    out.long = 1.3;
    out.shown = 1;
    out.radius = 0.1 * this.size;
    out.apart = 0;
    out.height = y - out.ground;
    return out;
  }

  dispose(): void {
    this.root.removeFromParent();
    this.body.geometry.dispose();
    this.material.dispose();
  }
}

/** The idle face's turns with a look aside of `yaw` radians (positive: left) shared by neck and head. */
function lookingAside(
  face: Record<string, readonly [number, number, number]>,
  yaw: number,
): Record<string, readonly [number, number, number]> {
  const out: Record<string, readonly [number, number, number]> = { ...face };
  for (const [name, share] of [
    ['neck', 0.45],
    ['head', 0.55],
  ] as const) {
    const [a, b, c] = face[name] ?? [0, 0, 0];
    out[name] = [a, b + yaw * share, c];
  }
  return out;
}

/** The idle face's turns with the growl's set added, `held` of the way (0 to 1). */
function hunched(
  face: Record<string, readonly [number, number, number]>,
  held: number,
): Record<string, readonly [number, number, number]> {
  const out: Record<string, readonly [number, number, number]> = { ...face };
  for (const [name, [a, b, c]] of Object.entries(HUNCH)) {
    const [d, e, f] = face[name] ?? [0, 0, 0];
    out[name] = [d + a * held, e + b * held, f + c * held];
  }
  return out;
}

/**
 * How far into each part of a bite it is, 0 to 1 (#481): `crouch` through the wind-up (in over
 * 0.15 s at most), `reach`, `lift` and `arc` in the strike (the arc nose up, then down onto the
 * limb), `shake` through the recovery while it hangs on, easing out at the end.
 */
export function bitePose(b: { windup: number; strike: number; end: number; at: number }): {
  crouch: number;
  reach: number;
  lift: number;
  arc: number;
  shake: number;
} {
  const t = b.at;
  const crouchIn = Math.min(0.15, b.windup);
  if (t < b.windup) {
    const c = crouchIn > 0 ? Math.min(1, t / crouchIn) : 1;
    return { crouch: c, reach: 0, lift: 0, arc: 0, shake: 0 };
  }
  if (t < b.strike) {
    const s = (t - b.windup) / Math.max(1e-3, b.strike - b.windup);
    const up = Math.sin(Math.PI * s);
    return { crouch: 1 - s, reach: s, lift: BITE_LIFT * up, arc: up - 0.3 * s, shake: 0 };
  }
  const r = (t - b.strike) / Math.max(1e-3, b.end - b.strike);
  // Hangs on and shakes for the first part, then lets go and settles back.
  const on = r < 0.6 ? 1 : 1 - (r - 0.6) / 0.4;
  return { crouch: 0, reach: on, lift: 0, arc: -0.3 * on, shake: r < 0.6 ? 1 : on };
}

/** The idle face's turns with the bite's head set: `amount` lowers (positive) or raises it. */
function withBite(
  face: Record<string, readonly [number, number, number]>,
  amount: number,
): Record<string, readonly [number, number, number]> {
  const out: Record<string, readonly [number, number, number]> = { ...face };
  for (const [name, [a, b, c]] of Object.entries(BITE_HEAD)) {
    const [d, e, f] = face[name] ?? [0, 0, 0];
    out[name] = [d + a * amount, e + b * Math.abs(amount), f + c * Math.abs(amount)];
  }
  return out;
}
