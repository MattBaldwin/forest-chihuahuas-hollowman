/**
 * The light budget (#28): how many real lights of each kind a quality preset may draw, and which
 * of the scene's light sources get them this frame. Pure (no Three.js), allocation-free once
 * constructed, and unit tested.
 *
 * Every pooled light exists for the whole game and only changes intensity, so the number of lights
 * the renderer sees never changes: no new shader variant compiles when a player joins or switches a
 * flashlight on. Sources that do not win a slot are drawn with cheap fakes (the beam cone and a
 * ground pool for flashlights, the flame's own glow for torches).
 */
import type { QualityLevel } from '../quality';

export interface LightBudget {
  /** Shadowed spot lights: only the local player's flashlight ever asks for one. */
  readonly spotShadowed: number;
  /** Unshadowed spot lights for every other flashlight (remote players). */
  readonly spot: number;
  /** Shadowed point lights (the campfire first, then the nearest torch on Ultra). */
  readonly pointShadowed: number;
  /** Unshadowed point lights (fire on Low/Medium, torches and lanterns). */
  readonly point: number;
  /**
   * How many flashlights draw their beam cone, nearest first (the local one always). Unset: every
   * flashlight. The rest keep their ground pool. Only the software tier caps it.
   */
  readonly beams?: number;
}

/**
 * Per-preset budgets. The shadow-casters line up with the performance audit (#156): Low none;
 * Medium the moon + the local flashlight; High the moon + the fire + the local flashlight; Ultra
 * also the nearest torch. Fill-rate cost grows with every pooled light (each lit fragment loops
 * over all of them), so the unshadowed pools stay small and the fakes cover the rest.
 */
export const LIGHT_BUDGETS: Readonly<Record<QualityLevel, LightBudget>> = {
  LOW: { spotShadowed: 0, spot: 3, pointShadowed: 0, point: 2 },
  MEDIUM: { spotShadowed: 1, spot: 3, pointShadowed: 0, point: 3 },
  HIGH: { spotShadowed: 1, spot: 4, pointShadowed: 1, point: 3 },
  ULTRA: { spotShadowed: 1, spot: 6, pointShadowed: 2, point: 4 },
};

/**
 * The budget on a software rasterizer (no usable GPU: SwiftShader, llvmpipe), whatever the preset.
 * There every pooled light is unrolled into every lit shader and compiled on the CPU, which more
 * than doubles the first frame's stall, so only the nearest fire or lamp gets a real light (as
 * before the pool existed) and every flashlight is drawn with its fake pool. Every pixel is shaded
 * on the CPU too, and a beam cone seen from the side covers a large part of the screen, so only
 * the two nearest flashlights draw their cone. See ADR 0021.
 */
export const SOFTWARE_LIGHT_BUDGET: LightBudget = {
  spotShadowed: 0,
  spot: 0,
  pointShadowed: 0,
  point: 1,
  beams: 2,
};

export const LIGHT_SHAPES = ['SPOT', 'POINT'] as const;
export type LightShape = (typeof LIGHT_SHAPES)[number];

/** One light source in the scene, as the planner sees it. */
export interface LightRequest {
  shape: LightShape;
  /** Off (or out of fuel) sources take no slot. */
  on: boolean;
  /** May use a shadowed slot (the local flashlight; the fire and torches). */
  wantsShadow: boolean;
  /** Always served first (the local player's flashlight). */
  pinned: boolean;
  x: number;
  y: number;
  z: number;
  /** How far the light reaches (metres): a bigger light matters from further away. */
  radius: number;
  /** Slot this request held last frame (`-1`: none); written by `plan`. */
  slot: number;
  /** Whether that slot is shadowed; written by `plan`. */
  shadowed: boolean;
}

/** Score bonus (metres) for keeping last frame's slot, so slots do not flip between equals. */
export const SLOT_HYSTERESIS = 3;

/**
 * Plans which requests get real lights. Slots are numbered per shape: shadowed slots first
 * (`0 .. shadowed-1`), then unshadowed. Requests that win nothing get `slot = -1`.
 */
export class LightPlanner {
  readonly budget: LightBudget;
  private readonly order: number[] = [];
  private readonly score: number[] = [];

  constructor(budget: LightBudget) {
    this.budget = budget;
  }

  /** Lower is more important: distance from the viewer to the light's reach, minus bonuses. */
  private rank(r: LightRequest, vx: number, vy: number, vz: number): number {
    if (r.pinned) return -Infinity;
    const d = Math.hypot(r.x - vx, r.y - vy, r.z - vz) - r.radius;
    return r.slot >= 0 ? d - SLOT_HYSTERESIS : d;
  }

  plan(requests: readonly LightRequest[], vx: number, vy: number, vz: number): void {
    for (const shape of LIGHT_SHAPES) {
      const shadowed = shape === 'SPOT' ? this.budget.spotShadowed : this.budget.pointShadowed;
      const plain = shape === 'SPOT' ? this.budget.spot : this.budget.point;
      this.planShape(requests, shape, shadowed, plain, vx, vy, vz);
    }
  }

  private planShape(
    requests: readonly LightRequest[],
    shape: LightShape,
    shadowed: number,
    plain: number,
    vx: number,
    vy: number,
    vz: number,
  ): void {
    const order = this.order;
    const score = this.score;
    order.length = 0;
    for (let i = 0; i < requests.length; i++) {
      const r = requests[i]!;
      if (r.shape !== shape) continue;
      score[i] = this.rank(r, vx, vy, vz);
      if (!r.on) {
        r.slot = -1;
        r.shadowed = false;
        continue;
      }
      // Insertion sort by score: few lights, no allocation.
      let j = order.length;
      order.push(i);
      while (j > 0 && score[order[j - 1]!]! > score[i]!) {
        order[j] = order[j - 1]!;
        j--;
      }
      order[j] = i;
    }
    let nextShadow = 0;
    let nextPlain = 0;
    for (let k = 0; k < order.length; k++) {
      const r = requests[order[k]!]!;
      if (r.wantsShadow && nextShadow < shadowed) {
        r.slot = nextShadow++;
        r.shadowed = true;
      } else if (nextPlain < plain) {
        r.slot = shadowed + nextPlain++;
        r.shadowed = false;
      } else {
        r.slot = -1;
        r.shadowed = false;
      }
    }
  }
}
