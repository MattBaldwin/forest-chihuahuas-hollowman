import { ChihuahuaType, SessionPresetType, loadGameContent } from '@fch/content';
import { INPUT_BUTTON, SERVER_TICK_HZ, type Intent, type SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { DEFAULT_AI } from '../src/ai/config';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim, type SimOptions } from '../src/sim';
import type { PlayerStartState } from '../src/start/start-state';

/*
 * A crew fighting beside its owner (#465, slice 2), in the sim: it takes on foes near its owner
 * through the combat rules, the foes go for it, a guardian draws them, a scout shows them, and it
 * leaves wild chihuahuas be. Real content, flat ground, away from the camp fire. Each role's rule
 * alone is in crew-tactics.test.ts.
 */

const CONTENT = loadGameContent();
const ticks = (seconds: number) => Math.round(seconds * SERVER_TICK_HZ);

/** The game's content with `change` made to it. */
function tuned(change: (roles: ReturnType<typeof rolesOf>[number]) => void) {
  const content = loadGameContent();
  for (const r of rolesOf(content)) change(r);
  return content;
}
const rolesOf = (c: ReturnType<typeof loadGameContent>) =>
  c.all(SessionPresetType).map((p) => p.chihuahuaEncounters.crew.inWorld.roles);

/** Players by id, each with the crew given, 40 m apart and 60 m from the camp fire. */
function room(crews: Record<string, readonly string[]>, extra: Partial<SimOptions> = {}) {
  const players: Record<string, PlayerStartState> = {};
  for (const [id, crew] of Object.entries(crews)) players[id] = { crew };
  const sim = createSim({
    seed: 'crew-fighting',
    mode: 'MULTIPLAYER',
    content: CONTENT,
    staticWorld: FLAT_GROUND,
    start: { players },
    crewInWorld: true,
    ...extra,
  });
  const ids = Object.keys(crews);
  ids.forEach((id, i) => {
    sim.addPlayer(id, { displayName: id.toUpperCase() });
    const m = sim.getPlayerMotion(id)!;
    sim.setPlayerMotion(id, { ...m, x: 60 + i * 40, z: 10, vx: 0, vy: 0, vz: 0 });
  });
  const events: SimEvent[] = [];
  events.push(...sim.events.drain());
  const seq: Record<string, number> = {};
  /**
   * A foe the first player is to land one blow on (#465: the crew bites in the openings its owner
   * makes), standing where they are, facing it, swinging once it is within reach; then still again.
   */
  let landOn: number | null = null;
  let nextSwing = 0;
  const run = (n: number, each?: () => void) => {
    for (let i = 0; i < n; i++) {
      for (const id of ids) {
        if (!sim.getPlayerMotion(id)) continue;
        seq[id] = (seq[id] ?? 0) + 1;
        let yaw = 0;
        let moveY = 0;
        let buttons = 0;
        const me = sim.playerEntity(id);
        const [p, q] = [me, landOn].map((e) =>
          e === null || e === undefined ? undefined : sim.snapshot().entities[e]?.transform,
        );
        if (id === ids[0] && p && q) {
          yaw = Math.atan2(-(q.x - p.x), -(q.z - p.z));
          // It walks up to the foe to strike it.
          if (Math.hypot(q.x - p.x, q.z - p.z) >= 1.6) moveY = 1;
          else if (sim.tick >= nextSwing) {
            buttons = INPUT_BUTTON.ATTACK_LIGHT;
            nextSwing = sim.tick + ticks(0.5);
          }
        }
        sim.applyInput(id, {
          seq: seq[id],
          tick: sim.tick + 1,
          moveX: 0,
          moveY,
          yaw,
          pitch: 0,
          buttons,
        });
      }
      sim.tickOnce();
      for (const e of sim.events.drain()) {
        events.push(e);
        if (
          e.type === 'ENTITY_DAMAGED' &&
          e.entityId === landOn &&
          e.sourceId === sim.playerEntity(ids[0]!) &&
          e.amount > 0
        )
          landOn = null;
      }
      each?.();
    }
  };
  /** The first player lands one blow on `foe` as soon as it is within reach. */
  const land = (foe: number) => {
    landOn = foe;
  };
  /** Who `foe` is going for now: its target. */
  const after = (foe: number) => sim.getAi(foe)?.target ?? null;
  /** How far apart two entities stand (m), on the ground. */
  const apart = (a: number, b: number) => {
    const [p, q] = [a, b].map((e) => sim.snapshot().entities[e]?.transform);
    return p && q ? Math.hypot(p.x - q.x, p.z - q.z) : Infinity;
  };
  return { sim, run, events, after, apart, land };
}

describe('fighting beside its owner (#465)', () => {
  it('takes on a foe near its owner, round them, and hurts it through the combat rules; the foe fights back', () => {
    // The role rules alone: no holding back (that is the next test).
    const r = room(
      { a: ['chihuahua.standard'] },
      {
        content: tuned((roles) => {
          for (const t of Object.values(roles))
            (t as { holdBackSeconds: number }).holdBackSeconds = 0;
        }),
      },
    );
    r.run(2);
    const [m] = r.sim.crewBodies();
    // Straight ahead of the owner, who stands between it and the member.
    const h = r.sim.spawnEnemy('enemy.hollowed', { x: 60, z: 2 }, 0);
    let struck = false;
    let foughtBack = false;
    let aimedAt = 0;
    let seen = r.events.length;
    // Its owner lands one blow: that opens the crew's bites (#465).
    r.land(h);
    r.run(ticks(6), () => {
      if (r.sim.getAi(m!.eid)?.state === 'ATTACK' && r.sim.getAi(m!.eid)?.target === h)
        struck = true;
      if (r.after(h) === m!.eid) foughtBack = true;
      for (; seen < r.events.length; seen++) {
        const e = r.events[seen]!;
        if (e.type !== 'ATTACK_STARTED' || e.entityId !== h || e.yaw === undefined) continue;
        const [p, d] = [
          r.sim.snapshot().entities[h]?.transform,
          r.sim.snapshot().entities[m!.eid]?.transform,
        ];
        if (!p || !d) continue;
        const yaw = Math.atan2(-(d.x - p.x), -(d.z - p.z));
        if (Math.abs(Math.atan2(Math.sin(yaw - e.yaw), Math.cos(yaw - e.yaw))) < 0.6) aimedAt++;
      }
    });
    expect(struck).toBe(true);
    expect(foughtBack).toBe(true);
    // It wounded the foe itself (its owner's one blow aside).
    expect(
      r.events.some(
        (e) =>
          e.type === 'ENTITY_DAMAGED' && e.entityId === h && e.sourceId === m!.eid && e.amount > 0,
      ),
    ).toBe(true);
    // The foe struck at the member, aimed at it. Whether that wounds it is another matter: it
    // gets out from under most blows at it now (#481: three in four, with a dodge).
    expect(aimedAt).toBeGreaterThan(0);
  });

  it('holds back while its owner leads: stands off facing the foe, and goes in once the foe strikes its owner or it', () => {
    const r = room({ a: ['chihuahua.standard'] });
    r.run(2);
    const [m] = r.sim.crewBodies();
    const owner = r.sim.playerEntity('a')!;
    const standOff = rolesOf(CONTENT)[0]!.GUARDIAN.standOff;
    const h = r.sim.spawnEnemy('enemy.hollowed', { x: 60, z: 2 }, 0);
    let struckFirst: 'member' | 'foe' | null = null;
    let stoodOff = false;
    let landing = false;
    r.run(ticks(12), () => {
      // Once the foe has struck, its owner lands one blow: that opens the crew's bites (#465).
      if (struckFirst === 'foe' && !landing) {
        landing = true;
        r.land(h);
      }
      const ai = r.sim.getAi(m!.eid);
      const foe = r.sim.getAi(h);
      if (
        !struckFirst &&
        foe?.state === 'ATTACK' &&
        (foe.target === owner || foe.target === m!.eid)
      )
        struckFirst = 'foe';
      if (!struckFirst && ai?.state === 'ATTACK' && ai.target === h) struckFirst = 'member';
      // Held back: alert, by the foe at its stand-off, not on it.
      if (!struckFirst && Math.abs(r.apart(h, m!.eid) - standOff) < 0.6) stoodOff = true;
    });
    expect(struckFirst).toBe('foe');
    expect(stoodOff).toBe(true);
    // Then in: it hurt the foe.
    expect(
      r.events.some(
        (e) =>
          e.type === 'ENTITY_DAMAGED' && e.entityId === h && e.sourceId === m!.eid && e.amount > 0,
      ),
    ).toBe(true);
  });

  it('leaves a wild chihuahua be, right beside its owner', () => {
    const r = room({ a: ['chihuahua.standard'] });
    r.run(2);
    const [m] = r.sim.crewBodies();
    const dog = r.sim.spawnWildChihuahua('chihuahua.mohawk', { x: 61.5, z: 9 }, 0);
    let went = false;
    r.run(ticks(4), () => {
      if (r.sim.getAi(m!.eid)?.target === dog) went = true;
    });
    expect(went).toBe(false);
    expect(r.sim.getCombatant(dog)!.health).toBe(r.sim.getCombatant(dog)!.healthMax);
  });

  it('GUARDIAN: a foe near it goes for it rather than its owner (the same fight without the taunt: the owner)', () => {
    // Counted only once the foe has looked round within the taunt: on a tick it perceives, where it
    // stood as that tick began. Between those it keeps what it last chose, and further off it may
    // go for whoever it noticed.
    const { radius, seconds } = rolesOf(CONTENT)[0]!.GUARDIAN.taunt!;
    const fight = (taunt: boolean) => {
      const content = tuned((roles) => {
        if (!taunt) (roles.GUARDIAN as { taunt: unknown }).taunt = null;
      });
      const r = room({ a: ['chihuahua.standard'] }, { content });
      r.run(2);
      const [m] = r.sim.crewBodies();
      const owner = r.sim.playerEntity('a');
      const h = r.sim.spawnEnemy('enemy.hollowed', { x: 60, z: 4 }, Math.PI);
      const went = { owner: 0, member: 0 };
      const every = DEFAULT_AI.perceptionEveryTicks;
      let near = r.apart(h, m!.eid) <= radius;
      let heard = false;
      // While a taunt holds (it lets the foe go after `seconds`: next test).
      r.run(ticks(seconds) - every, () => {
        const before = near;
        near = r.apart(h, m!.eid) <= radius;
        if ((r.sim.tick + h) % every === 0) heard = before;
        if (!heard) return;
        if (r.after(h) === owner) went.owner++;
        if (r.after(h) === m!.eid) went.member++;
      });
      return went;
    };
    const taunting = fight(true);
    expect(taunting.member).toBeGreaterThan(0);
    expect(taunting.owner).toBe(0);
    const not = fight(false);
    expect(not.owner).toBeGreaterThan(0);
    expect(not.member).toBe(0);
  });

  it('a foe after a member goes for its owner instead while the owner is near it; a taunt still wins (above)', () => {
    // A striker (no taunt), and the foe beside it, on the far side from its owner.
    const NEAR_OWNER = 9;
    const fight = (within: number) => {
      const content = loadGameContent();
      for (const p of content.all(SessionPresetType))
        (
          p.chihuahuaEncounters.crew.inWorld as { foesPreferOwnerWithin: number }
        ).foesPreferOwnerWithin = within;
      const r = room({ a: ['chihuahua.mohawk'] }, { content });
      r.run(ticks(2));
      const [m] = r.sim.crewBodies();
      const owner = r.sim.playerEntity('a')!;
      const at = r.sim.snapshot().entities[m!.eid]!.transform!;
      const o = r.sim.snapshot().entities[owner]!.transform!;
      const away = Math.atan2(at.z - o.z, at.x - o.x);
      const h = r.sim.spawnEnemy(
        'enemy.hollowed',
        { x: at.x + Math.cos(away) * 1.5, z: at.z + Math.sin(away) * 1.5 },
        0,
      );
      const went = { owner: 0, member: 0 };
      r.run(ticks(4), () => {
        // Counted while the owner is near (as near as the preference reaches in the first case):
        // the member springs back and circles (#481), so a foe after it does not stay at the
        // owner's side.
        if (r.apart(h, owner) > NEAR_OWNER) return;
        if (r.after(h) === owner) went.owner++;
        if (r.after(h) === m!.eid) went.member++;
      });
      return went;
    };
    const near = fight(8);
    expect(near.owner).toBeGreaterThan(0);
    // At most until it next looks round (a perception tick) after taking the member on.
    expect(near.member).toBeLessThanOrEqual(DEFAULT_AI.perceptionEveryTicks);
    const never = fight(0);
    expect(never.member).toBeGreaterThan(0);
  });

  it('GUARDIAN: its taunt lets a foe go after its seconds, and the foe turns on its owner; meanwhile it holds the foe and does not bite', () => {
    const { seconds } = rolesOf(CONTENT)[0]!.GUARDIAN.taunt!;
    const r = room({ a: ['chihuahua.standard'] });
    r.run(2);
    const [m] = r.sim.crewBodies();
    const owner = r.sim.playerEntity('a');
    const h = r.sim.spawnEnemy('enemy.hollowed', { x: 60, z: 4 }, Math.PI);
    let bit = false;
    let faced = false;
    // The first blow on its owner, in ticks from the foe's coming: that lets the crew go.
    let struck = -1;
    const from = r.sim.tick;
    r.run(ticks(seconds + 2), () => {
      for (const e of r.events.splice(0)) {
        if (e.type !== 'ENTITY_DAMAGED') continue;
        if (e.entityId === owner && e.sourceId === h && struck < 0) struck = r.sim.tick - from;
        if (e.entityId === h && e.sourceId === m!.eid && struck < 0) bit = true;
      }
      const ai = r.sim.getAi(m!.eid);
      if (ai?.state === 'FOLLOW' && r.after(h) === m!.eid && r.apart(h, m!.eid) < 4) faced = true;
    });
    // Its owner never swung and stood beside it: it held the foe, without a bite, until the foe
    // struck its owner, which it could only do once the taunt had run out.
    expect(bit).toBe(false);
    expect(faced).toBe(true);
    if (struck >= 0) expect(struck).toBeGreaterThan(ticks(seconds));
    expect(r.after(h)).toBe(owner);
  });

  it('SCOUT: shows its owner, and only its owner, every foe it is alert to, and tells the rest of the crew', () => {
    const shown = (reveal: boolean) => {
      const content = tuned((roles) => {
        (roles.SCOUT as { reveal: boolean }).reveal = reveal;
      });
      // A striker that sees nothing beyond its nose, beside the scout.
      const mohawk = content.require(ChihuahuaType, 'chihuahua.mohawk');
      (mohawk.baseStats as { senseRadius: number }).senseRadius = 0.5;
      const r = room({ a: ['chihuahua.hush', 'chihuahua.mohawk'], b: [] }, { content });
      r.run(2);
      const [scout, blind] = r.sim.crewBodies();
      // In front of them, facing away, far enough that it is a while coming.
      const h = r.sim.spawnEnemy('enemy.hollowed', { x: 60, z: -4 }, 0);
      let told = false;
      r.run(ticks(2), () => {
        if ((r.sim.getAi(blind!.eid)?.awareness[h] ?? 0) >= 0.8) told = true;
      });
      const revealed = r.events.filter((e) => e.type === 'CREW_REVEALED');
      return { told, revealed, scout: scout!, h };
    };
    const on = shown(true);
    expect(on.told).toBe(true);
    expect(on.revealed.length).toBeGreaterThan(0);
    for (const e of on.revealed) {
      expect(e).toMatchObject({
        audience: 'a',
        entityId: on.scout.eid,
        instanceId: on.scout.instanceId,
      });
    }
    expect(on.revealed[0]).toMatchObject({ threats: [expect.objectContaining({ entity: on.h })] });
    const off = shown(false);
    expect(off.told).toBe(false);
    expect(off.revealed).toEqual([]);
  });

  it('dismissed mid-fight: its body goes, and the foe that was on it turns on someone else', () => {
    const r = room({ a: ['chihuahua.standard'] });
    r.run(2);
    const [m] = r.sim.crewBodies();
    const h = r.sim.spawnEnemy('enemy.hollowed', { x: 60, z: 4 }, Math.PI);
    r.run(ticks(3));
    expect(r.after(h)).toBe(m!.eid);
    expect(
      r.sim.handleIntent('a', { type: 'PARTY_DISMISS', instanceId: m!.instanceId } as Intent)?.ok,
    ).toBe(true);
    r.run(ticks(2));
    expect(r.sim.crewBodies()).toEqual([]);
    // Not after the id it had (given at once to the wild one that walks off in its place).
    expect(r.after(h)).not.toBe(m!.eid);
    expect(r.after(h)).toBe(r.sim.playerEntity('a'));
  });
});
