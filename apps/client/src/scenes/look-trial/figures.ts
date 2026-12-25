import {
  type BufferGeometry,
  Color,
  Group,
  type Material,
  Mesh,
  MeshBasicMaterial,
  SphereGeometry,
} from 'three';
import { readBody } from './body';
import guardianColor from './guardian-color.webp?url';
import guardianRelief from './guardian-normal.webp?url';
import guardian from './guardian.bin?url';
import sittingColor from './hollowed-sitting-color.webp?url';
import sittingRelief from './hollowed-sitting-normal.webp?url';
import sitting from './hollowed-sitting.bin?url';
import standingColor from './hollowed-standing-color.webp?url';
import standingRelief from './hollowed-standing-normal.webp?url';
import standing from './hollowed-standing.bin?url';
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
  standing: { r: 0.0075, cold: true },
  sitting: { r: 0.0075, cold: true, flip: true },
  guardian: { r: 0.0064, cold: false },
} as const;

export class FigureSet {
  readonly root = new Group();
  readonly materials: Material[];
  private readonly cold = new MeshBasicMaterial({ fog: false });
  private readonly warm = new MeshBasicMaterial({ fog: false });
  private readonly skins: Record<keyof Figures, Material>;
  private readonly figures: Figures;
  /** The guardian's eyes only burn at night: by day they are brown, with a pupil. */
  private readonly night: Mesh[] = [];

  constructor(figures: Figures) {
    this.figures = figures;
    this.skins = {
      standing: paintedMaterial(figures.standing.paint),
      sitting: paintedMaterial(figures.sitting.paint),
      guardian: paintedMaterial(figures.guardian.paint),
    };
    this.materials = [...Object.values(this.skins), this.cold, this.warm];
  }

  place(kind: keyof Figures, x: number, y: number, z: number, yaw: number, size = 1): void {
    const g = new Group();
    const { shape } = this.figures[kind];
    const full = shape.userData.full as number;
    const body = new Mesh(shape, this.skins[kind]);
    // The shadow comes from the coarse copy that follows in the index.
    body.onBeforeShadow = () => shape.setDrawRange(full, Infinity);
    body.onAfterShadow = () => shape.setDrawRange(0, full);
    body.castShadow = body.receiveShadow = true;
    g.add(body);
    const { r, cold } = EYES[kind];
    for (const p of shape.userData.eyes as number[][]) {
      const eye = new Mesh(new SphereGeometry(r, 10, 8), cold ? this.cold : this.warm);
      eye.position.set(p[0]!, p[1]!, p[2]!);
      if (!cold) this.night.push(eye);
      g.add(eye);
    }
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    g.scale.set('flip' in EYES[kind] ? -size : size, size, size);
    this.root.add(g);
  }

  /** Eyes are dull by day and shine at night. */
  light(daylight: number): void {
    for (const eye of this.night) eye.visible = daylight < 0.4;
    this.cold.color.copy(COLD).multiplyScalar(0.45 + 2.9 * (1 - daylight));
    this.warm.color.copy(WARM).multiplyScalar(0.55 + 1.5 * (1 - daylight));
  }
}
const COLD = new Color('#c4d48a');
const WARM = new Color('#ffb03c');
