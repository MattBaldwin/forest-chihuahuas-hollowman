/**
 * What the vitals HUD shows (#337): the local player's health and stamina, the amount a hit just
 * took, and where it came from. Pure: every number comes from the authority (the snapshot's
 * `combat` and `player.stamina`, `stats.STAMINA_MAX`, `ENTITY_DAMAGED` and the exact `MOTION`'s
 * `exhausted`); this only decides how they are drawn. #91 (the full HUD) adds to it.
 */
import { yawToward } from '../../../input/touch/aim-assist';
import type { HitView } from '../../../state/game-store';

export type { HitView };

/** How long the amount a hit took stays on the bar, ms. */
export const LOST_MS = 1600;
/** How long the hit's direction shows, ms. */
export const HIT_MS = 1400;
/** At or below this share of health the player is hurt badly (the low state). */
export const LOW_FRACTION = 0.3;
/** Full health, out of a fight and rested: the card fades this long after the last hit, ms. */
export const FADE_AFTER_MS = 4000;
/** Stamina within this of full counts as full (it refills in small steps). */
const STAMINA_FULL_SLACK = 0.5;

export interface VitalsInput {
  health: number;
  healthMax: number;
  /** Null before the first stats sync. */
  stamina: number | null;
  staminaMax: number | null;
  exhausted: boolean;
  /** A hostile is near or coming (`selectThreat`). */
  inFight: boolean;
  lastHit: HitView | null;
  now: number;
}

export interface VitalsView {
  /** Whole points, as the number reads. */
  health: number;
  healthMax: number;
  /** 0..1 */
  fraction: number;
  /** The share a fresh hit took, drawn on the bar after the fill, and its amount. */
  lost: { amount: number; from: number; to: number } | null;
  low: boolean;
  /** Null while stamina is full and the player is not too tired (it shows only while it moves). */
  stamina: { fraction: number; tired: boolean } | null;
  /** False: faded out (full health, rested and nothing happening). */
  shown: boolean;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

export function vitalsView(i: VitalsInput): VitalsView {
  const max = Math.max(1, i.healthMax);
  const health = Math.max(0, Math.ceil(i.health));
  const fraction = clamp01(i.health / max);
  const age = i.lastHit ? i.now - i.lastHit.at : Infinity;
  const hit = i.lastHit;
  const lost =
    hit && age < LOST_MS && hit.amount > 0
      ? (() => {
          const after = hit.health ?? i.health;
          return {
            amount: Math.round(hit.amount),
            from: clamp01((after + hit.amount) / max),
            to: clamp01(after / max),
          };
        })()
      : null;
  const staminaMax = i.staminaMax ?? 0;
  const moving =
    i.stamina !== null && staminaMax > 0 && i.stamina < staminaMax - STAMINA_FULL_SLACK;
  const stamina =
    moving || i.exhausted
      ? {
          fraction: staminaMax > 0 && i.stamina !== null ? clamp01(i.stamina / staminaMax) : 0,
          tired: i.exhausted,
        }
      : null;
  const full = health >= Math.floor(max);
  return {
    health,
    healthMax: Math.round(max),
    fraction,
    lost,
    low: health > 0 && fraction <= LOW_FRACTION,
    stamina,
    shown: !full || i.inFight || stamina !== null || age < FADE_AFTER_MS,
  };
}

export type HitSide = 'FRONT' | 'RIGHT' | 'BEHIND' | 'LEFT';

/**
 * Where a hit came from on screen, in degrees clockwise from straight up (ahead): 90 is the
 * player's right, 180 behind. `yaw` is the look (the camera's), so the mark turns with the view.
 */
export function hitBearing(
  me: { x: number; z: number; yaw: number },
  from: { x: number; z: number },
): number {
  // `yawToward` and `yaw` grow turning left (sim convention: 0 faces -Z), screen degrees right.
  const rel = yawToward(me.x, me.z, from.x, from.z) - me.yaw;
  let deg = (-rel * 180) / Math.PI;
  deg = ((((deg + 180) % 360) + 360) % 360) - 180;
  return deg === -180 ? 180 : deg;
}

export function hitSide(deg: number): HitSide {
  const a = Math.abs(deg);
  if (a <= 45) return 'FRONT';
  if (a >= 135) return 'BEHIND';
  return deg > 0 ? 'RIGHT' : 'LEFT';
}

/** The hit mark's ring round the aim point, px, and half the arc's width, degrees. */
export const HIT_RING = 105;
export const HIT_HALF_SPAN = 25;

interface Box {
  top: number;
  bottom: number;
}

/**
 * How far below the aim point the ring reaches (#337): it never crosses the player. Above their
 * head when there is room for a readable arc (upright, the camera keeps them low), otherwise
 * under their feet (sideways, the head is level with the aim point), and never lower than
 * `floorY` (the safe area's bottom, less the arrowhead).
 */
export function ringBelow(crossY: number, player: Box | null, floorY: number): number {
  if (!player) return Math.min(HIT_RING, floorY - crossY);
  const overHead = player.top - crossY - 12;
  if (overHead >= 44) return Math.min(HIT_RING, overHead);
  return Math.max(HIT_RING / 2, Math.min(player.bottom - crossY + 14, floorY - crossY));
}

/**
 * The hit mark's arc and its arrowhead as SVG paths in screen px, `deg` clockwise from up round
 * (`cx`, `cy`). The ring is `HIT_RING` wide and above the aim point, and `below` deep under it,
 * blending smoothly between the two at the sides. Where it would still cross `avoid` (the player,
 * when there is no room round them) it leaves a gap rather than draw over them.
 */
export function hitArcPaths(
  deg: number,
  cx: number,
  cy: number,
  below: number,
  avoid: { left: number; top: number; right: number; bottom: number } | null = null,
): { arc: string; tip: string } {
  const at = (d: number, out = 0): [number, number] => {
    const a = (d * Math.PI) / 180;
    const c = Math.cos(a);
    const ry = c >= 0 ? HIT_RING : HIT_RING + (below - HIT_RING) * -c;
    // Out along the line from the centre, so the arrowhead points away from it.
    const x = Math.sin(a) * HIT_RING;
    const y = -c * ry;
    const len = Math.hypot(x, y) || 1;
    const k = (len + out) / len;
    return [cx + x * k, cy + y * k];
  };
  const PAD = 6;
  const blocked = ([x, y]: [number, number]) =>
    avoid !== null &&
    x > avoid.left - PAD &&
    x < avoid.right + PAD &&
    y > avoid.top - PAD &&
    y < avoid.bottom + PAD;
  const f = (p: [number, number]) => `${p[0].toFixed(1)} ${p[1].toFixed(1)}`;
  const steps = 20;
  let arc = '';
  let drawing = false;
  for (let i = 0; i <= steps; i++) {
    const p = at(deg - HIT_HALF_SPAN + (2 * HIT_HALF_SPAN * i) / steps);
    if (blocked(p)) {
      drawing = false;
      continue;
    }
    arc += `${arc ? ' ' : ''}${drawing ? 'L' : 'M'} ${f(p)}`;
    drawing = true;
  }
  const head = [at(deg - 5, -4), at(deg, 10), at(deg + 5, -4)];
  const tip = head.some(blocked) ? '' : `M ${f(head[0]!)} L ${f(head[1]!)} L ${f(head[2]!)}`;
  return { arc, tip };
}
