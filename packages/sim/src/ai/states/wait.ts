import { goTo, type AiState } from '../brain';

/** Fairness (#491): from the moment it can be seen or heard to its first possible blow, seconds. */
export const FAIR_DAY = 1.2;
export const FAIR_NIGHT = 1.0;
/** Lit this much, a kind with no light rule of its own counts as lit (#491 `whenLit`). */
const LIT = 0.25;
/** Room between its body and the trunk it hides behind, and how far off that spot it may stand, m. */
const COVER_GAP = 0.1;
const COVER_SLACK = 0.12;
/** The middle of where a player sees from, behind their eyes (observation's camera points), m. */
export const VIEW_BACK = 2.5;
/**
 * In the open, once its player has seen it, it waits this long for them to come on before it turns
 * and comes for them all the same (#505: on a small place, off to one side, they may never pass
 * near it), s.
 */
export const LOOKED_AT_SECONDS = 8;

/**
 * Lying in wait for one player (#491, a staged scare): it stands still, heeding no one, until the
 * player it waits for comes within its `within` (or light falls on it). Then it turns to them, a
 * beat of silence (its `beatMs`), screams and runs: a normal enemy from then on. However short its
 * beat, it never runs so soon that its first blow could land less than `FAIR_DAY` (by day) or
 * `FAIR_NIGHT` (at night) after it could first be seen or heard. Generic: the wait is data
 * (`Brain.lying`), set by whoever staged it.
 */
export const wait: AiState = {
  name: 'WAIT',
  enter(b) {
    goTo(b, null, 'STOP');
    b.target = null;
  },
  tick(b, v) {
    const w = b.lying;
    if (!w) return 'IDLE';
    const me = v.position(b.eid);
    const them = v.position(w.player);
    if (!me || !them || !v.targetable(w.player)) return undefined;
    const d = Math.hypot(them.x - me.x, them.z - me.z);
    // Behind a trunk it keeps the trunk between itself and them, creeping round it as they come.
    // It hides from the middle of where they see from: their eyes and the camera behind them.
    if (w.cover && w.setOffAt === null) {
      const c = w.cover;
      const yaw = v.looks(w.player) ?? 0;
      const from = {
        x: them.x + Math.sin(yaw) * VIEW_BACK,
        z: them.z + Math.cos(yaw) * VIEW_BACK,
      };
      const away = Math.hypot(c.x - from.x, c.z - from.z) || 1;
      const off = c.r + b.def.body.radius + COVER_GAP;
      const spot = {
        x: c.x + ((c.x - from.x) / away) * off,
        z: c.z + ((c.z - from.z) / away) * off,
      };
      const far = Math.hypot(spot.x - me.x, spot.z - me.z);
      goTo(b, far > COVER_SLACK ? spot : null, far > COVER_SLACK ? 'WALK' : 'STOP');
    }
    if (v.seenBy(b.eid, w.player)) w.seenAt ??= v.tick;
    if (w.picture && w.setOffAt === null) {
      if (!v.inPicture(b.eid, w.player, w.picture.halfAngle)) w.inPictureSince = null;
      else w.inPictureSince ??= v.tick;
    }
    if (w.setOffAt === null) {
      // #505: one that must be in their picture waits until it has been, whatever else.
      const shown =
        !w.picture ||
        (w.inPictureSince !== null &&
          v.tick >= w.inPictureSince + v.ticks(w.picture.holdMs / 1000));
      if (!shown) return undefined;
      const light = b.def.light;
      const lit = w.whenLit && b.lit >= ('threshold' in light ? light.threshold : LIT);
      // Behind a trunk, once they catch sight of it, it does not stand there to be looked at.
      // In the open, it is seen with its back turned: it lets them look, and come, a while.
      const spotted =
        w.seenAt !== null && (w.cover !== null || v.tick >= w.seenAt + v.ticks(LOOKED_AT_SECONDS));
      if (d > w.within && !lit && !spotted) return undefined;
      w.setOffAt = v.tick;
    }
    // Set off: it turns to them and holds the beat.
    if (w.cover) goTo(b, null, 'STOP');
    b.target = w.player;
    b.face = { x: them.x, z: them.z };
    if (v.tick < w.setOffAt + v.ticks(w.beatMs / 1000)) return undefined;
    // The scream: they hear it now if they have not seen it yet (the warning fairness counts from).
    if (w.screamAt === null) {
      w.screamAt = v.tick;
      v.scream(b, w.player);
    }
    const warned = Math.min(w.seenAt ?? Infinity, w.screamAt);
    const reach = v.attackReach(b) + 0.3;
    const running = Math.max(0, d - reach) / b.def.runSpeed;
    const fair = Math.max(v.night() ? FAIR_NIGHT : FAIR_DAY, w.fairMs / 1000);
    if (v.tick < warned + v.ticks(Math.max(0, fair - running))) return undefined;
    v.burst(b, w.player, d);
    b.lying = null;
    return 'CHASE';
  },
};
