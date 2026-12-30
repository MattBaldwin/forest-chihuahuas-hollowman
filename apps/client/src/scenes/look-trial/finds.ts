import type { Placeholder, PlaceholderShape } from '@fch/content';
import { type BufferGeometry, Float32BufferAttribute } from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildPlaceholderParts } from '../flora/prop-geometry';
import { PEG_UV } from './material';

/** How far down a cloth's picture a hanging one goes: short of the splashed earth at a tent's foot. */
const HANGS = 0.86;

const isCloth = (s: PlaceholderShape) =>
  s.shape === 'DRAPE' || s.shape === 'PANEL' || s.shape === 'CLOTH' || s.folds !== undefined;

/** Widths of cloth sewn together: a seam runs between two, and folds fan out from its ends. */
function widths(s: PlaceholderShape): number {
  if (s.ties) return 2;
  if (s.net) return s.net[0]!.length - 1;
  // Side seams on a coat's body, one down a sleeve.
  return Math.max(...(s.rings ?? []).map((r) => r.r[0])) > 0.12 ? 2 : 1;
}

/**
 * A content model in the clothes of the new look (#344, #450): the same shapes, laid out so that
 * the props' one material paints its cloth as canvas, with seams and folds, and all else as wood.
 * It knows shapes, not which model it is given.
 */
export function dressed(model: Placeholder, fine = true): BufferGeometry {
  const parts = buildPlaceholderParts(model, { twoSided: false, fine });
  parts.forEach((g, i) => {
    const s = model[i]!;
    const uv = g.attributes.uv!;
    const n = uv.count;
    let long = 1e-3;
    for (let v = 0; v < n; v++) long = Math.max(long, uv.getY(v));
    const across = isCloth(s) ? widths(s) : 1;
    for (let v = 0; v < n; v++) {
      // Sewn on, not cloth: `loft` marks them.
      if (uv.getX(v) < 0) uv.setXY(v, 0.5, 0.5);
      else if (isCloth(s))
        uv.setXY(v, PEG_UV + across * uv.getX(v), (s.net ? 1 : HANGS) * (uv.getY(v) / long));
      // Lofts are measured along already; a plain primitive's picture runs 0..1.
      else if (s.shape !== 'LOFT') uv.setXY(v, uv.getX(v), uv.getY(v) * s.size[1]);
    }
    g.setAttribute('aWind', new Float32BufferAttribute(new Float32Array(n), 1));
    g.setAttribute('aCard', new Float32BufferAttribute(new Float32Array(n * 2), 2));
  });
  const whole = mergeGeometries(parts, false);
  for (const g of parts) g.dispose();
  const welded = mergeVertices(whole);
  whole.dispose();
  welded.computeBoundingSphere();
  return welded;
}

/** Where a model's cloth would stop a beam of light: rounds along each sheet, in its own space (m). */
export function screens(model: Placeholder): { x: number; z: number; r: number }[] {
  return model.filter(isCloth).flatMap((s) => {
    const [w, h, d] = s.size;
    if (h < 0.5 || Math.max(w, d) < 0.4) return [];
    const n = Math.ceil(Math.max(w, d) / 0.4);
    return Array.from({ length: n }, (_, i) => {
      const k = (i + 0.5) / n - 0.5;
      return { x: s.at[0] + (w >= d ? k * w : 0), z: s.at[2] + (w < d ? k * d : 0), r: 0.3 };
    });
  });
}
