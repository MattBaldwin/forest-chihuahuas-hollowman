/**
 * The floating virtual stick (#219, ADR 0050): it spawns where the thumb lands and reads the
 * thumb's offset from that point as analogue movement. Pure math, no DOM: the touch controller
 * feeds it points in CSS pixels, and the UI draws `originX/Y` and `knobX/Y`.
 *
 * Nothing here allocates after construction; `start`/`move`/`end` write the stick's own fields.
 */

export interface StickTuning {
  /** Thumb travel from the origin to full deflection, CSS px. */
  radius: number;
  /** Deflection below this fraction of `radius` reads as zero (thumb jitter). */
  deadZone: number;
  /**
   * Sprint when the thumb is pushed this far past the rim (a fraction of `radius`, so 1.25 is a
   * quarter of the radius beyond it) while pointing mostly forward. Agent's choice (#219): rim
   * sprint, no separate toggle, so sprinting never needs a second finger.
   */
  sprintAt: number;
  /** The origin drags along behind a thumb that goes past this fraction of `radius`. */
  followAt: number;
}

export const DEFAULT_STICK_TUNING: StickTuning = {
  radius: 56,
  deadZone: 0.12,
  sprintAt: 1.3,
  followAt: 1.6,
};

/** How far forward (moveY) the stick must point for a rim push to sprint (the sim sprints forward only). */
const SPRINT_MIN_FORWARD = 0.5;

export class VirtualStick {
  /** Where the thumb landed (CSS px), possibly dragged along since. */
  originX = 0;
  originY = 0;
  /** The knob's drawn position: the thumb, clamped to the rim. */
  knobX = 0;
  knobY = 0;
  /** Strafe right, −1..1. */
  x = 0;
  /** Forward, −1..1 (screen up is forward). */
  y = 0;
  sprint = false;
  active = false;
  tuning: StickTuning;

  constructor(tuning: StickTuning = DEFAULT_STICK_TUNING) {
    this.tuning = tuning;
  }

  /** The thumb's landing point minus the origin: the landing point always reads as centred. */
  private biasX = 0;
  private biasY = 0;

  /**
   * The thumb landed at (px, py). The stick is drawn at (ox, oy) when given (kept clear of the
   * screen edge), and the landing point still reads as centred, so touching near an edge never
   * moves the player by itself.
   */
  start(px: number, py: number, ox = px, oy = py): void {
    this.active = true;
    this.originX = this.knobX = ox;
    this.originY = this.knobY = oy;
    this.biasX = px - ox;
    this.biasY = py - oy;
    this.x = this.y = 0;
    this.sprint = false;
  }

  move(px: number, py: number): void {
    if (!this.active) return;
    const { radius, deadZone, sprintAt, followAt } = this.tuning;
    px -= this.biasX;
    py -= this.biasY;
    let dx = px - this.originX;
    let dy = py - this.originY;
    let dist = Math.hypot(dx, dy);
    // A thumb that wanders far off drags the origin behind it, so pulling back always works.
    const follow = radius * followAt;
    if (dist > follow) {
      const k = (dist - follow) / dist;
      this.originX += dx * k;
      this.originY += dy * k;
      dx = px - this.originX;
      dy = py - this.originY;
      dist = follow;
    }
    const raw = dist / radius;
    const clamped = Math.min(1, raw);
    const dirX = dist > 0 ? dx / dist : 0;
    const dirY = dist > 0 ? dy / dist : 0;
    this.knobX = this.originX + dirX * clamped * radius;
    this.knobY = this.originY + dirY * clamped * radius;
    // Rescale past the dead zone so the first step out of it is a slow walk, not a jump.
    const mag = raw <= deadZone ? 0 : (clamped - deadZone) / (1 - deadZone);
    this.x = mag > 0 ? dirX * mag : 0;
    this.y = mag > 0 ? -dirY * mag : 0;
    this.sprint = raw >= sprintAt && this.y >= SPRINT_MIN_FORWARD;
  }

  end(): void {
    this.active = false;
    this.x = this.y = 0;
    this.sprint = false;
  }
}
