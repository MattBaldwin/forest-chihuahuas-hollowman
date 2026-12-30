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
import { readBody, showDetail } from './body';
import { contactShade } from './contact-shade';
import guardianColor from './guardian-color.ktx2?url';
import guardianRelief from './guardian-normal.ktx2?url';
import guardian from './guardian.bin?url';
import sittingColor from './hollowed-sitting-color.ktx2?url';
import sittingRelief from './hollowed-sitting-normal.ktx2?url';
import sitting from './hollowed-sitting.bin?url';
import standingColor from './hollowed-standing-color.ktx2?url';
import standingRelief from './hollowed-standing-normal.ktx2?url';
import standing from './hollowed-standing.bin?url';
import { drawnHeight } from './ground';
import { groundHeight } from './layout';
import { coldShine, pointOf, shineFrom } from './hollowed-rig';
import { type EyeShine, eyesLit, loadPaint, type Paint, paintedMaterial } from './painted';
import { PlacedBody } from './one-joint';
import { type Ground, idle, Stride } from './stride';
import { T } from './uniforms';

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
 * How big the cold light in the Hollowed's eyes is (the guardian's is in its surface: `EyeShine`).
 * The seated one is flipped left to right, so the face it turns round is towards the trail.
 */
const EYES = {
  standing: { r: 0.0052, flip: false },
  sitting: { r: 0.0052, flip: true },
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
type Turns = Record<string, readonly [number, number, number]>;
const added = (a: Turns, b: Turns): Turns =>
  Object.fromEntries(
    [...new Set([...Object.keys(a), ...Object.keys(b)])].map((n) => {
      const [p, q] = [a[n] ?? [0, 0, 0], b[n] ?? [0, 0, 0]];
      return [n, [p[0] + q[0], p[1] + q[1], p[2] + q[2]] as const];
    }),
  );

/** The drawn ground about a figure that stands at (x, z), in its own space. */
function over(x: number, z: number, yaw: number, size: number): Ground {
  const [s, c, own] = [Math.sin(yaw) * size, Math.cos(yaw) * size, drawnHeight(x, z)];
  return (a, b) => (drawnHeight(x + a * c + b * s, z - a * s + b * c) - own) / size;
}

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
/**
 * From further off (metres) an ear's flick is less than a pixel. Each sent the whole dog to the graphics
 * chip, 140 KB a picture, though the camera was 45 m down the trail with its back to it (#412).
 */
const STIRS = 16;
/** A guardian's shadow by day: how far off its middle lies, its size, and how dark it is (metres). */
const STREAK = { off: 0.4, wide: 0.3, long: 1.15, dark: 0.55 };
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
  /** Where it stood when they were laid, and where each one lay (null: it walks, and lays its own). */
  stood: { x: number; z: number; seen: boolean; at: Vector3[] } | null;
  reach: number;
  size: number;
}

export class FigureSet {
  readonly root = new Group();
  readonly materials: Material[];
  private readonly cold = new MeshBasicMaterial({ fog: false });
  /** The guardian's, drawn on its own eyes by its own surface. */
  private readonly shine: EyeShine = {
    eyes: [new Vector3(), new Vector3()],
    color: new Color(0),
    size: 0.0186,
    blink: { value: 0 },
  };
  /** The Hollowed's, likewise. */
  private readonly burns = { standing: coldShine(), sitting: coldShine() };
  private readonly skins: Record<keyof Figures, Material>;
  private readonly figures: Figures;
  private stirred = false;
  private walking = false;
  /** Whether the guardian was in the last picture, near enough to see it stir. */
  private watched = true;
  /** When a guardian last took a step (seconds), and where it is watched from. */
  private walked = 0;
  private readonly eyes = new Vector3();
  /** Eyes only burn at night: by day the painted ones show. */
  private readonly night: Mesh[] = [];
  private readonly placed: Partial<Record<keyof Figures, Placed>> = {};
  private readonly strides: Partial<Record<keyof Figures, Stride>> = {};
  /** The dark under their feet, on the player's own material (`contactShade`). */
  private readonly shade: InstancedMesh;

  constructor(figures: Figures) {
    this.figures = figures;
    this.skins = {
      standing: paintedMaterial(figures.standing.paint, {}, 1, this.burns.standing),
      sitting: paintedMaterial(figures.sitting.paint, {}, 1, this.burns.sitting, 0, GIVEN_BACK),
      guardian: paintedMaterial(figures.guardian.paint, { roughness: 1 }, 2.4, this.shine),
    };
    const flat = new PlaneGeometry().rotateX(-Math.PI / 2);
    this.shade = new InstancedMesh(flat, contactShade(), MAX_SPOTS);
    this.shade.count = 0;
    this.shade.frustumCulled = false;
    this.shade.renderOrder = -1;
    this.root.add(this.shade);
    this.materials = [...Object.values(this.skins), this.cold];
  }

  place(kind: keyof Figures, x: number, y: number, z: number, yaw: number, scale = 1): void {
    const size = kind === 'guardian' ? scale * GUARDIAN_SIZE : scale;
    const g = new Group();
    const { shape } = this.figures[kind];
    const body = new PlacedBody(shape, this.skins[kind]);
    let burning: Mesh<SphereGeometry, MeshBasicMaterial> | null = null;
    body.onBeforeRender = (_renderer, _scene, camera) => {
      this.eyes.setFromMatrixPosition(camera.matrixWorld);
      if (kind === 'guardian') this.watched ||= this.eyes.distanceTo(g.position) < STIRS;
      showDetail(body, body.geometry, camera);
      if (kind !== 'guardian' && burning) shineFrom(this.burns[kind], burning);
    };
    body.onBeforeShadow = () => showDetail(body, body.geometry, null);
    body.castShadow = body.receiveShadow = true;
    g.add(body);
    if (kind === 'guardian') {
      this.strides.guardian = new Stride('guardian', body, shape);
      this.strides.guardian.hold(GLANCE, over(x, z, yaw, size));
    }
    const { r, flip } = kind === 'guardian' ? { r: 0, flip: false } : EYES[kind];
    for (const p of r ? (shape.userData.eyes as number[][]) : []) {
      const eye = new Mesh(new SphereGeometry(r, 10, 8), this.cold);
      eye.position.set(p[0]!, p[1]!, p[2]!);
      // From across the clearing it is still a point of light, never smaller than a pixel or two.
      eye.onBeforeRender = (_renderer, _scene, camera) => {
        now.setFromMatrixPosition(eye.matrixWorld);
        const far = now.distanceTo(slope.setFromMatrixPosition(camera.matrixWorld));
        const least = Math.max(1, (0.0013 * Math.min(far, 25)) / (r * size));
        eye.scale.setScalar(least * Math.max(pointOf(far), 1e-3));
        eye.updateMatrix();
        eye.matrixWorld.multiplyMatrices(g.matrixWorld, eye.matrix);
      };
      this.night.push(eye);
      burning = eye;
      g.add(eye);
    }
    // Asked for on the smooth ground, it stands on the drawn one: they differ by centimetres.
    g.position.set(x, y + drawnHeight(x, z) - groundHeight(x, z), z);
    g.rotation.y = yaw;
    g.scale.set(flip ? -size : size, size, size);
    this.root.add(g);
    g.updateMatrixWorld(true);
    if (kind === 'guardian') this.look(g);
    const spots = touching(shape, SOLES[kind].patch).map((p) => p.applyMatrix4(g.matrixWorld));
    const middle = spots.reduce((sum, p) => sum.add(p), new Vector3()).divideScalar(spots.length);
    const reach = Math.max(...spots.map((p) => p.distanceTo(middle)));
    const first = this.shade.count;
    this.darken(middle, reach * 1.25 + 0.03, 0.34);
    for (const p of spots) this.darken(p, SOLES[kind].patch * size * 1.15, 0.5);
    const stood = { x, z, seen: true, at: [middle, ...spots] };
    this.placed[kind] = { group: g, body, spots: [first, this.shade.count], stood, reach, size };
    if (kind !== 'guardian' || this.shade.count >= MAX_SPOTS) return;
    this.streak = this.shade.count;
    this.darken(middle, 0, 0);
  }

  /**
   * Walks a figure: where it is, which way it faces, and how many strides it has taken. For looking
   * at the models in motion (the review's recordings); nothing in the trial calls it while playing.
   */
  walk(kind: 'standing' | 'guardian', x: number, z: number, yaw: number, strides: number): void {
    const placed = this.placed[kind]!;
    const { group, body, spots, reach, size } = placed;
    placed.stood = null;
    group.visible = true;
    this.strides[kind] ??= new Stride(kind, body, this.figures[kind].shape);
    const stride = this.strides[kind];
    if (kind === 'guardian') {
      const { blink, turns } = idle(performance.now() / 1000);
      this.shine.blink.value = blink;
      const at = performance.now() / 1000;
      // It looks up at whoever watches, when it has stopped.
      const watcher = Math.atan2(this.eyes.x - x, this.eyes.z - z) - yaw;
      stride.follow(strides, { x, z, yaw, size }, over(x, z, yaw, size), turns, {
        passed: Math.min(0.1, Math.max(1e-3, at - this.walked)),
        watcher: Math.atan2(Math.sin(watcher), Math.cos(watcher)),
      });
      this.walked = at;
    } else stride.pose(strides, over(x, z, yaw, size));
    for (const [i, eye] of group.children.filter((c) => c !== body).entries())
      eye.position.copy(this.strides[kind].eye(i));
    group.position.set(x, drawnHeight(x, z), z);
    group.rotation.y = yaw;
    group.updateMatrixWorld(true);
    if (kind === 'guardian') this.look(group);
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

  /** Whoever was put elsewhere, or taken away, while nobody looked: the shade goes with them. */
  private follow(kind: keyof Figures): void {
    const own = this.placed[kind];
    if (!own?.stood) return;
    const { group, spots, stood, reach, size } = own;
    const { x, z } = group.position;
    group.position.y = drawnHeight(x, z) - 0.02;
    if (stood.x === x && stood.z === z && stood.seen === group.visible) return;
    group.updateMatrixWorld(true);
    for (let i = spots[0]; i < spots[1]; i++) {
      const p = stood.at[i - spots[0]]!;
      p.set(p.x + x - stood.x, 0, p.z + z - stood.z);
      const wide = i === spots[0] ? reach * 2.5 + 0.06 : SOLES[kind].patch * size * 2.3;
      const strength = group.visible ? (i === spots[0] ? 0.34 : 0.5) : 0;
      this.lay(i, p.x, p.z, 0, group.visible ? wide : 0, group.visible ? wide : 0, strength);
    }
    Object.assign(stood, { x, z, seen: group.visible });
    this.shade.instanceColor!.needsUpdate = true;
    this.shade.instanceMatrix.needsUpdate = true;
  }

  /**
   * By day a guardian's shadow falls away from the sun. On Low there is none, and in the sun's map
   * legs this thin blur away: this patch joins the paws to it, or stands in for it.
   */
  private falls(daylight: number): void {
    const own = this.placed.guardian;
    if (this.streak < 0 || !own) return;
    const sun = T.ltSunDir.value;
    const flat = Math.hypot(sun.x, sun.z);
    const { x, z } = own.group.position;
    const { off, wide, long, dark } = STREAK;
    const [dx, dz] = [-sun.x / flat, -sun.z / flat];
    const much = own.group.visible ? daylight : 0;
    this.lay(this.streak, x + dx * off, z + dz * off, Math.atan2(dx, dz), wide, long, dark * much);
    this.shade.instanceColor!.needsUpdate = true;
    this.shade.instanceMatrix.needsUpdate = true;
  }
  private streak = -1;

  /** Its eyes shine from where they are now. */
  private look(group: Group): void {
    for (const i of [0, 1] as const)
      this.shine.eyes[i].copy(this.strides.guardian!.eye(i)).applyMatrix4(group.matrixWorld);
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
    const own = drawnHeight(x, z);
    const [a, b, c, d] = [
      drawnHeight(x - e, z),
      drawnHeight(x + e, z),
      drawnHeight(x, z - e),
      drawnHeight(x, z + e),
    ];
    slope.set(a - b, 2 * e, c - d);
    // A flat patch on ground that folds: high enough to clear every fold, or one cuts it to a wedge.
    let over = 0;
    for (const u of [-1, -0.5, 0, 0.5, 1])
      for (const v of [-1, -0.5, 0, 0.5, 1]) {
        const flat = own + ((b - a) * u + (d - c) * v) / 2;
        over = Math.max(over, drawnHeight(x + u * e, z + v * e) - flat);
      }
    spot.position.set(x, own + 0.004 + over, z);
    spot.quaternion
      .setFromUnitVectors(UP, slope.normalize())
      .multiply(turn.setFromAxisAngle(UP, yaw));
    spot.scale.set(wide, 1, long);
    spot.updateMatrix();
    this.shade.setMatrixAt(i, spot.matrix);
    this.shade.setColorAt(i, new Color().setScalar(strength));
  }

  /** The guardian stands, but is alive: it blinks, flicks an ear, looks aside. */
  private stir(): void {
    const own = this.placed.guardian;
    if (!own || this.walking || !this.watched) return;
    this.watched = false;
    const { blink, turns } = idle(performance.now() / 1000);
    this.shine.blink.value = blink;
    // Its skin is only worked out again while something other than an eyelid moves.
    const busy = Object.values(turns).some((t) => t.some((v) => Math.abs(v) > 1e-3));
    if (!busy && !this.stirred) return;
    this.stirred = busy;
    const { x, z } = own.group.position;
    this.strides.guardian!.hold(
      busy ? added(GLANCE, turns) : GLANCE,
      over(x, z, own.group.rotation.y, own.size),
    );
    this.look(own.group);
  }

  light(daylight: number): void {
    this.falls(daylight);
    this.stir();
    this.follow('standing');
    this.follow('sitting');
    // A recording's cue (debug builds only): [x, z, yaw, strides] for each walker.
    if (DEBUG_HANDLES) {
      const cue = (window as { __FCH_WALKERS__?: Record<string, [number, number, number, number]> })
        .__FCH_WALKERS__;
      if (cue?.standing) this.walk('standing', ...cue.standing);
      this.walking = !!cue?.guardian;
      if (cue?.guardian) this.walk('guardian', ...cue.guardian);
    }
    const lit = eyesLit(daylight) * (1 - daylight);
    for (const eye of this.night) eye.visible = lit > 0;
    this.cold.color.copy(COLD).multiplyScalar(3.3 * lit);
    this.shine.color.copy(WARM).multiplyScalar(1.15 * lit);
  }
}
/** He sits with his back to the camp, and so to most flashlights (`bounce` in `paintedMaterial`). */
const GIVEN_BACK = 0.85;
const COLD = new Color('#c4d48a');
const WARM = new Color('#ffb03c');
