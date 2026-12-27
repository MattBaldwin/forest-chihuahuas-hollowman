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
import guardian from './guardian.bin?url';
import sitting from './hollowed-sitting.bin?url';
import standing from './hollowed-standing.bin?url';
import { trialMaterial } from './material';
import { dims } from './twilight';

/** Still studies of the trial's creatures (#315): one pose each, no rig. */
export interface Figures {
  standing: BufferGeometry;
  sitting: BufferGeometry;
  guardian: BufferGeometry;
}

export async function loadFigures(): Promise<Figures> {
  const load = async (url: string) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Figure: ${response.status}`);
    return readBody(await response.arrayBuffer()).geometry;
  };
  const [a, b, c] = await Promise.all([load(standing), load(sitting), load(guardian)]);
  return { standing: a, sitting: b, guardian: c };
}

/** Eyes: where, how big, and whose light (cold for the forest's, warm for the guardians'). */
const EYES = {
  standing: {
    at: [
      [0.095, 1.589, 0.21],
      [0.031, 1.617, 0.21],
    ],
    r: 0.0062,
    cold: true,
  },
  sitting: { at: [], r: 0, cold: true },
  guardian: {
    at: [
      [0.029, 0.324, 0.169],
      [-0.029, 0.324, 0.169],
    ],
    r: 0.0112,
    cold: false,
  },
} as const;

export class FigureSet {
  readonly root = new Group();
  readonly materials: Material[];
  private readonly cold = new MeshBasicMaterial({ fog: false });
  private readonly warm = new MeshBasicMaterial({ fog: false });
  private readonly skin = trialMaterial({ rim: 0.8, roughness: 0.9 });
  private readonly figures: Figures;
  /** The guardian's eyes only burn at night: by day they are brown, with a pupil. */
  private readonly night: Mesh[] = [];

  constructor(figures: Figures) {
    this.figures = figures;
    this.materials = [this.skin, this.cold, this.warm];
  }

  place(kind: keyof Figures, x: number, y: number, z: number, yaw: number, size = 1): void {
    const g = new Group();
    const shape = this.figures[kind];
    const full = shape.userData.full as number;
    const body = new Mesh(shape, this.skin);
    // The shadow comes from the coarse copy that follows in the index.
    body.onBeforeShadow = () => shape.setDrawRange(full, Infinity);
    body.onAfterShadow = () => shape.setDrawRange(0, full);
    body.castShadow = body.receiveShadow = true;
    g.add(body);
    const { at, r, cold } = EYES[kind];
    for (const p of at) {
      const eye = new Mesh(new SphereGeometry(r, 10, 8), cold ? this.cold : this.warm);
      eye.position.set(p[0], p[1], p[2]);
      if (!cold) this.night.push(eye);
      g.add(eye);
    }
    g.position.set(x, y, z);
    g.rotation.y = yaw;
    g.scale.setScalar(size);
    this.root.add(g);
  }

  /** Eyes are dull by day and shine at night. */
  light(daylight: number): void {
    const lit = dims(daylight, 0.6, 0.4);
    for (const eye of this.night) eye.visible = lit > 0;
    this.cold.color.copy(COLD).multiplyScalar(0.45 + 2.9 * (1 - daylight));
    this.warm.color.copy(WARM).multiplyScalar((0.55 + 1.5 * (1 - daylight)) * lit);
  }
}
const COLD = new Color('#c4d48a');
const WARM = new Color('#ffb03c');
