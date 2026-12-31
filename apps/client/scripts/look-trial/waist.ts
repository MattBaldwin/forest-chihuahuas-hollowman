import { MathUtils } from 'three';
import type { Baked } from './build-figures';

/** Where the waistband is (m above the ground), and how far out its sides begin. */
const HEIGHT = [0.9, 0.97] as const;
const SIDES = [0.04, 0.09] as const;
/** So much of a thigh's hold on it is left there. */
const HELD = 0.5;

/**
 * Hangs the waistband of a player's trousers on the hips. At the sides the thighs had up to four
 * fifths of it: bent for a sneak they drew its back down under the shirt's hem, and one looked over
 * it into the trousers, through to the undershirt in front (#326).
 */
export function onTheHips(baked: Baked): Baked {
  const { position, joints: names, skin, weights } = baked;
  if (!names || !skin || !weights) return baked;
  const hips = names.indexOf('Hips');
  const out = { skin: [...skin], weights: [...weights] };
  let first = 0;
  for (const [part, vertices] of baked.pieces) {
    for (let i = first; part === 'trousers-low' && i < first + vertices; i++) {
      const high = MathUtils.smoothstep(position[i * 3 + 1]!, ...HEIGHT);
      const aside = MathUtils.smoothstep(Math.abs(position[i * 3]!), ...SIDES);
      const goes = (1 - HELD) * high * aside;
      if (!goes) continue;
      let moved = 0;
      const own = [0, 1, 2, 3].map((k) => i * 4 + k);
      for (const k of own) {
        if (!/^UpperLeg/.test(names[skin[k]!]!)) continue;
        out.weights[k] = weights[k]! * (1 - goes);
        moved += weights[k]! * goes;
      }
      const to = own.find((k) => skin[k] === hips && weights[k]!) ?? own.find((k) => !weights[k]);
      if (to === undefined) throw new Error('A waistband with no hold on the hips');
      out.skin[to] = hips;
      out.weights[to] = out.weights[to]! + moved;
    }
    first += vertices;
  }
  return { ...baked, ...out };
}
