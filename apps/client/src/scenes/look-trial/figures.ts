import {
  type BufferGeometry,
  Color,
  Group,
  InstancedMesh,
  type Material,
  Mesh,
  MeshBasicMaterial,
  Object3D,
  PlaneGeometry,
  SphereGeometry,
  Vector3,
} from 'three';
import { contactBlobMaterial } from '../../engine/contact-shadows';
import { readBody, showDetail } from './body';
import guardianColor from './guardian-color.ktx2?url';
import guardianRelief from './guardian-normal.ktx2?url';
import guardian from './guardian.bin?url';
import sittingColor from './hollowed-sitting-color.ktx2?url';
import sittingRelief from './hollowed-sitting-normal.ktx2?url';
import sitting from './hollowed-sitting.bin?url';
import standingColor from './hollowed-standing-color.ktx2?url';
import standingRelief from './hollowed-standing-normal.ktx2?url';
import standing from './hollowed-standing.bin?url';
import { groundHeight } from './layout';
import { loadPaint, type Paint, paintedMaterial } from './painted';

interface Figure {
  shape: BufferGeometry;
  paint: Paint;
}

/** Still studies of the trial's creatures (#315, #326): one pose each, no rig. */
export interface Figures {
  standing: Figure;
  sitting: Figure;
  guardian: Figure;
}

export async function loadFigures(): Promise<Figures> {
  const load = async (url: string, color: string, relief: string): Promise<Figure> => {
    const [response, paint] = await Promise.all([fetch(url), loadPaint(color, relief)]);
    if (!response.ok) throw new Error(`Figure: ${response.status}`);
    return { shape: readBody(await response.arrayBuffer()).geometry, paint };
  };
  const [a, b, c] = await Promise.all([
    load(standing, standingColor, standingRelief),
    load(sitting, sittingColor, sittingRelief),
    load(guardian, guardianColor, guardianRelief),
  ]);
  return { standing: a, sitting: b, guardian: c };
}

/**
 * The light in their eyes: how big, and whose (cold for the forest's, warm for the guardians').
 * The seated one is flipped left to right, so the face it turns round is towards the trail.
 */
const EYES = {
  standing: { r: 0.0052, cold: true },
  sitting: { r: 0.0052, cold: true, flip: true },
  guardian: { r: 0.0064, cold: false },
} as const;

/** Where a figure touches the ground, in its own space: one point per patch of `SPOT` metres. */
const SPOT = 0.055;
function touching(shape: BufferGeometry): Vector3[] {
  const position = shape.getAttribute('position');
  const spots: Vector3[] = [];
  const v = new Vector3();
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i);
    if (v.y > 0.02 || spots.some((s) => Math.hypot(s.x - v.x, s.z - v.z) < SPOT)) continue;
    spots.push(v.clone().setY(0));
  }
  return spots;
}
const MAX_SPOTS = 64;

export class FigureSet {
  readonly root = new Group();
  readonly materials: Material[];
  private readonly cold = new MeshBasicMaterial({ fog: false });
  private readonly warm = new MeshBasicMaterial({ fog: false });
  private readonly skins: Record<keyof Figures, Material>;
  private readonly figures: Figures;
  /** Eyes only burn at night: by day the painted ones show. */
  private readonly night: Mesh[] = [];
  /** The dark under their feet, on the characters' own contact-shadow program. */
  private readonly shade: InstancedMesh;

  constructor(figures: Figures) {
    this.figures = figures;
    this.skins = {
      standing: paintedMaterial(figures.standing.paint),
      sitting: paintedMaterial(figures.sitting.paint),
      guardian: paintedMaterial(figures.guardian.paint),
    };
    const blob = contactBlobMaterial();
    blob.userData.occluderFade = false;
    this.shade = new InstancedMesh(new PlaneGeometry().rotateX(-Math.PI / 2), blob, MAX_SPOTS);
    this.shade.count = 0;
    this.shade.frustumCulled = false;
    this.shade.renderOrder = -1;
    this.root.add(this.shade);
    this.materials = [...Object.values(this.skins), this.cold, this.warm, blob];
  }

  place(kind: keyof Figures, x: number, y: number, z: number, yaw: number, size = 1): void {
    const g = new Group();
    const { shape } = this.figures[kind];
    const body = new Mesh(shape, this.skins[kind]);
    body.onBeforeRender = (_renderer, _scene, camera) => showDetail(body, shape, camera);
    body.onBeforeShadow = () => showDetail(body, shape, null);
    body.castShadow = body.receiveShadow = true;
    g.add(body);
    const { r, cold } = EYES[kind];
    for (const p of shape.userData.eyes as number[][]) {
      const eye = new Mesh(new SphereGeometry(r, 10, 8), cold ? this.cold : this.warm);
      eye.position.set(p[0]!, p[1]!, p[2]!);
      this.night.push(eye);
      g.add(eye);
    }
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    g.scale.set('flip' in EYES[kind] ? -size : size, size, size);
    this.root.add(g);
    g.updateMatrixWorld(true);
    const spots = touching(shape).map((p) => p.applyMatrix4(g.matrixWorld));
    const middle = spots.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(spots.length);
    const reach = Math.max(...spots.map((p) => p.distanceTo(middle)));
    this.darken(middle, reach + 0.08, 0.42);
    for (const p of spots) this.darken(p, SPOT * 1.5, 0.45);
  }

  private darken(at: Vector3, radius: number, strength: number): void {
    const i = this.shade.count;
    if (i >= MAX_SPOTS) return;
    this.shade.count++;
    const spot = new Object3D();
    spot.position.set(at.x, groundHeight(at.x, at.z) + 0.012, at.z);
    spot.scale.setScalar(radius * 2);
    spot.updateMatrix();
    this.shade.setMatrixAt(i, spot.matrix);
    this.shade.setColorAt(i, new Color().setScalar(strength));
  }

  light(daylight: number): void {
    for (const eye of this.night) eye.visible = daylight < 0.4;
    this.cold.color.copy(COLD).multiplyScalar(3.3 * (1 - daylight));
    this.warm.color.copy(WARM).multiplyScalar(2 * (1 - daylight));
  }
}
const COLD = new Color('#c4d48a');
const WARM = new Color('#ffb03c');
