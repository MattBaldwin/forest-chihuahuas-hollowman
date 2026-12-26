import { hasComponent, query } from 'bitecs';
import { asSeen, farApart, giveWay, moveAmong, takesRoom, type Body } from '../combat/bodies';
import { defineSystem, type SimContext } from './types';

/**
 * Players and enemies do not walk through each other (#331): a player slows down against a living
 * body, slides along it, and is eased out of it; the body gives way by its weight. Everyone acts on
 * where the others stood as the tick began, so nobody goes first. The motor then moves them, so
 * walls and slopes still have the last word.
 *
 * Passable: players to each other (a doorway never jams), whoever is down, a flier (#47), and a dodge.
 *
 * Client-side prediction runs it too, with the bodies of the newest snapshot (`othersAround`) in
 * place of the entities it does not have. It moves only the player there.
 */
export const softBodiesSystem = defineSystem({
  name: 'soft-bodies',
  stage: 'PRE_PHYSICS',
  order: 90,
  setup: () => {
    const held = new Map<number, Held>();
    return (ctx) => {
      const { Transform, Velocity, Combat, CharacterBody } = ctx.c;
      const others = ctx.othersAround ? null : enemyBodies(ctx);
      const bodies = ctx.othersAround?.() ?? others!.bodies;
      if (bodies.length === 0) return;
      const moves: {
        eid: number;
        vx: number;
        vz: number;
        wantX: number;
        wantZ: number;
        p: Feet;
      }[] = [];
      for (const eid of query(ctx.world, [ctx.c.PlayerInput, CharacterBody, Transform, Velocity])) {
        const combat = Combat.state[eid];
        if (!takesRoom(combat)) continue;
        const wantX = Velocity.x[eid] as number;
        const wantZ = Velocity.z[eid] as number;
        const p = feet(ctx, eid);
        const stepping = Combat.moves[eid]?.overrideVx != null;
        const { vx, vz } = moveAmong(p, wantX, wantZ, bodies, combat, stepping);
        moves.push({ eid, vx, vz, wantX, wantZ, p });
      }
      moves.sort((a, b) => a.eid - b.eid);
      if (others) {
        for (const m of moves) hold(held, m.eid, m.p, Math.hypot(m.wantX, m.wantZ), ctx.dt);
        for (const [i, eid] of others.eids.entries()) {
          const b = others.bodies[i]!;
          let x = 0;
          let z = 0;
          for (const m of moves) {
            if (farApart(b.x - m.p.x, b.z - m.p.z, b.radius)) continue;
            const stuck = (held.get(m.eid)?.ticks ?? 0) >= STUCK;
            const weight = ctx.c.CombatProfile.weight[eid] ?? 1;
            const push = giveWay(b, weight, m.p, m.wantX, m.wantZ, stuck);
            if (!push) continue;
            x += push.x;
            z += push.z;
          }
          if (x === 0 && z === 0) continue;
          if (hasComponent(ctx.world, eid, CharacterBody)) {
            Velocity.x[eid] = (Velocity.x[eid] as number) + x;
            Velocity.z[eid] = (Velocity.z[eid] as number) + z;
          } else {
            // A scripted fighter with no body in the world stands wherever it is put.
            Transform.x[eid] = (Transform.x[eid] as number) + x * ctx.dt;
            Transform.z[eid] = (Transform.z[eid] as number) + z * ctx.dt;
          }
        }
      }
      for (const m of moves) {
        Velocity.x[m.eid] = m.vx;
        Velocity.z[m.eid] = m.vz;
      }
    };
  },
});

/** How long a player has been walking without getting anywhere, and where they were a tick ago. */
interface Held {
  x: number;
  z: number;
  ticks: number;
}
/** After this long (ticks) they are ringed in or pinned, and shoulder their way out. */
const STUCK = 8;
/** Getting nowhere: under this share of the way they want to go. */
const NOWHERE = 0.25;

function hold(
  held: Map<number, Held>,
  eid: number,
  at: { x: number; z: number },
  want: number,
  dt: number,
): void {
  const h = held.get(eid) ?? { x: at.x, z: at.z, ticks: 0 };
  const gone = Math.hypot(at.x - h.x, at.z - h.z) / dt;
  // Once shouldering, any way they make is part of it: it ends when they walk freely again.
  const freely = want * (h.ticks >= STUCK ? 0.6 : NOWHERE);
  h.ticks = want > 0.5 && gone < freely ? h.ticks + 1 : 0;
  h.x = at.x;
  h.z = at.z;
  held.set(eid, h);
}

interface Feet {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

function feet(ctx: SimContext, eid: number): Feet {
  const { Transform } = ctx.c;
  return {
    x: Transform.x[eid] as number,
    y: Transform.y[eid] as number,
    z: Transform.z[eid] as number,
  };
}

/** Every living fighter that is not a player. */
function enemyBodies(ctx: SimContext): { eids: number[]; bodies: Body[] } {
  const { Combat, CombatProfile, Hitbox, Transform, Velocity } = ctx.c;
  const eids: number[] = [];
  const bodies: Body[] = [];
  for (const eid of query(ctx.world, [Combat, CombatProfile, Hitbox, Transform, Velocity])) {
    if (CombatProfile.passable[eid] || !takesRoom(Combat.state[eid])) continue;
    eids.push(eid);
    bodies.push({
      x: asSeen(Transform.x[eid] as number),
      y: asSeen(Transform.y[eid] as number),
      z: asSeen(Transform.z[eid] as number),
      radius: Hitbox.radius[eid] as number,
      height: Hitbox.height[eid] as number,
      vx: Velocity.x[eid] as number,
      vz: Velocity.z[eid] as number,
    });
  }
  return { eids, bodies };
}
