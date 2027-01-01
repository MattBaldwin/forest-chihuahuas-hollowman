import {
  AgXToneMapping,
  BackSide,
  Box3,
  Color,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  PCFShadowMap,
  PerspectiveCamera,
  PMREMGenerator,
  Scene,
  Sphere,
  SphereGeometry,
  Vector3,
  type Object3D,
  type WebGLRenderer,
} from 'three';
import type { IconView } from '../model';

/*
 * The one studio every item icon is rendered in (#194, ADR 0047). The camera never moves; the
 * model is turned into its pose in front of it, so every item gets the same light from the same
 * directions and reads as one set:
 *
 * - a dim warm key from the upper left (about 3500 K: warm means safe, but not so orange that
 *   greens and greys lose their colour);
 * - a cool moonlit rim from behind on the right (about 8000 K), which separates the silhouette
 *   from the dark backdrop;
 * - faint reflections from a dark studio dome, warm below and cold above, so metal and wet
 *   surfaces have something to reflect. It is not a neutral fill (art direction, two-light rule).
 *
 * The dark vignette backdrop is painted behind the render (`render-page.ts`).
 */

/** Vertical field of view: long enough that the perspective stays quiet and objects keep shape. */
export const STUDIO_FOV = 24;

/** How much of the frame the model's silhouette fills at zoom 1 (half-extent in NDC). */
export const STUDIO_FILL = 0.9;
/** Radius of the circle every point stays inside, as a multiple of `STUDIO_FILL`. */
export const STUDIO_CORNER = 0.95;

export interface Studio {
  scene: Scene;
  camera: PerspectiveCamera;
  /** Puts `model` in the studio in its icon pose, framed. Returns a function that removes it. */
  stage(model: Object3D, view: IconView | undefined): () => void;
}

const KEY_COLOR = new Color(1.0, 0.84, 0.68); // ~3500 K
const RIM_COLOR = new Color(0.79, 0.85, 0.9); // moonlight token #c9d8e6

function studioReflections(): Scene {
  const scene = new Scene();
  const dome = new Mesh(
    new SphereGeometry(10, 32, 16),
    new MeshBasicMaterial({ side: BackSide, color: 0x1c1f23 }),
  );
  scene.add(dome);
  // Two soft panels: a warm one low on the key side, a cold one high behind (they read as
  // highlights on metal, never as fill).
  const panel = (color: number, position: Vector3, size: number) => {
    const m = new Mesh(new SphereGeometry(size, 16, 8), new MeshBasicMaterial({ color }));
    m.position.copy(position);
    scene.add(m);
  };
  panel(0xc08a5a, new Vector3(-6, 3, 5), 3.2);
  panel(0x8fa6bf, new Vector3(5, 5, -6), 3);
  return scene;
}

/** The rim light's standard strength. */
const RIM_STRENGTH = 3.4;

export function createStudio(renderer: WebGLRenderer): Studio {
  renderer.toneMapping = AgXToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = PCFShadowMap;

  const scene = new Scene();
  const pmrem = new PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(studioReflections(), 0.02).texture;
  scene.environmentIntensity = 0.8;

  const key = new DirectionalLight(KEY_COLOR, 3.2);
  key.position.set(-1.3, 1.7, 1.5);
  key.castShadow = true;
  key.shadow.mapSize.set(2048, 2048);
  key.shadow.radius = 4;
  key.shadow.bias = -0.0004;
  key.shadow.normalBias = 0.002;
  scene.add(key, key.target);

  const rim = new DirectionalLight(RIM_COLOR, RIM_STRENGTH);
  rim.position.set(1.6, 1.1, -1.4);
  scene.add(rim, rim.target);

  // A trace of sky and ground bounce, cold above and warm-dark below, under the key's level.
  scene.add(new HemisphereLight(0x2a3440, 0x1a120c, 0.35));

  const camera = new PerspectiveCamera(STUDIO_FOV, 1, 0.01, 50);
  camera.position.set(0, 0, 3);
  camera.lookAt(0, 0, 0);
  camera.updateMatrixWorld(true);

  const deg = Math.PI / 180;
  return {
    scene,
    camera,
    stage(model, view) {
      const pivot = new Group();
      const turn = new Group();
      turn.add(model);
      pivot.add(turn);
      // Yaw about the vertical, then pitch toward the camera, then roll in the picture plane.
      turn.rotation.set((view?.pitch ?? 20) * deg, (view?.yaw ?? -35) * deg, 0, 'YXZ');
      pivot.rotation.z = (view?.roll ?? 0) * deg;
      scene.add(pivot);
      rim.intensity = RIM_STRENGTH * (view?.rim ?? 1);
      pivot.updateMatrixWorld(true);
      frame(pivot, camera, STUDIO_FILL * (view?.zoom ?? 1));
      fitShadow(key, pivot);
      model.traverse((n) => {
        if (n instanceof Mesh) {
          n.castShadow = true;
          n.receiveShadow = true;
        }
      });
      return () => {
        scene.remove(pivot);
      };
    },
  };
}

/** Every vertex of every mesh under `root`, in world space. */
function worldVertices(root: Object3D): Vector3[] {
  const out: Vector3[] = [];
  root.updateMatrixWorld(true);
  root.traverse((n) => {
    if (!(n instanceof Mesh) || !n.visible) return;
    const pos = n.geometry.getAttribute('position');
    if (!pos) return;
    for (let i = 0; i < pos.count; i++)
      out.push(new Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(n.matrixWorld));
  });
  return out;
}

/**
 * Centres the silhouette in the frame and moves it along the view axis until its larger
 * half-extent in NDC is `fill`. Measured on the projected vertices, so long thin items (a stick,
 * a maul) and round ones (a stone) fill the square equally.
 */
export function frame(root: Object3D, camera: PerspectiveCamera, fill: number): void {
  const vertices = worldVertices(root);
  if (vertices.length === 0) return;
  // Start from the bounding sphere, then refine on the projection (perspective changes the
  // extent slightly as the object moves, so iterate).
  const box = new Box3().setFromPoints(vertices);
  root.position.sub(box.getCenter(new Vector3()));
  root.updateMatrixWorld(true);
  const v = new Vector3();
  for (let pass = 0; pass < 6; pass++) {
    const pts = worldVertices(root);
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const p of pts) {
      v.copy(p).project(camera);
      minX = Math.min(minX, v.x);
      maxX = Math.max(maxX, v.x);
      minY = Math.min(minY, v.y);
      maxY = Math.max(maxY, v.y);
    }
    const half = Math.max(maxX - minX, maxY - minY) / 2;
    // Distance of the furthest point from the silhouette's centre: kept inside a circle, so a
    // long item lying corner to corner leaves the cell's corners (rarity pip, count) clear.
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    let radial = 0;
    for (const p of pts) {
      v.copy(p).project(camera);
      radial = Math.max(radial, Math.hypot(v.x - cx, v.y - cy));
    }
    // Shift the silhouette's centre onto the view axis, at the object's depth.
    const depth = camera.position.z - root.position.z;
    const tanY = Math.tan(((camera.fov / 2) * Math.PI) / 180);
    root.position.x -= ((minX + maxX) / 2) * depth * tanY;
    root.position.y -= ((minY + maxY) / 2) * depth * tanY;
    // Move along the view axis so the half-extent becomes `fill`, or the furthest point reaches
    // the circle, whichever is closer (extent scales as 1/depth).
    const nextDepth = depth * Math.max(half / fill, radial / (fill * STUDIO_CORNER));
    root.position.z = camera.position.z - nextDepth;
    root.updateMatrixWorld(true);
  }
}

function fitShadow(light: DirectionalLight, root: Object3D): void {
  const sphere = new Box3().setFromObject(root).getBoundingSphere(new Sphere());
  const dir = light.position.clone().normalize();
  light.target.position.copy(sphere.center);
  light.position.copy(sphere.center).addScaledVector(dir, sphere.radius * 4);
  const cam = light.shadow.camera;
  cam.left = -sphere.radius * 1.2;
  cam.right = sphere.radius * 1.2;
  cam.top = sphere.radius * 1.2;
  cam.bottom = -sphere.radius * 1.2;
  cam.near = sphere.radius * 1.5;
  cam.far = sphere.radius * 6.5;
  cam.updateProjectionMatrix();
  light.target.updateMatrixWorld();
  light.updateMatrixWorld();
}
