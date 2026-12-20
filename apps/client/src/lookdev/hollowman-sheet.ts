/**
 * The Hollowman model sheet (#137, dev-only): `/lookdev?sheet=hollowman`. Six views of the rig in
 * neutral studio light, so the creature design can be judged apart from the night grade: front,
 * side, back, the loom, and the split-bark mask closed and snapped open. Not game lighting.
 * Sets `__sheet.ready` once drawn (the clip tool screenshots it).
 */
import { hollowmanBarkMaps } from '../engine/look/bark-material';
import { StopMotionType } from '@fch/content';
import {
  ACESFilmicToneMapping,
  AmbientLight,
  Color,
  DirectionalLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  PlaneGeometry,
  Scene,
  SRGBColorSpace,
  WebGLRenderer,
} from 'three';
import { gameContent } from '../content';
import {
  BODY_POSES,
  createHollowman,
  HollowmanPuppet,
  LOOM_POSE,
  poseHollowman,
  SPLIT,
  type BodyPose,
} from './hollowman';

type V3 = [number, number, number];

interface Panel {
  readonly label: string;
  readonly pose: BodyPose;
  readonly split: number;
  /** Head yaw and roll (the neck twist). */
  readonly head: [number, number];
  readonly camera: V3;
  readonly target: V3;
  readonly fov: number;
}

/** Agent's choice of views. */
export const SHEET_PANELS: readonly Panel[] = [
  {
    label: 'Front',
    pose: BODY_POSES[0]!,
    split: SPLIT.rest,
    head: [0, 0.25],
    camera: [0, 1.6, 6.2],
    target: [0, 1.45, 0],
    fov: 32,
  },
  {
    label: 'Side: the hunch and the long neck',
    pose: BODY_POSES[0]!,
    split: SPLIT.rest,
    head: [0, 0.25],
    camera: [6.2, 1.6, 0.4],
    target: [0, 1.45, 0.4],
    fov: 32,
  },
  {
    label: 'Back: roots trailing from his back and limbs',
    pose: BODY_POSES[2]!,
    split: SPLIT.rest,
    head: [0.4, 0.6],
    camera: [-3.6, 2.2, -4.6],
    target: [0, 1.4, 0.2],
    fov: 32,
  },
  {
    label: 'The loom, neck twisted past human range',
    pose: LOOM_POSE,
    split: SPLIT.open,
    head: [0.5, 0.95],
    camera: [3.4, 1.5, 3.6],
    target: [0, 1.55, 0.6],
    fov: 34,
  },
  {
    label: 'Mask at rest, hollow chest below',
    pose: BODY_POSES[0]!,
    split: SPLIT.rest,
    head: [0, 0.12],
    camera: [0.15, 2.36, 2.25],
    target: [0, 2.47, 1.0],
    fov: 30,
  },
  {
    label: 'Mask split open on the snap',
    pose: BODY_POSES[0]!,
    split: SPLIT.open,
    head: [0, 0.12],
    camera: [0.15, 2.36, 2.25],
    target: [0, 2.47, 1.0],
    fov: 30,
  },
];

export async function startHollowmanSheet(container: HTMLElement): Promise<void> {
  await hollowmanBarkMaps().ready;
  const W = 1600;
  const H = 900;
  const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.5;
  // Native resolution for 2x captures (the clip tool shoots at deviceScaleFactor 2).
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.setSize(W, H);
  renderer.setScissorTest(true);
  container.appendChild(renderer.domElement);

  const scene = new Scene();
  scene.background = new Color('#2b2f35');
  scene.add(new AmbientLight('#ffffff', 0.5));
  const key = new DirectionalLight('#fff4e6', 3.2);
  key.position.set(2.5, 4, 3.5);
  const rim = new DirectionalLight('#b9d2ff', 2.2);
  rim.position.set(-3, 2.5, -3.5);
  scene.add(key, rim);
  const floor = new Mesh(new PlaneGeometry(12, 12), new MeshStandardMaterial({ color: '#4a4e55' }));
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  const rig = createHollowman();
  scene.add(rig.root);
  const motion = gameContent().require(StopMotionType, 'stop-motion.hollowman');
  const puppet = new HollowmanPuppet(rig, motion, 'sheet', { x: 0, z: 0, yaw: 0 }, () => 0);

  const cols = 3;
  const pw = W / cols;
  const ph = H / 2;
  const camera = new PerspectiveCamera(32, pw / ph, 0.05, 50);
  const labels = document.createElement('div');
  labels.style.cssText = `position:absolute;left:0;top:0;width:${W}px;height:${H}px;pointer-events:none;font:600 15px system-ui,sans-serif;color:#e8e2d6`;
  SHEET_PANELS.forEach((p, i) => {
    const head = puppet.state.head.value as number[];
    head[0] = p.head[0];
    head[1] = 0;
    head[2] = p.head[1];
    poseHollowman(rig, puppet.state, p.pose, p.split, puppet.restAnkle);
    rig.skeleton.update();
    const x = (i % cols) * pw;
    const yTop = Math.floor(i / cols) * ph;
    renderer.setViewport(x, H - yTop - ph, pw, ph);
    renderer.setScissor(x, H - yTop - ph, pw, ph);
    camera.fov = p.fov;
    camera.updateProjectionMatrix();
    camera.position.set(...p.camera);
    camera.lookAt(...p.target);
    renderer.render(scene, camera);
    const l = document.createElement('div');
    l.textContent = p.label;
    l.style.cssText = `position:absolute;left:${x + 14}px;top:${yTop + 10}px;text-shadow:0 1px 2px #000`;
    labels.appendChild(l);
  });
  container.style.position = 'relative';
  container.appendChild(labels);
  (globalThis as Record<string, unknown>).__sheet = { ready: true };
}
