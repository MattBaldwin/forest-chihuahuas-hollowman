import {
  AdditiveBlending,
  Color,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Float32BufferAttribute,
  Mesh,
  ShaderMaterial,
} from 'three';
import type { LookSettings } from '../../engine/look/look-settings';
import { MOON_DIRECTION } from '../../engine/look/night-sky';
import type { CanopyShade } from './canopy-shade';

/** One candidate shaft per cell of this grid, in metres. */
const CELL = 9;
const REACH = 58;
const MAX = 48;
/** Light comes down where canopy is broken: neither open sky nor closed thicket. */
const SHADE = [0.4, 0.86] as const;

const hash = (x: number, z: number, k: number) => {
  const h = Math.sin(x * 127.1 + z * 311.7 + k * 74.7) * 43758.5453;
  return h - Math.floor(h);
};

/**
 * Sunlight standing in the air under broken canopy (#259): soft additive beams along the sun's
 * direction, at fixed places in the forest, turned to face the camera. One draw, daytime only.
 */
export class SunShafts {
  readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  private readonly spots: InstancedBufferAttribute;
  private readonly shade: Pick<CanopyShade, 'at'>;
  private readonly heightAt: (x: number, z: number) => number;
  private last: { x: number; z: number } | null = null;

  constructor(shade: Pick<CanopyShade, 'at'>, heightAt: (x: number, z: number) => number) {
    this.shade = shade;
    this.heightAt = heightAt;
    const g = new InstancedBufferGeometry();
    g.setAttribute(
      'position',
      new Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3),
    );
    g.setIndex([0, 1, 2, 0, 2, 3]);
    // x, y, z of the foot, and a roll (width, strength).
    this.spots = new InstancedBufferAttribute(new Float32Array(MAX * 4), 4);
    g.setAttribute('spot', this.spots);
    g.instanceCount = 0;
    const material = new ShaderMaterial({
      name: 'sun-shafts',
      uniforms: {
        uSun: { value: MOON_DIRECTION.clone() },
        uColor: { value: new Color() },
        uStrength: { value: 0 },
      },
      vertexShader: SHAFT_VERTEX,
      fragmentShader: SHAFT_FRAGMENT,
      blending: AdditiveBlending,
      depthWrite: false,
      transparent: true,
      side: DoubleSide,
      fog: false,
    });
    this.mesh = new Mesh(g, material);
    this.mesh.name = 'sun-shafts';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  update(look: LookSettings, camera: { x: number; z: number }): void {
    const { uColor, uStrength } = this.mesh.material.uniforms;
    const c = look.day.sunColor;
    (uColor!.value as Color).setRGB(c.r, c.g, c.b);
    uStrength!.value = look.day.shafts;
    if (this.last && Math.hypot(camera.x - this.last.x, camera.z - this.last.z) < 4) return;
    this.last = { x: camera.x, z: camera.z };
    let n = 0;
    const cx = Math.round(camera.x / CELL);
    const cz = Math.round(camera.z / CELL);
    const r = Math.ceil(REACH / CELL);
    // Nearest rings of cells first, so the limit drops the farthest.
    for (let ring = 0; ring <= r && n < MAX; ring++)
      for (let dz = -ring; dz <= ring && n < MAX; dz++)
        for (let dx = -ring; dx <= ring && n < MAX; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
          const ix = cx + dx;
          const iz = cz + dz;
          if (hash(ix, iz, 0) > 0.6) continue;
          const x = (ix + hash(ix, iz, 1) - 0.5) * CELL;
          const z = (iz + hash(ix, iz, 2) - 0.5) * CELL;
          const s = this.shade.at(x, z);
          if (s < SHADE[0] || s > SHADE[1]) continue;
          if (this.besideDark(x, z)) continue;
          this.spots.setXYZW(n++, x, this.heightAt(x, z), z, hash(ix, iz, 3));
        }
    this.mesh.geometry.instanceCount = n;
    this.spots.needsUpdate = true;
  }

  /** Is a closed stand next to this spot? Dark places keep their dark: no beam stands before them. */
  private besideDark(x: number, z: number): boolean {
    let closed = 0;
    for (const d of [8, 14, 22])
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        if (this.shade.at(x + Math.cos(a) * d, z + Math.sin(a) * d) > 0.9) closed++;
      }
    return closed >= 4;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }
}

const SHAFT_VERTEX = /* glsl */ `
attribute vec4 spot;
uniform vec3 uSun;
uniform float uStrength;
varying vec2 vUv;
varying float vAmount;
varying float vRoll;
void main() {
  vec3 foot = spot.xyz;
  float len = 15.0 + 6.0 * fract( spot.w * 7.0 );
  vec3 mid = foot + uSun * len * 0.4;
  vec3 view = mid - cameraPosition;
  float dist = length( view );
  vec3 across = normalize( cross( uSun, view / max( dist, 1e-3 ) ) + vec3( 1e-4 ) );
  // Wider where the beam opens out towards the ground; nothing at all at night.
  float width = ( 0.5 + 1.1 * spot.w ) * mix( 1.25, 0.8, position.y ) * step( 0.004, uStrength );
  vec3 p = foot + uSun * len * position.y + across * position.x * width;
  vUv = vec2( position.x, position.y );
  vRoll = spot.w;
  // Air scatters sunlight forwards: beams are strongest looking towards the sun.
  float towards = 0.35 + 0.65 * pow( clamp( dot( view / max( dist, 1e-3 ), uSun ) * 0.5 + 0.5, 0.0, 1.0 ), 2.0 );
  vAmount = uStrength * towards * smoothstep( 4.0, 12.0, dist ) * ( 1.0 - smoothstep( 38.0, 56.0, dist ) );
  gl_Position = projectionMatrix * viewMatrix * vec4( p, 1.0 );
}`;

const SHAFT_FRAGMENT = /* glsl */ `
uniform vec3 uColor;
varying vec2 vUv;
varying float vAmount;
varying float vRoll;
void main() {
  float edge = 1.0 - vUv.x * vUv.x;
  float streaks = 0.72 + 0.28 * sin( vUv.x * 9.0 + vRoll * 40.0 ) * sin( vUv.x * 4.0 + vRoll * 17.0 );
  float along = smoothstep( 0.0, 0.22, vUv.y ) * ( 1.0 - smoothstep( 0.55, 1.0, vUv.y ) );
  gl_FragColor = vec4( uColor * vec3( 1.0, 0.94, 0.74 ) * ( edge * edge * streaks * along * vAmount * 0.16 ), 1.0 );
}`;
