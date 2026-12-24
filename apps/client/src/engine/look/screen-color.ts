/**
 * What the post stack does to a colour on its way to the screen, and its inverse (#251).
 *
 * Every pixel goes through the same chain, whatever its material says about tone mapping:
 * exposure, AgX (in Rec. 2020), then the grade LUT on sRGB values (`PostPipeline`). AgX
 * pulls a saturated red toward a dusty rose: the palette's Blood `#9b1616` reaches the screen
 * as about `#a9332b`. An unlit effect that has to *show* a palette colour (hit blood) asks
 * `sceneColorForScreen` for the scene-linear colour that comes out as it.
 *
 * Vignette and grain are left out: they act on position and noise, not on the colour.
 */
import { Color } from 'three';
import { gradeColor, type GradeParams } from './grade';

/** The post settings the chain depends on (`LookSettings.post`). */
export interface ScreenChain {
  readonly exposure: number;
  readonly grade: GradeParams;
}

// three's AgX (`tonemapping_pars_fragment`), rows here (GLSL `mat3` takes columns).
const SRGB_TO_2020 = [
  [0.6274, 0.3293, 0.0433],
  [0.0691, 0.9195, 0.0113],
  [0.0164, 0.088, 0.8956],
] as const;
const REC2020_TO_SRGB = [
  [1.6605, -0.5876, -0.0728],
  [-0.1246, 1.1329, -0.0083],
  [-0.0182, -0.1006, 1.1187],
] as const;
const INSET = [
  [0.856627153315983, 0.0951212405381588, 0.0482516061458583],
  [0.137318972929847, 0.761241990602591, 0.101439036467562],
  [0.11189821299995, 0.0767994186031903, 0.811302368396859],
] as const;
const OUTSET = [
  [1.1271005818144368, -0.11060664309660323, -0.016493938717834573],
  [-0.1413297634984383, 1.157823702216272, -0.016493938717834257],
  [-0.14132976349843826, -0.11060664309660294, 1.2519364065950405],
] as const;
const MIN_EV = -12.47393;
const MAX_EV = 4.026069;

type Rgb = [number, number, number];
type M3 = readonly (readonly [number, number, number])[];

function mul(m: M3, v: Rgb): Rgb {
  return [
    m[0]![0] * v[0] + m[0]![1] * v[1] + m[0]![2] * v[2],
    m[1]![0] * v[0] + m[1]![1] * v[1] + m[1]![2] * v[2],
    m[2]![0] * v[0] + m[2]![1] * v[1] + m[2]![2] * v[2],
  ];
}

function contrast(x: number): number {
  const x2 = x * x;
  const x4 = x2 * x2;
  return (
    15.5 * x4 * x2 -
    40.14 * x4 * x +
    31.96 * x4 -
    6.868 * x2 * x +
    0.4298 * x2 +
    0.1191 * x -
    0.00232
  );
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** three's AgX tone mapping: linear sRGB in, linear sRGB out. */
export function agx(rgb: Rgb, exposure: number): Rgb {
  let c = mul(SRGB_TO_2020, [rgb[0] * exposure, rgb[1] * exposure, rgb[2] * exposure]);
  c = mul(INSET, c);
  c = c.map((v) =>
    contrast(clamp01((Math.log2(Math.max(v, 1e-10)) - MIN_EV) / (MAX_EV - MIN_EV))),
  ) as Rgb;
  c = mul(OUTSET, c);
  c = c.map((v) => Math.pow(Math.max(0, v), 2.2)) as Rgb;
  return mul(REC2020_TO_SRGB, c).map(clamp01) as Rgb;
}

const toSrgb = (v: number) => (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055);

/** A scene-linear colour as it lands on the screen: sRGB, 0..1 per channel. */
export function screenOf(linear: Rgb, chain: ScreenChain): Rgb {
  const t = agx(linear, chain.exposure);
  return gradeColor(toSrgb(t[0]), toSrgb(t[1]), toSrgb(t[2]), chain.grade);
}

/**
 * The scene-linear colour that the post stack shows as `hex` (sRGB), as near as it can: a few
 * rounds of per-channel correction, in log space where AgX is close to linear. Call it once
 * per colour and keep the result; it allocates.
 */
export function sceneColorForScreen(hex: string, chain: ScreenChain, out = new Color()): Color {
  const want = new Color(hex);
  const target: Rgb = [toSrgb(want.r), toSrgb(want.g), toSrgb(want.b)];
  let x: Rgb = [want.r, want.g, want.b];
  for (let i = 0; i < 24; i++) {
    const got = screenOf(x, chain);
    x = x.map((v, k) => {
      const ratio = Math.max(target[k]!, 1e-4) / Math.max(got[k]!, 1e-4);
      return Math.min(4, Math.max(1e-5, v * Math.pow(ratio, 2.2)));
    }) as Rgb;
  }
  return out.setRGB(x[0], x[1], x[2]);
}
