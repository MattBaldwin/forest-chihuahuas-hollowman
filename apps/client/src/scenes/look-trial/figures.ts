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
  Quaternion,
  SphereGeometry,
  Vector3,
} from 'three';
import { DEBUG_HANDLES } from '../../debug';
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
import { Stride } from './stride';

interface Figure {
  shape: BufferGeometry;
  paint: Paint;
}

/** The trial's creatures (#315, #326): one pose each. Two of them have joints and can walk. */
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
  guardian: { r: 0.0026, cold: false },
} as const;

/** The shade under each foot: how far apart its patches are, and one foot's width, length and lead. */
const SOLES = {
  standing: { patch: 0.055, wide: 0.2, long: 0.38, ahead: 0.06 },
  sitting: { patch: 0.055, wide: 0.2, long: 0.38, ahead: 0.06 },
  guardian: { patch: 0.022, wide: 0.062, long: 0.075, ahead: 0.008 },
} as const;

/**
 * How big a guardian is: 1.4 times a real chihuahua (the owner's choice), so 32 cm at the shoulder.
 * It is said here and nowhere else.
 */
const GUARDIAN_SIZE = 1.4;
/** It looks past whoever comes, up the trail. */
const GLANCE = { neck: [0, 0.14, 0], head: [0.04, 0.2, -0.05] } as const;

/** Where a figure touches the ground, in its own space: one point per `patch` metres. */
function touching(shape: BufferGeometry, patch: number): Vector3[] {
  const position = shape.getAttribute('position');
  const spots: Vector3[] = [];
  const v = new Vector3();
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i);
    if (v.y > 0.02 || spots.some((s) => Math.hypot(s.x - v.x, s.z - v.z) < patch)) continue;
    spots.push(v.clone().setY(0));
  }
  return spots;
}
const MAX_SPOTS = 96;
const spot = new Object3D();
const slope = new Vector3();
const now = new Vector3();
const turn = new Quaternion();
const UP = Object3D.DEFAULT_UP;

interface Placed {
  group: Group;
  body: Mesh;
  /** Its patches of shade: from, up to; and how wide the big one is. */
  spots: [number, number];
  reach: number;
  size: number;
}

export class FigureSet {
  readonly root = new Group();
  readonly materials: Material[];
  private readonly cold = new MeshBasicMaterial({ fog: false });
  private readonly warm = new MeshBasicMaterial({ fog: false });
  private readonly skins: Record<keyof Figures, Material>;
  private readonly figures: Figures;
  /** Eyes only burn at night: by day the painted ones show. */
  private readonly night: Mesh[] = [];
  private readonly placed: Partial<Record<keyof Figures, Placed>> = {};
  private readonly strides: Partial<Record<keyof Figures, Stride>> = {};
  /** The dark under their feet, on the characters' own contact-shadow program. */
  private readonly shade: InstancedMesh;

  constructor(figures: Figures) {
    this.figures = figures;
    this.skins = {
      standing: paintedMaterial(figures.standing.paint),
      sitting: paintedMaterial(figures.sitting.paint),
      guardian: paintedMaterial(figures.guardian.paint, {}, 2.4),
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

  place(kind: keyof Figures, x: number, y: number, z: number, yaw: number, scale = 1): void {
    const size = kind === 'guardian' ? scale * GUARDIAN_SIZE : scale;
    const g = new Group();
    const { shape } = this.figures[kind];
    const body = new Mesh(shape, this.skins[kind]);
    body.onBeforeRender = (_renderer, _scene, camera) => showDetail(body, body.geometry, camera);
    body.onBeforeShadow = () => showDetail(body, body.geometry, null);
    body.castShadow = body.receiveShadow = true;
    g.add(body);
    if (kind === 'guardian') {
      this.strides.guardian = new Stride('guardian', body, shape);
      this.strides.guardian.hold(GLANCE);
    }
    const { r, cold } = EYES[kind];
    for (const [i, p] of (shape.userData.eyes as number[][]).entries()) {
      const eye = new Mesh(new SphereGeometry(r, 10, 8), cold ? this.cold : this.warm);
      eye.position.set(p[0]!, p[1]!, p[2]!);
      if (this.strides[kind]) eye.position.copy(this.strides[kind].eye(i));
      // From across the clearing it is still a point of light, never smaller than a pixel or two.
      eye.onBeforeRender = (_renderer, _scene, camera) => {
        now.setFromMatrixPosition(eye.matrixWorld);
        const far = now.distanceTo(slope.setFromMatrixPosition(camera.matrixWorld));
        eye.scale.setScalar(Math.max(1, (0.0013 * Math.min(far, 25)) / (r * size)));
        eye.updateMatrix();
        eye.matrixWorld.multiplyMatrices(g.matrixWorld, eye.matrix);
      };
      this.night.push(eye);
      g.add(eye);
    }
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    g.scale.set('flip' in EYES[kind] ? -size : size, size, size);
    this.root.add(g);
    g.updateMatrixWorld(true);
    const spots = touching(shape, SOLES[kind].patch).map((p) => p.applyMatrix4(g.matrixWorld));
    const middle = spots.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(spots.length);
    const reach = Math.max(...spots.map((p) => p.distanceTo(middle)));
    const first = this.shade.count;
    this.darken(middle, reach * 1.25 + 0.03, 0.34);
    for (const p of spots) this.darken(p, SOLES[kind].patch * size * 1.15, 0.5);
    this.placed[kind] = { group: g, body, spots: [first, this.shade.count], reach, size };
  }

  /**
   * Walks a figure: where it is, which way it faces, and how many strides it has taken. For looking
   * at the models in motion (the review's recordings); nothing in the trial calls it while playing.
   */
  walk(kind: 'standing' | 'guardian', x: number, z: number, yaw: number, strides: number): void {
    const { group, body, spots, reach, size } = this.placed[kind]!;
    this.strides[kind] ??= new Stride(kind, body, this.figures[kind].shape);
    this.strides[kind].pose(strides);
    for (const [i, eye] of group.children.filter((c) => c !== body).entries())
      eye.position.copy(this.strides[kind].eye(i));
    group.position.set(x, groundHeight(x, z), z);
    group.rotation.y = yaw;
    group.updateMatrixWorld(true);
    // One soft patch goes along under the body, and a dark one under each foot, less as it lifts.
    const feet = this.strides[kind].feet();
    const { wide, long, ahead } = SOLES[kind];
    for (let i = spots[0]; i < spots[1]; i++) {
      const foot = feet[i - spots[0] - 1];
      if (i === spots[0]) this.lay(i, x, z, yaw, reach * 2.2 + 0.06, reach * 2.6 + 0.06, 0.34);
      else if (foot) {
        const near = Math.max(0, 1 - foot.y / (wide * 0.8));
        now.set(foot.x, 0, foot.z + ahead).applyMatrix4(group.matrixWorld);
        const grow = size * (2 - near);
        this.lay(i, now.x, now.z, yaw, wide * grow, long * grow, 0.72 * near);
      } else this.lay(i, x, z, yaw, 0, 0, 0);
    }
    this.shade.instanceColor!.needsUpdate = true;
    this.shade.instanceMatrix.needsUpdate = true;
  }

  private darken(at: Vector3, radius: number, strength: number): void {
    if (this.shade.count >= MAX_SPOTS) return;
    this.lay(this.shade.count++, at.x, at.z, 0, radius * 2, radius * 2, strength);
  }

  /** Lays a patch of shade along the ground, as steep as it is there. */
  private lay(
    i: number,
    x: number,
    z: number,
    yaw: number,
    wide: number,
    long: number,
    strength: number,
  ): void {
    const e = Math.max(wide, long, 0.05) / 2;
    slope.set(
      groundHeight(x - e, z) - groundHeight(x + e, z),
      2 * e,
      groundHeight(x, z - e) - groundHeight(x, z + e),
    );
    spot.position.set(x, groundHeight(x, z) + 0.01 + 0.04 * e, z);
    spot.quaternion
      .setFromUnitVectors(UP, slope.normalize())
      .multiply(turn.setFromAxisAngle(UP, yaw));
    spot.scale.set(wide, 1, long);
    spot.updateMatrix();
    this.shade.setMatrixAt(i, spot.matrix);
    this.shade.setColorAt(i, new Color().setScalar(strength));
  }

  light(daylight: number): void {
    // A recording's cue (debug builds only): [x, z, yaw, strides] for each walker.
    if (DEBUG_HANDLES) {
      const cue = (window as { __FCH_WALKERS__?: Record<string, [number, number, number, number]> })
        .__FCH_WALKERS__;
      if (cue?.standing) this.walk('standing', ...cue.standing);
      if (cue?.guardian) this.walk('guardian', ...cue.guardian);
    }
    for (const eye of this.night) eye.visible = daylight < 0.4;
    this.cold.color.copy(COLD).multiplyScalar(3.3 * (1 - daylight));
    this.warm.color.copy(WARM).multiplyScalar(2 * (1 - daylight));
  }
}
const COLD = new Color('#c4d48a');
const WARM = new Color('#ffb03c');
