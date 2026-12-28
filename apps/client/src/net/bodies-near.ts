/**
 * Who the local player can bump into (#331), read from the newest snapshot for prediction. The rule
 * itself (who takes up room, how bodies push) is the sim's `soft-bodies`.
 */
import type { EntityId, EntityState } from '@fch/protocol';
import { DEFAULT_CHARACTER, passableKind, takesRoom, type Body } from '@fch/sim';

/** Nobody further off than this (m) is reached before the next few snapshots. */
const NEAR = 8;

const PLAYER = {
  radius: DEFAULT_CHARACTER.radius,
  height: 2 * (DEFAULT_CHARACTER.halfHeight + DEFAULT_CHARACTER.radius),
};

/** One list, filled anew for each snapshot: only the predictor holds it, and only the newest counts. */
export class BodiesNear {
  private readonly list: Body[] = [];
  private readonly pool: { -readonly [K in keyof Body]: Body[K] }[] = [];

  /** Whoever the sim lets players pass through (a flier, #47), besides those `takesRoom` knows of. */
  private readonly passable: (id: EntityId) => boolean;

  constructor(passable: (id: EntityId) => boolean = () => false) {
    this.passable = passable;
  }

  read(
    entities: Iterable<readonly [EntityId, EntityState]>,
    at: { x: number; z: number },
  ): readonly Body[] {
    this.list.length = 0;
    for (const [id, e] of entities) {
      const t = e.transform;
      if (!t || !e.combat || e.kind === 'PLAYER' || passableKind(e.kind)) continue;
      if (!takesRoom(e.combat)) continue;
      if (Math.abs(t.x - at.x) > NEAR || Math.abs(t.z - at.z) > NEAR) continue;
      if (this.passable(id)) continue;
      const b = (this.pool[this.list.length] ??= {
        x: 0,
        y: 0,
        z: 0,
        radius: 0,
        height: 0,
        vx: 0,
        vz: 0,
      });
      b.x = t.x;
      b.y = t.y;
      b.z = t.z;
      b.radius = e.combat.body?.radius ?? PLAYER.radius;
      b.height = e.combat.body?.height ?? PLAYER.height;
      b.vx = e.velocity?.x ?? 0;
      b.vz = e.velocity?.z ?? 0;
      this.list.push(b);
    }
    return this.list;
  }
}
