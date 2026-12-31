import { AdditiveBlending, Color, ConeGeometry, Mesh, ShaderMaterial, Vector3 } from 'three';

/** How far the lit air reaches (m), and the beam's radius at that range. */
const LENGTH = 11;
const WIDE = 2.6;
const UP = new Vector3(0, 1, 0);
/** The glow is gone by the time an eye gets into the beam, and whole again this far outside (m). */
const CLEAR = 1;

/**
 * The lowest the player may look (radians), for a rig whose crosshair is tilted by `aimTilt`: its
 * line never points further down than 60 degrees, where some of the way ahead is still in view.
 */
export const lowestLook = (aimTilt: number): number => -Math.PI / 3 - aimTilt;

/** The beam lands no further ahead of the player than this, and no nearer (m). */
const FAR = 7;
const CLOSE = 0.9;
/** The lamp hangs at the hip: aimed a little higher far off, it finds a face as well as a chest (m). */
const LIFT = 0.4;
/** How high the lamp is held (m). */
const HAND = 1;
/** Looking less far down than `from` (rad), a beam `length` m long there grows at `rate` a radian. */
const EVEN = { from: (21 * Math.PI) / 180, length: 3.9, rate: (0.085 * 180) / Math.PI } as const;

/**
 * Where the beam goes when the view does: `point`, on the crosshair's line, is moved along it,
 * within reach of a held light (on level ground upright, below it on a wide screen). Looking
 * down, the line reaches the player's own feet and passes behind them; the beam stops ahead of
 * them, or it would fold up from a long one to a spot, and back, within a few degrees.
 */
export function landBeam(
  eye: Vector3,
  at: { x: number; y: number; z: number },
  point: Vector3,
  portrait: number,
): void {
  const [dx, dy, dz] = [point.x - eye.x, point.y - eye.y, point.z - eye.z];
  const all = Math.hypot(dx, dz);
  if (all < 1e-6) return;
  const back = Math.hypot(at.x - eye.x, at.z - eye.z);
  const reach = Math.max(back + CLOSE, Math.min(all, back + FAR));
  const share = reach / all;
  const lift = LIFT * Math.min(1, (reach - back - CLOSE) / (FAR - CLOSE));
  let y = eye.y + dy * Math.min(1, share) + lift;
  const down = Math.atan2(-dy, all);
  if (down > 0 && down < EVEN.from && portrait < 1) {
    // On a wide screen the line starts beside the player and overtakes the beam just below level: a
    // degree would shorten it by a sixth. It starts down earlier there, and evenly.
    const long = (EVEN.length * Math.exp(EVEN.rate * (EVEN.from - down))) / (1 - portrait);
    y = Math.min(y, at.y + HAND - (reach - back) * Math.tan(Math.asin(HAND / long)));
  }
  point.set(eye.x + dx * share, y, eye.z + dz * share);
}

/**
 * How much of the glow an eye sees, 0 to 1. It is drawn on the outside of its cone, so from within
 * there is none: it has to fade before, or it goes out between two frames.
 */
export function glowSeen(eye: Vector3, lens: Vector3, aim: Vector3): number {
  const [x, y, z] = [eye.x - lens.x, eye.y - lens.y, eye.z - lens.z];
  const along = x * aim.x + y * aim.y + z * aim.z;
  const out = Math.sqrt(Math.max(0, x * x + y * y + z * z - along * along));
  // From the cone's side, or from the flat of its far end.
  const side = (out * LENGTH - along * WIDE) / Math.hypot(LENGTH, WIDE);
  return Math.min(1, Math.max(0, Math.max(side, along - LENGTH) / CLEAR));
}

/**
 * How far the lit air reaches: `reach` (m), or to the first of `trunks` the beam falls on. The glow
 * of the air behind one would lie over its bark, and end on it in a hard line where the cone goes
 * in. As the beam comes to lie on a trunk its air draws back with it, not between two frames.
 */
export function airReach(
  lens: Vector3,
  aim: Vector3,
  reach: number,
  trunks: readonly { readonly x: number; readonly z: number; readonly r: number }[],
): number {
  const flat = Math.hypot(aim.x, aim.z);
  if (flat < 1e-3) return reach;
  const [x, z] = [aim.x / flat, aim.z / flat];
  let least = reach;
  for (const t of trunks) {
    const [dx, dz] = [t.x - lens.x, t.z - lens.z];
    const along = dx * x + dz * z;
    const bark = Math.max(0, along - t.r) / flat;
    if (along < 0 || bark >= least) continue;
    // From its edge a little outside the beam's bright middle to well inside it.
    const aside = Math.abs(dx * z - dz * x) - t.r;
    const middle = (WIDE / LENGTH) * along;
    const on = Math.min(1, Math.max(0, (0.6 * middle - aside) / (0.8 * middle + 1e-3)));
    least = Math.min(least, reach + (bark - reach) * on * on * (3 - 2 * on));
  }
  return least;
}

/**
 * The lit air of the viewer's own flashlight, as seen from behind their shoulder. The game's cone
 * is a shell, brightest where you face its side: looking along it there is nothing to see. This one
 * adds up the light along each line of sight through it, in eight steps. It is brightest a few
 * metres out, past the shoulder, and has no tip at the lens.
 */
export class LitAir {
  readonly mesh: Mesh<ConeGeometry, ShaderMaterial>;
  private readonly on = { value: 0 };
  private power = 0;
  private readonly reach = { value: LENGTH };

  constructor() {
    const cone = new ConeGeometry(WIDE, LENGTH, 20, 1, false);
    cone.rotateX(Math.PI);
    cone.translate(0, LENGTH / 2, 0);
    const material = new ShaderMaterial({
      uniforms: {
        uLens: { value: new Vector3() },
        uAim: { value: new Vector3(0, 0, -1) },
        uColor: { value: new Color(1, 0.93, 0.78) },
        uOn: this.on,
        uReach: this.reach,
      },
      vertexShader: /* glsl */ `
varying vec3 vWorld;
void main() {
  vWorld = ( modelMatrix * vec4( position, 1.0 ) ).xyz;
  gl_Position = projectionMatrix * viewMatrix * vec4( vWorld, 1.0 );
}`,
      fragmentShader: /* glsl */ `
uniform vec3 uLens; uniform vec3 uAim; uniform vec3 uColor; uniform float uOn; uniform float uReach;
varying vec3 vWorld;
void main() {
  vec3 ray = normalize( vWorld - cameraPosition );
  // From where the line passes the lens to where the beam lands.
  float along = max( dot( ray, uAim ), 0.2 );
  float before = dot( uLens - cameraPosition, uAim );
  float near = max( 0.0, before / along );
  float far = max( near, ( before + uReach ) / along );
  float stride = ( far - near ) / 8.0;
  float sum = 0.0;
  for ( int i = 0; i < 8; i ++ ) {
    vec3 p = cameraPosition + ray * ( near + stride * ( float( i ) + 0.5 ) ) - uLens;
    float s = dot( p, uAim );
    float r = length( p - uAim * s ) / ( 0.05 + s * ${(WIDE / LENGTH).toFixed(3)} );
    sum += exp( - 5.0 * r * r ) * smoothstep( 0.6, 3.2, s ) * ( 1.0 - smoothstep( 5.0, ${LENGTH.toFixed(1)}, s ) );
  }
  gl_FragColor = vec4( uColor * uOn * sum * stride, 1.0 );
}`,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      fog: false,
    });
    this.mesh = new Mesh(cone, material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 10;
  }

  /** Once a frame: from the lens, along the unit vector `aim`, for `reach` m. `power` 0 hides it. */
  update(lens: Vector3, aim: Vector3, reach: number, power: number): void {
    this.reach.value = Math.min(LENGTH, reach);
    this.power = power;
    this.mesh.position.copy(lens);
    this.mesh.quaternion.setFromUnitVectors(UP, aim);
    (this.mesh.material.uniforms.uLens!.value as Vector3).copy(lens);
    (this.mesh.material.uniforms.uAim!.value as Vector3).copy(aim);
  }

  /** Once a frame, when the camera is where it will be. */
  seen(eye: Vector3): void {
    const { uLens, uAim } = this.mesh.material.uniforms;
    // Against the open sky the lit air would hang there as a smudge.
    const up = Math.min(1, Math.max(0, ((uAim!.value as Vector3).y - 0.05) / 0.4));
    this.on.value =
      this.power *
      (1 - up * up * (3 - 2 * up)) *
      glowSeen(eye, uLens!.value as Vector3, uAim!.value as Vector3);
    this.mesh.visible = this.on.value > 0;
  }
}
