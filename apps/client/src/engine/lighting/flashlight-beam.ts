import {
  AdditiveBlending,
  CircleGeometry,
  Color,
  ConeGeometry,
  DataTexture,
  DoubleSide,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  type Object3D,
  RGBAFormat,
  ShaderMaterial,
  SRGBColorSpace,
  Vector3,
} from 'three';

/**
 * The flashlight cookie's brightness at a normalised radius `r` (0 centre, 1 the cone's edge): a
 * soft hotspot over a wide, smooth falloff. Static and noise-free (owner feedback on #132: no
 * "dancing lights" in the beam), and never increasing outwards, so it has no rings or speckles.
 */
export function cookieProfile(r: number): number {
  if (r >= 1) return 0;
  const hotspot = Math.exp(-((r / 0.3) ** 2));
  const spill = 1 - smoothstep(0.55, 1, r);
  return Math.min(1, 0.32 * spill + 0.68 * hotspot);
}

function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/** The cookie as a texture for a spot light's `map` (shared by every flashlight). */
export function createBeamCookie(size = 128): DataTexture {
  const data = new Uint8Array(size * size * 4);
  const c = (size - 1) / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = Math.round(255 * cookieProfile(Math.hypot(x - c, y - c) / c));
      data.set([v, v, v, 255], (y * size + x) * 4);
    }
  }
  const tex = new DataTexture(data, size, size, RGBAFormat);
  tex.colorSpace = SRGBColorSpace;
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

const CONE_VERT = /* glsl */ `
  uniform float uLength;
  varying float vAlong;
  varying vec3 vWorld;
  varying vec3 vNormalW;
  void main() {
    // The cone is built tip-first along +Y (0 at the lens, 1 at the far end).
    vAlong = clamp(position.y / uLength, 0.0, 1.0);
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const CONE_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uStrength;
  uniform float uGroundY;
  uniform float uFogDensity;
  varying float vAlong;
  varying vec3 vWorld;
  varying vec3 vNormalW;
  void main() {
    vec3 toEye = normalize(cameraPosition - vWorld);
    // Bright where we look through the most beam (facing the cone's surface), soft at the rim.
    float facing = abs(dot(normalize(vNormalW), toEye));
    float body = pow(facing, 2.0);
    // Fades in over the first few centimetres (no hard tip at the lens) and out along its length.
    // Clamped here too (#215): with MSAA, a pixel whose centre lies just off the far rim is still
    // shaded, with vAlong extrapolated past 1, and pow() of a negative base is NaN.
    float a = clamp(vAlong, 0.0, 1.0);
    float along = smoothstep(0.0, 0.06, a) * pow(1.0 - a, 1.6);
    // Fades out where it meets the ground, so the cone never shows a cut line.
    float ground = smoothstep(0.0, 1.1, vWorld.y - uGroundY);
    // Distant beams sink into the fog like everything else.
    float fog = exp(-uFogDensity * distance(cameraPosition, vWorld));
    gl_FragColor = vec4(uColor * (uStrength * body * along * ground * fog), 1.0);
  }
`;

const POOL_FRAG = /* glsl */ `
  uniform vec3 uColor;
  uniform float uStrength;
  varying vec2 vUv;
  void main() {
    float r = length(vUv - 0.5) * 2.0;
    float hot = exp(-(r / 0.45) * (r / 0.45));
    float edge = 1.0 - smoothstep(0.6, 1.0, r);
    gl_FragColor = vec4(uColor * uStrength * (0.35 * edge + 0.65 * hot), 1.0);
  }
`;

const POOL_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const UP = new Vector3(0, 1, 0);

/**
 * What a flashlight looks like beyond its real light: a faint, static, volumetric-looking cone
 * from the lens, and (only when the light budget has no spot light left for it) a soft pool of
 * light where the beam meets the ground. Both are a single additive draw with no texture lookups.
 */
export class FlashlightBeam {
  readonly cone: Mesh<ConeGeometry, ShaderMaterial>;
  readonly pool: Mesh<CircleGeometry, ShaderMaterial>;
  private readonly length: number;
  private readonly tmp = new Vector3();

  constructor(length = 9) {
    this.length = length;
    // Unit radius at the far end; scaled to the beam's angle each frame. Open-ended, tip at y = 0.
    const geo = new ConeGeometry(1, length, 32, 8, true);
    geo.rotateX(Math.PI); // tip at +Y → flip so the tip sits at the origin, opening along +Y
    geo.translate(0, length / 2, 0);
    const material = new ShaderMaterial({
      uniforms: {
        uLength: { value: length },
        uColor: { value: new Color() },
        uStrength: { value: 0 },
        uGroundY: { value: -1e6 },
        uFogDensity: { value: 0.04 },
      },
      vertexShader: CONE_VERT,
      fragmentShader: CONE_FRAG,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      side: DoubleSide,
      fog: false,
    });
    this.cone = new Mesh(geo, material);
    this.cone.frustumCulled = false;
    this.cone.renderOrder = 10;

    const poolGeo = new CircleGeometry(1, 32);
    poolGeo.rotateX(-Math.PI / 2);
    const poolMaterial = new ShaderMaterial({
      uniforms: { uColor: { value: new Color() }, uStrength: { value: 0 } },
      vertexShader: POOL_VERT,
      fragmentShader: POOL_FRAG,
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      fog: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    this.pool = new Mesh(poolGeo, poolMaterial);
    this.pool.visible = false;
    this.pool.renderOrder = 9;
  }

  addTo(parent: Object3D): void {
    parent.add(this.cone, this.pool);
  }

  /**
   * Place the beam at the lens, pointing along `dir` (unit). `strength` 0 hides it. `groundY` is
   * the ground's height under the lens; `poolAt`, when given, is where the beam meets the ground
   * and shows the fake pool there (a remote flashlight with no real light this frame).
   */
  update(
    origin: Vector3,
    dir: Vector3,
    halfAngle: number,
    color: Color,
    strength: number,
    groundY: number,
    fogDensity: number,
    poolAt: Vector3 | null,
    cone = true,
  ): void {
    const visible = strength > 0;
    this.cone.visible = visible && cone;
    this.pool.visible = visible && poolAt !== null;
    if (!visible) return;
    // The geometry is unit radius at its far end: widen it to the light's angle at that range,
    // a little inside the light's edge so the soft rim of the cone sits within the penumbra.
    const r = Math.tan(halfAngle) * this.length * 0.85;
    this.cone.position.copy(origin);
    this.cone.quaternion.setFromUnitVectors(UP, dir);
    this.cone.scale.set(r, 1, r);
    const u = this.cone.material.uniforms;
    (u.uColor!.value as Color).copy(color);
    u.uStrength!.value = strength;
    u.uGroundY!.value = groundY;
    u.uFogDensity!.value = fogDensity;
    if (poolAt) {
      const d = this.tmp.copy(poolAt).sub(origin).length();
      const size = Math.max(0.4, Math.tan(halfAngle) * d * 1.1);
      this.pool.position.copy(poolAt);
      this.pool.position.y += 0.03;
      this.pool.scale.set(size, 1, size);
      const p = this.pool.material.uniforms;
      (p.uColor!.value as Color).copy(color);
      // As bright as the real light's pool would be at that range (inverse-square, soft).
      p.uStrength!.value = (strength * 2.2) / (1 + d * d * 0.04);
    }
  }

  dispose(): void {
    this.cone.removeFromParent();
    this.pool.removeFromParent();
    this.cone.geometry.dispose();
    this.cone.material.dispose();
    this.pool.geometry.dispose();
    this.pool.material.dispose();
  }
}

/**
 * Where a ray from `origin` along `dir` first meets the ground `heightAt`, within `range` metres
 * (written into `out`); null if it never does. Marches in fixed steps then bisects (no allocation).
 */
export function beamGroundHit(
  origin: Vector3,
  dir: Vector3,
  range: number,
  heightAt: (x: number, z: number) => number,
  out: Vector3,
): Vector3 | null {
  const steps = 24;
  let prev = 0;
  for (let i = 1; i <= steps; i++) {
    const t = (range * i) / steps;
    const y = origin.y + dir.y * t;
    if (y <= heightAt(origin.x + dir.x * t, origin.z + dir.z * t)) {
      let lo = prev;
      let hi = t;
      for (let k = 0; k < 6; k++) {
        const mid = (lo + hi) / 2;
        const my = origin.y + dir.y * mid;
        if (my <= heightAt(origin.x + dir.x * mid, origin.z + dir.z * mid)) hi = mid;
        else lo = mid;
      }
      out.copy(origin).addScaledVector(dir, hi);
      out.y = heightAt(out.x, out.z);
      return out;
    }
    prev = t;
  }
  return null;
}
