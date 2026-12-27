import { CatmullRomCurve3, Group, Mesh, TubeGeometry, Vector3 } from 'three';
import { sweep } from '../kit/geometry';
import { noise3, seeded } from '../kit/noise';
import { defineItemModel, surfaceRefs } from '../model';

/**
 * A coil of twisted plant-fibre cord, three plies laid together, with a frayed loose end.
 * Coloured dried straw over a scanned weave (Poly Haven "Denim Fabric 04", greyed).
 */

const TURNS = 2.4;
const COIL = 0.045;
const CORD = 0.0055;
const TAIL = 0.07;

/** The cord's centre line: a loose flat coil, then a straight tail. */
function centre(t: number): Vector3 {
  const coil = 0.84;
  if (t <= coil) {
    const s = t / coil;
    const a = s * TURNS * Math.PI * 2;
    const r = COIL * (0.82 + 0.18 * s) + 0.003 * noise3(a, 0, 0, 5);
    return new Vector3(Math.cos(a) * r, 0.006 * Math.sin(a * 1.5) + s * 0.012, Math.sin(a) * r);
  }
  const end = centre(coil);
  const s = (t - coil) / (1 - coil);
  const a = TURNS * Math.PI * 2;
  const dir = new Vector3(-Math.sin(a), -0.15, Math.cos(a)).normalize();
  return end
    .clone()
    .addScaledVector(dir, s * TAIL)
    .add(new Vector3(0.012 * s * s, 0, 0));
}

export default defineItemModel({
  asset: 'models/items/fiber',
  uses: surfaceRefs('canvas'),
  async build(kit) {
    const straw = await kit.surface('canvas', {
      repeat: [3, 24],
      color: 0xc8ad7a,
      roughness: 1,
      normalScale: 1.2,
    });
    const length = COIL * TURNS * Math.PI * 2 + TAIL;
    const twists = length / 0.011; // one full twist of the plies every 11 mm
    const cord = sweep({
      path: centre,
      radius: (t, a) => {
        // Three plies: a three-lobed section turning along the cord; the end tapers to the fray.
        const lobes = 0.8 + 0.2 * Math.abs(Math.cos((3 / 2) * (a - t * twists * Math.PI * 2)));
        const taper = t > 0.985 ? Math.max(0.2, (1 - t) / 0.015) : t < 0.004 ? t / 0.004 : 1;
        return CORD * lobes * taper;
      },
      lengthSegments: kit.segments(900, 60),
      radialSegments: kit.segments(24, 6),
      uRepeat: 1,
      vScale: 0.05,
    });
    const root = new Group();
    root.add(new Mesh(cord, straw));
    // The frayed end: loose fibres spreading from the tip.
    const rnd = seeded(77);
    const tip = centre(1);
    const back = centre(0.98);
    const dir = tip.clone().sub(back).normalize();
    for (let k = 0; k < 18; k++) {
      const spread = new Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(0.02);
      const len = 0.012 + rnd() * 0.016;
      const curve = new CatmullRomCurve3([
        back.clone().addScaledVector(spread, 0.1),
        tip.clone().addScaledVector(spread, 0.3),
        tip.clone().addScaledVector(dir, len).add(spread),
      ]);
      root.add(new Mesh(new TubeGeometry(curve, 10, 0.0005 + rnd() * 0.0004, 5, false), straw));
    }
    return root;
  },
  icon: { yaw: 10, pitch: 55, roll: 0 },
});
