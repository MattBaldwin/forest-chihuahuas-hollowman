/**
 * Finds things that are drawn near black by day (#259): boulders, log ends and the like whose shaded
 * side had no light at all. The view is drawn twice off screen, once lit and once with a colour per
 * object, and each object's own pixels are measured. For the end-to-end tests and captures only.
 */
import {
  type Camera,
  Color,
  DataUtils,
  HalfFloatType,
  type InstancedMesh,
  type Material,
  type Mesh,
  MeshBasicMaterial,
  NoBlending,
  type Scene,
  type Texture,
  Vector3,
  type WebGLRenderer,
  WebGLRenderTarget,
} from 'three';

/**
 * Light (linear, as drawn) under which an object is a black shape by day: half its pixels are darker
 * than this. The boulders that prompted it measured 0.002 to 0.0043; trees inside the thickets, which
 * are meant to be dark, from 0.0067.
 */
export const NEAR_BLACK = 0.006;
/** Smaller than this on screen (pixels of the 480-wide picture) and nobody can tell. */
const LEAST_PIXELS = 60;

export interface DarkObject {
  name: string;
  pixels: number;
  /** The median light of its pixels. */
  light: number;
  /** Metres from the camera. */
  away: number;
}

type Drawn = Mesh & { isInstancedMesh?: boolean };

const idMaterial = (m: Material & { map?: Texture | null }, id: number) => {
  const out = new MeshBasicMaterial({
    color: new Color().setRGB((id & 255) / 255, (id >> 8) / 255, 0),
    side: m.side,
    alphaTest: m.alphaTest,
    map: m.alphaTest > 0 ? (m.map ?? null) : null,
    blending: NoBlending,
    fog: false,
    toneMapped: false,
  });
  out.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nflat varying int vId;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vId = gl_InstanceID;
        #else
          vId = 0;
        #endif`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nflat varying int vId;')
      .replace(
        '#include <dithering_fragment>',
        'gl_FragColor = vec4( diffuse.rg, float( vId & 255 ) / 255.0, float( vId >> 8 ) / 255.0 );',
      );
  };
  out.customProgramCacheKey = () => 'shade-walk-id';
  return out;
};

/** Objects within `reach` metres of the camera darker than `below`. `skip`: materials left out. */
export function nearBlackObjects(
  renderer: WebGLRenderer,
  scene: Scene,
  camera: Camera,
  skip: (m: Material) => boolean,
  reach = 16,
  below = NEAR_BLACK,
): DarkObject[] {
  const w = 480;
  const h = Math.round((w * renderer.domElement.height) / renderer.domElement.width);
  const lit = new WebGLRenderTarget(w, h, { type: HalfFloatType });
  const ids = new WebGLRenderTarget(w, h);
  const before = renderer.getRenderTarget();
  const meshes: Drawn[] = [];
  const swapped: [Drawn, Material | Material[]][] = [];
  const made: Material[] = [];
  const hidden: [Drawn, number][] = [];
  const background = scene.background;
  try {
    renderer.setRenderTarget(lit);
    renderer.clear();
    renderer.render(scene, camera);
    scene.traverseVisible((o) => {
      const mesh = o as Drawn;
      if (!mesh.isMesh) return;
      const own = mesh.material;
      const all = Array.isArray(own) ? own : [own];
      swapped.push([mesh, own]);
      // Effects drawn over the scene are not objects: left out of the picture altogether.
      const id = all.some((m) => m.transparent || skip(m)) ? 0 : meshes.push(mesh);
      const next = all.map((m) => {
        const x = idMaterial(m, id);
        x.visible = m.visible && !m.transparent;
        made.push(x);
        return x;
      });
      mesh.material = Array.isArray(own) ? next : next[0]!;
      // Nothing of it belongs in the picture. The material alone doesn't see to that: the shade under
      // the boots takes its own back as it is drawn, and its tone would read as an object's number.
      if (next.every((m) => !m.visible)) {
        hidden.push([mesh, mesh.layers.mask]);
        mesh.layers.mask = 0;
      }
    });
    scene.background = null;
    renderer.setRenderTarget(ids);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    renderer.render(scene, camera);
    const light = new Uint16Array(w * h * 4);
    const id = new Uint8Array(w * h * 4);
    renderer.readRenderTargetPixels(lit, 0, 0, w, h, light);
    renderer.readRenderTargetPixels(ids, 0, 0, w, h, id);
    const found = new Map<number, number[]>();
    for (let i = 0; i < id.length; i += 4) {
      const mesh = id[i]! + id[i + 1]! * 256;
      if (!mesh) continue;
      const key = mesh * 65536 + id[i + 2]! + id[i + 3]! * 256;
      const c = [0, 1, 2].map((k) => DataUtils.fromHalfFloat(light[i + k]!));
      const y = 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
      const list = found.get(key);
      if (list) list.push(y);
      else found.set(key, [y]);
    }
    const eye = new Vector3().setFromMatrixPosition(camera.matrixWorld);
    const at = new Vector3();
    const dark: DarkObject[] = [];
    for (const [key, list] of found) {
      if (list.length < LEAST_PIXELS) continue;
      const mesh = meshes[Math.floor(key / 65536) - 1]!;
      if (mesh.isInstancedMesh) {
        // Not from its array: a list may hold more than places (`Scatter`).
        const e = (mesh as unknown as InstancedMesh).instanceMatrix;
        const k = key % 65536;
        at.set(e.getComponent(k, 12), e.getComponent(k, 13), e.getComponent(k, 14)).applyMatrix4(
          mesh.matrixWorld,
        );
      } else at.setFromMatrixPosition(mesh.matrixWorld);
      const away = at.distanceTo(eye);
      if (away > reach) continue;
      list.sort((a, b) => a - b);
      const y = list[list.length >> 1]!;
      if (y >= below) continue;
      const first = Array.isArray(mesh.material) ? swapped.find(([m]) => m === mesh)![1] : null;
      const names = (first ? (first as Material[]) : [swapped.find(([m]) => m === mesh)![1]])
        .map((m) => (m as Material).name)
        .join('+');
      dark.push({ name: `${mesh.name} (${names})`, pixels: list.length, light: y, away });
    }
    return dark.sort((a, b) => b.pixels - a.pixels);
  } finally {
    for (const [mesh, own] of swapped) mesh.material = own;
    for (const [mesh, mask] of hidden) mesh.layers.mask = mask;
    for (const m of made) m.dispose();
    scene.background = background;
    renderer.setRenderTarget(before);
    lit.dispose();
    ids.dispose();
  }
}
