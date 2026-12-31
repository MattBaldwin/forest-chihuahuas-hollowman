import type { DeathRulesDef } from '@fch/content';
import { INPUT_BUTTON } from '@fch/protocol';
import { DEBUG_HANDLES } from '../debug';

/**
 * A sparring ground for development, tests and captures (#40, `?spar=1`): scripted fighters
 * spawned by the single-player host round the local player, so every combat presentation case
 * can be seen on demand before enemies exist (#44). Nothing here is a game rule: the fighters are
 * ordinary sim combatants with fixed buttons, and the sim decides every outcome.
 *
 * - `DUELIST`: ahead and to the right of the player, throws a light attack every 2.5 s (block it:
 *   sparks).
 * - `TARGET`: just ahead, never fights back, a few punches from down (blood, then a severing
 *   killing blow, by its gore profile).
 * - `EXECUTIONER`: stands over the sparring teen (a `TEEN` test player who never moves) and hits
 *   it until it goes down (the teen gore policy: minimal blood, a fade, never gore).
 */
export type SparRole = 'DUELIST' | 'TARGET' | 'EXECUTIONER';

export interface SparSpawn {
  role: SparRole;
  position: { x: number; y: number; z: number };
  yaw: number;
  healthMax: number;
  stats?: { DAMAGE?: number; REACH?: number };
  hitbox?: { radius: number; height: number };
}

/** The faction the sparring fighters are on (hostile to players). */
export const SPAR_FACTION = 'SPARRING';
/** The sparring teen's player id (a test player that never moves). */
export const SPAR_TEEN_ID = 'spar-teen';
/** The sparring teammate's player id (`sparTeam`: stands at camp, never moves). */
export const SPAR_MATE_ID = 'spar-mate';

interface Point {
  x: number;
  y: number;
  z: number;
}

/** Yaw (sim convention: 0 faces -Z) that faces from `a` towards `b`. */
export function yawTowards(a: Point, b: Point): number {
  return Math.atan2(-(b.x - a.x), -(b.z - a.z));
}

/**
 * How the duelist fights, for captures of a hurt player (#337): `damage` per blow (default 1, a
 * scratch), and `behind` puts it behind the player instead of ahead to the right.
 */
export interface DuelistOptions {
  damage?: number;
  behind?: boolean;
}

/** The duelist options a page asks for (`?sparHit=N`, `?sparAt=behind`), test builds only. */
export function duelistOptions(search: string): DuelistOptions {
  const q = new URLSearchParams(search);
  const hit = Number(q.get('sparHit'));
  return {
    ...(Number.isFinite(hit) && hit > 0 ? { damage: Math.min(hit, 100) } : {}),
    ...(q.get('sparAt') === 'behind' ? { behind: true } : {}),
  };
}

/** The executioner, standing over `victim` and facing it. */
export function executionerOver(victim: Point): SparSpawn {
  const spot = { x: victim.x + 1.05, y: victim.y, z: victim.z };
  return {
    role: 'EXECUTIONER',
    position: spot,
    yaw: yawTowards(spot, victim),
    healthMax: 400,
    stats: { DAMAGE: 12, REACH: 1.2 },
  };
}

/** Where the sparring fighters stand, given the local player and the sparring teen. */
export function sparSpawns(
  player: Point & { yaw: number },
  teen: Point | null,
  targetHealth = 12,
  targetAhead = 1.05,
  alone = false,
  targetHeight?: number,
  targetFights = false,
  others: readonly { ahead: number; right: number }[] = [],
  duelistOpts: DuelistOptions = {},
): SparSpawn[] {
  const fx = -Math.sin(player.yaw);
  const fz = -Math.cos(player.yaw);
  // The player's right hand side.
  const rx = -fz;
  const rz = fx;
  const at = (forward: number, right: number): Point => ({
    x: player.x + fx * forward + rx * right,
    y: player.y,
    z: player.z + fz * forward + rz * right,
  });
  // The target ahead and a little left (the player's swing finds it without turning), the
  // duelist ahead and to the right, inside the block's arc (45° off). They stand 1.5 m apart, so
  // they read as separate fighters and the target's right (where a swing's spray goes) is open,
  // and the target is outside the duelist's swing (its arc and reach), which finds only the
  // player.
  const target = at(targetAhead, alone ? 0 : -0.3);
  const duelist = duelistOpts.behind ? at(-1.4, 0.3) : at(1.2, 1.2);
  const out: SparSpawn[] = [
    {
      role: 'DUELIST',
      position: duelist,
      yaw: yawTowards(duelist, player),
      healthMax: 400,
      // Light blows (a scratch each), so a reviewer who never blocks is not downed by it.
      stats: { DAMAGE: duelistOpts.damage ?? 1, REACH: 1.5 },
    },
    {
      role: 'TARGET',
      position: target,
      yaw: yawTowards(target, player),
      healthMax: targetHealth,
      ...(targetHeight
        ? { hitbox: { radius: targetHeight > 2.2 ? 0.5 : 0.35, height: targetHeight } }
        : {}),
    },
  ];
  // A target that fights back throws the duelist's blows from where it stands.
  if (alone) {
    const lone = out
      .filter((o) => o.role === 'TARGET')
      .map((o): SparSpawn => (targetFights ? { ...o, role: 'DUELIST', stats: { DAMAGE: 1 } } : o));
    for (const other of others) {
      const spot = at(other.ahead, other.right);
      lone.push({ ...lone[0]!, position: spot, yaw: yawTowards(spot, player) });
    }
    return lone;
  }
  if (teen) out.push(executionerOver(teen));
  return out;
}

/** Ticks between the duelist's attacks, and the executioner's. */
const DUELIST_EVERY = 50;
const EXECUTIONER_EVERY = 36;
/** Ticks before the fighters start (let the scene load and settle). */
const SPAR_START = 60;

/** The buttons a sparring fighter holds on `tick` (a press lasts one tick). */
export function sparButtons(role: SparRole, tick: number): number {
  if (tick < SPAR_START) return 0;
  const t = tick - SPAR_START;
  switch (role) {
    case 'DUELIST':
      return t % DUELIST_EVERY === 0 ? INPUT_BUTTON.ATTACK_LIGHT : 0;
    case 'EXECUTIONER':
      return t % EXECUTIONER_EVERY === 0 ? INPUT_BUTTON.ATTACK_HEAVY : 0;
    case 'TARGET':
      return 0;
  }
}

/**
 * Whether this launch asked for the sparring ground: `?spar=1`, honoured only in dev and test
 * builds (`DEBUG_HANDLES`), like `?kit=1`.
 */
export function wantsSparring(search: string, allowed = DEBUG_HANDLES): boolean {
  const spar = new URLSearchParams(search).get('spar');
  return allowed && (spar === '1' || spar === 'down');
}

/**
 * `?spar=down` (#42): no teen, duelist or target. Instead, once the local player has walked
 * `DOWN_YOU_AFTER` metres from where they started and stopped, the executioner appears beside
 * them and downs them, once. They bleed out under the real rules (`sparDownRules`) and wake at
 * camp, and their pack lies where they fell, away from camp: the downed screen, waking at camp
 * and the pack can all be reviewed.
 */
export function sparDownsYou(search: string, allowed = DEBUG_HANDLES): boolean {
  return allowed && new URLSearchParams(search).get('spar') === 'down';
}

/**
 * The death rules on the sparring ground (`?spar=1`): the real ones, except that a downed fighter
 * stays down for ten minutes and blows no longer shorten it, so the teen's fade (#40) holds for
 * review instead of bleeding out and waking at camp (#42).
 */
export function sparDeathRules(rules: DeathRulesDef, search = ''): DeathRulesDef {
  // `&sparBleed=real` (#296 round 10 review): the content's own bleed-out, so a capture shows
  // its ring full, half gone and in its last quarter at the real pace. Blows still don't shorten it.
  // Round 12 blind review: the team's length (40 s), alone too. Single player marks every downed
  // player alone (8 s), so the teen's ring was drawn over 8 s, not the 40 s a teammate has.
  if (new URLSearchParams(search).get('sparBleed') === 'real')
    return { ...rules, aloneBleedOutSeconds: rules.bleedOutSeconds, hitSeconds: 0 };
  return { ...rules, bleedOutSeconds: 600, aloneBleedOutSeconds: 600, hitSeconds: 0 };
}

/**
 * `?spar=down&sparTeam=1` (#397, the supervisor: the down card "with a team"): a sparring
 * teammate who never moves stands at camp, and the down is judged with a team (the sim's
 * `downedAlone: false`), so the card, the stick and Light can be seen as a teammate's would be.
 * Dev and test builds only.
 */
export function sparTeam(search: string, allowed = DEBUG_HANDLES): boolean {
  return sparDownsYou(search, allowed) && new URLSearchParams(search).get('sparTeam') === '1';
}

/** Metres from the start the local player walks before `?spar=down`'s executioner appears. */
export const DOWN_YOU_AFTER = 3;

/**
 * The death rules for `?spar=down`: the real ones, except that the alone bleed-out is as long as
 * the one with a team (40 s), so a slow capture can frame the downed screen before waking.
 */
export function sparDownRules(rules: DeathRulesDef): DeathRulesDef {
  return { ...rules, aloneBleedOutSeconds: rules.bleedOutSeconds };
}

/**
 * `?sparhp=60`: the target's health, for recordings of a whole chain (#310); undefined when not
 * asked for. Such a target also stands alone, straight ahead at a weapon's length, not a fist's. Only where `?spar=1`
 * is honoured.
 */
export function sparTargetHealth(search: string): number | undefined {
  const hp = Number(new URLSearchParams(search).get('sparhp') ?? Number.NaN);
  return hp >= 1 && hp <= 1000 ? hp : undefined;
}

/** How far ahead a target with `?sparhp` stands (m). */
export const SPAR_WEAPON_LENGTH = 1.35;

/** `?spartall=2.6`: that target's height (m), to record swings at low and tall ones (#330). */
export function sparHeight(search: string): number | undefined {
  const m = Number(new URLSearchParams(search).get('spartall') ?? Number.NaN);
  return DEBUG_HANDLES && m >= 0.4 && m <= 8 ? m : undefined;
}

/** `?sparfoe=enemy.hollowed`: real enemies, with their AI, stand where the targets would. */
export function sparFoe(search: string): string | undefined {
  return (DEBUG_HANDLES && new URLSearchParams(search).get('sparfoe')) || undefined;
}

/** `?sparfights=1`: that target throws a light attack every 2.5 s, to record a real exchange. */
export function sparFights(search: string): boolean {
  return DEBUG_HANDLES && new URLSearchParams(search).get('sparfights') === '1';
}

/** `?sparflat=1`: that target fights with one slow swing, flat at head height, to duck (#333). */
export function sparFlat(search: string): boolean {
  return DEBUG_HANDLES && new URLSearchParams(search).get('sparflat') === '1';
}

/** `?sparothers=2.5:1.5,3:-1`: more enemies like it, each so far ahead and to the right (m, #310). */
export function sparOthers(search: string): { ahead: number; right: number }[] {
  if (!DEBUG_HANDLES) return [];
  const near = (m: number | undefined): m is number => m !== undefined && Math.abs(m) < 20;
  return (new URLSearchParams(search).get('sparothers') ?? '')
    .split(',')
    .slice(0, 8)
    .flatMap((spot) => {
      const [ahead, right] = spot.split(':').map(Number);
      return ahead && near(ahead) && near(right) ? [{ ahead, right }] : [];
    });
}

/** `?sparat=1.9`: where that target stands instead (m ahead), to record a blow at any distance. */
export function sparDistance(search: string): number {
  const at = Number(new URLSearchParams(search).get('sparat') ?? Number.NaN);
  return DEBUG_HANDLES && at > 0 && at < 20 ? at : SPAR_WEAPON_LENGTH;
}
