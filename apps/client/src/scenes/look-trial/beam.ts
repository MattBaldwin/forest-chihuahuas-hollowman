import { AdditiveBlending, Color, ConeGeometry, Mesh, ShaderMaterial, Vector3 } from 'three';

/** How far the lit air reaches (m), and the beam's radius at that range. */
const LENGTH = 11;
const WIDE = 2.6;
const UP = new Vector3(0, 1, 0);
/** The glow is gone by the time an eye gets into the beam, and whole again this far outside (m). */
const CLEAR = 1;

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
    this.on.value = this.power * glowSeen(eye, uLens!.value as Vector3, uAim!.value as Vector3);
    this.mesh.visible = this.on.value > 0;
  }
}
