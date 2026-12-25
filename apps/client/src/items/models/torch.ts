import { AdditiveBlending, Color, Group, Mesh, PointLight, ShaderMaterial, Vector3 } from 'three';
import { paint, sweep } from '../kit/geometry';
import { fbm3, noise3 } from '../kit/noise';
import { defineItemModel, surfaceRefs, type ItemModelKit } from '../model';

/**
 * A lit torch: a bark-covered handle (Poly Haven "Bark Brown 02") with pitch-soaked cloth wound
 * round its head (Poly Haven "Denim Fabric 04" weave, darkened), charred at the top, burning with
 * a small flame in the palette's flame-core and ember colours.
 */

const HANDLE = 0.5;
const HEAD = 0.13;

/** A soft flame layer: bright at its heart and base, fading out at its edges and tip. */
function flameMaterial(core: number, edge: number, strength: number): ShaderMaterial {
  return new ShaderMaterial({
    uniforms: {
      core: { value: new Color(core) },
      edge: { value: new Color(edge) },
      strength: { value: strength },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vView;
      varying float vHeight;
      void main() {
        vHeight = uv.y;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vView = -mv.xyz;
        vNormal = normalMatrix * normal;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 core;
      uniform vec3 edge;
      uniform float strength;
      varying vec3 vNormal;
      varying vec3 vView;
      varying float vHeight;
      void main() {
        float facing = abs(dot(normalize(vNormal), normalize(vView)));
        float body = pow(facing, 1.6) * (1.0 - smoothstep(0.35, 1.0, vHeight));
        vec3 color = mix(core, edge, smoothstep(0.05, 0.75, vHeight + (1.0 - facing) * 0.4));
        gl_FragColor = vec4(color * strength * body, body);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
    blending: AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
}

function flame(kit: ItemModelKit, height: number, radius: number, lean: number, seed: number) {
  return sweep({
    path: (t) =>
      new Vector3(
        lean * t * t + 0.004 * noise3(t * 3, seed, 0, 1) * t,
        t * height,
        0.003 * noise3(t * 3, seed, 1, 1) * t,
      ),
    radius: (t, a) => {
      const body = Math.pow(Math.sin(Math.PI * Math.pow(t, 0.55)), 1.3);
      return radius * body * (1 + 0.12 * noise3(a * 1.5, t * 4, seed, 2));
    },
    lengthSegments: kit.segments(48, 6),
    radialSegments: kit.segments(32, 8),
    vScale: height,
  });
}

export default defineItemModel({
  asset: 'models/items/torch',
  uses: [...surfaceRefs('bark'), ...surfaceRefs('canvas')],
  async build(kit) {
    const root = new Group();
    const bark = await kit.surface('bark', { repeat: [1, 3], color: 0xa89c8c, normalScale: 1.4 });
    const handle = sweep({
      path: (t) => new Vector3(0.006 * Math.sin(t * 2.2), (t - 1) * HANDLE + HEAD * 0.6, 0),
      radius: (t, a) => {
        const end = Math.min(1, t / 0.01);
        return (
          (0.0145 + 0.002 * (1 - t)) * Math.sqrt(end) * (1 + 0.05 * noise3(a * 2, t * 20, 0, 3))
        );
      },
      lengthSegments: kit.segments(120, 10),
      radialSegments: kit.segments(32, 8),
      uRepeat: 1,
      vScale: 0.2,
    });
    root.add(new Mesh(handle, bark));

    const cloth = await kit.surface('canvas', {
      repeat: [3, 8],
      color: 0x5a4a3a,
      roughness: 0.55,
      normalScale: 1.5,
      vertexColors: true,
    });
    const head = sweep({
      path: (t) => new Vector3(0, t * HEAD - 0.005, 0),
      radius: (t, a) => {
        const bulge = Math.sin(Math.PI * Math.min(1, t * 1.05)) ** 0.5;
        // Wraps: a strip wound four times round, each turn a ridge.
        const wrap = Math.pow(Math.max(0, Math.cos(a - t * Math.PI * 2 * 4)), 6);
        const close = t > 0.97 ? Math.sqrt(Math.max(0, 1 - ((t - 0.97) / 0.03) ** 2)) : 1;
        return (
          (0.016 + 0.012 * bulge + 0.0028 * wrap + 0.001 * fbm3(a * 3, t * 30, 0, 3, 9)) * close
        );
      },
      lengthSegments: kit.segments(160, 12),
      radialSegments: kit.segments(64, 10),
      uRepeat: 2,
      vScale: 0.06,
    });
    paint(head, (p) => {
      // Soaked dark through, charred black at the top, a little paler where it was tucked in.
      const top = Math.min(1, Math.max(0, (p.y - HEAD * 0.55) / (HEAD * 0.45)));
      const k = 0.85 - 0.6 * top * (0.7 + 0.3 * noise3(p.x * 200, p.y * 200, p.z * 200, 4));
      return [k, k * 0.93, k * 0.86];
    });
    root.add(new Mesh(head, cloth));

    const base = HEAD * 0.92;
    const outer = new Mesh(
      flame(kit, 0.16, 0.034, 0.012, 1),
      flameMaterial(0xffb347, 0xff6a24, 2.2),
    );
    const inner = new Mesh(
      flame(kit, 0.09, 0.02, 0.006, 2),
      flameMaterial(0xfff0c0, 0xffc45c, 3.2),
    );
    for (const m of [outer, inner]) {
      m.position.y = base;
      m.castShadow = false;
      m.receiveShadow = false;
      root.add(m);
    }
    const glow = new PointLight(0xffa64d, 0.06, 0.6, 2);
    glow.position.set(0, base + 0.03, 0.01);
    root.add(glow);
    return root;
  },
  icon: { yaw: 0, pitch: 10, roll: -32 },
});
