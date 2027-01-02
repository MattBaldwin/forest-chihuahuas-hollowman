import { EnemyType, loadGameContent } from '@fch/content';
import type { SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND, type StaticWorldData } from '../src/physics/static-world';
import { FAIR_DAY, FAIR_NIGHT, LOOKED_AT_SECONDS } from '../src/ai/states/wait';
import { DEFAULT_OBSERVATION } from '../src/observation/observation';
import { CALM_SECONDS, NEAREST } from '../src/scare/scares';
import { createSim } from '../src/sim';

/**
 * Staged scares (#491), the first two: the first one (a Hollowed with its back turned off the way
 * ahead) and from behind the trunk (one bursting out 5 to 7 m ahead, to the side). A player walks
 * straight on at a walk; the scares come to them. Fair: never put in their sight or nearer than
 * 5 m, and never a blow sooner than 1.2 s by day (1.0 s at night) after it could be seen or heard.
 */

const CONTENT = loadGameContent();
const TPS = 20;
const HOLLOWED = CONTENT.require(EnemyType, 'enemy.hollowed');
const WALK = 1.4;

/** A wood: trunks every `every` metres on a grid, with a way 4 m wide left open along x = 0. */
function wood(every: number, r: number): StaticWorldData {
  const primitives = [];
  for (let z = -4; z > -700; z -= every)
    for (let x = -80; x <= 80; x += every)
      if (Math.abs(x) > 2)
        primitives.push({
          shape: { type: 'CYLINDER' as const, halfHeight: 6, radius: r },
          position: { x: x + ((z / every) % 2 ? every / 2 : 0), y: 6, z },
        });
  return { ...FLAT_GROUND, primitives };
}

/** Box rocks `w` wide and `h` high (HULL shapes) every `every` m either side of the way (x = ±`aside`). */
function rocks(every: number, aside: number, w: number, h: number): StaticWorldData {
  const primitives = [];
  const [a, b] = [w / 2, h / 2];
  const points: number[] = [];
  for (const x of [-a, a]) for (const y of [-b, b]) for (const z of [-a, a]) points.push(x, y, z);
  for (let z = -8; z > -1200; z -= every)
    for (const x of [-aside, aside])
      primitives.push({ shape: { type: 'HULL' as const, points }, position: { x, y: b, z } });
  return { ...FLAT_GROUND, primitives };
}

/** Trunks every `every` metres either side of the way (x = ±`aside`), as far as it goes. */
function grove(every: number, aside: number, r: number): StaticWorldData {
  const primitives = [];
  for (let z = -8; z > -1200; z -= every)
    for (const x of [-aside, aside])
      primitives.push({
        shape: { type: 'CYLINDER' as const, halfHeight: 6, radius: r },
        position: { x, y: 6, z },
      });
  return { ...FLAT_GROUND, primitives };
}

function walk(opts: {
  seed: string;
  world?: StaticWorldData;
  metOne?: boolean;
  night?: boolean;
  /** Night falls this many seconds in (a whole night after it), in place of from the start. */
  nightAt?: number;
  /** Only these scares (by id), to try one by itself. */
  only?: readonly string[];
}) {
  const sim = createSim({
    seed: opts.seed,
    mode: 'MULTIPLAYER',
    content: CONTENT,
    staticWorld: opts.world ?? FLAT_GROUND,
    enemySpawns: false,
    scares: opts.only ?? true,
    config: { combat: { playerHealthMax: 1e5 } },
  });
  sim.addPlayer('ann', { displayName: 'Ann' });
  const ann = sim.playerEntity('ann')!;
  if (opts.night) sim.skipToPhase('NIGHT');
  // A Hollowed shown once already (this game is past its first one).
  if (opts.metOne) sim.despawnCombatant(sim.spawnEnemy(HOLLOWED.id, { x: 500, z: 500 }));
  let seq = 0;
  let z = 0;
  const events: { at: number; e: SimEvent }[] = [];
  /** The first tick each scare's enemy was seen by the player, by entity. */
  const seenAt = new Map<number, number>();
  const waiting = new Set<number>();
  /** How far each waiting one lies off the look, from where they see from (degrees), per tick. */
  const offLook = new Map<number, Map<number, number>>();
  const lastAt = new Map<number, { x: number; z: number }>();
  const step = (speed = WALK, yaw = 0) => {
    if (opts.nightAt !== undefined && sim.tick === opts.nightAt * TPS) {
      sim.skipToPhase('NIGHT');
      // As a player does when it gets dark.
      sim.handleIntent('ann', { type: 'TOGGLE_FLASHLIGHT', on: true });
    }
    z -= speed / TPS;
    const m = sim.getPlayerMotion('ann')!;
    // The body turns with them (the flashlight points the way the body faces).
    sim.setPlayerMotion('ann', { ...m, x: 0, z, yaw, vx: 0, vz: -speed });
    seq++;
    sim.applyInput('ann', {
      seq,
      tick: sim.tick + 1,
      moveX: 0,
      moveY: 0,
      yaw,
      pitch: 0,
      buttons: 0,
    });
    sim.tickOnce();
    for (const e of sim.events.drain()) {
      events.push({ at: sim.tick, e });
      if (e.type === 'SCARE_STARTED') {
        // Entity ids are reused: one put there again starts its records afresh.
        waiting.add(e.entityId);
        seenAt.delete(e.entityId);
        offLook.delete(e.entityId);
        lastAt.delete(e.entityId);
      }
    }
    for (const eid of waiting) {
      if (!seenAt.has(eid) && sim.observedBy(eid).length > 0) seenAt.set(eid, sim.tick);
      // The snapshot leaves some out some ticks; one waiting in the open stands still.
      const t = sim.snapshot().entities[eid]?.transform ?? lastAt.get(eid);
      if (t) {
        lastAt.set(eid, { x: t.x, z: t.z });
        const [fx, fz] = [-Math.sin(yaw), -Math.cos(yaw)];
        // From the apex of the sim's view cone, behind the eyes (the camera's place, about).
        const back = DEFAULT_OBSERVATION.viewBack;
        const [dx, dz] = [t.x - (0 - fx * back), t.z - (z - fz * back)];
        const cos = (dx * fx + dz * fz) / (Math.hypot(dx, dz) || 1);
        if (!offLook.has(eid)) offLook.set(eid, new Map());
        offLook
          .get(eid)!
          .set(sim.tick, (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI);
      }
      if (sim.getAi(eid)?.state !== 'WAIT') waiting.delete(eid);
    }
  };
  const at = (eid: number) => sim.snapshot().entities[eid]!.transform!;
  return { sim, ann, events, seenAt, offLook, step, at, z: () => z };
}

type Started = Extract<SimEvent, { type: 'SCARE_STARTED' }>;

/** The first event of `type` for entity `eid` at or after tick `from`. */
function after<T extends SimEvent['type']>(
  events: readonly { at: number; e: SimEvent }[],
  type: T,
  eid: number,
  from: number,
): { at: number; e: Extract<SimEvent, { type: T }> } | undefined {
  return events.find(
    (x) => x.at >= from && x.e.type === type && (x.e as { entityId?: number }).entityId === eid,
  ) as { at: number; e: Extract<SimEvent, { type: T }> } | undefined;
}
type Burst = Extract<SimEvent, { type: 'SCARE_BURST' }>;

function first<T extends SimEvent['type']>(
  events: readonly { at: number; e: SimEvent }[],
  type: T,
  eid?: number,
): { at: number; e: Extract<SimEvent, { type: T }> } | undefined {
  return events.find(
    (x) =>
      x.e.type === type && (eid === undefined || (x.e as { entityId?: number }).entityId === eid),
  ) as { at: number; e: Extract<SimEvent, { type: T }> } | undefined;
}

/**
 * The first one sets off only once it has been in their picture (within 14 degrees of the look)
 * for 0.3 s without a break (#505): the 0.3 s before its set-off (its scream less its 900 ms beat).
 */
function inPictureBeforeSettingOff(w: ReturnType<typeof walk>, eid: number, rush: number): void {
  const setOff = rush - Math.round(0.9 * TPS);
  const off = w.offLook.get(eid)!;
  for (let t = setOff - Math.round(0.3 * TPS); t < setOff; t++)
    expect(off.get(t), `tick ${t}`).toBeLessThanOrEqual(14.5);
}

describe('staged scares (#491)', () => {
  it('the first one: out of sight and far off when put there, bursts near, fair, then a normal foe', () => {
    // In a wood: on open ground the first one, 22 to 45 m in front, is never out of sight (#505).
    const world = wood(5, 0.5);
    for (const seed of ['first-a', 'first-b', 'first-c']) {
      // Only the first one: passed out of the picture, it may be put ahead again (#505).
      const w = walk({ seed, world, only: ['scare.first-one'] });
      let where: { x: number; z: number } | null = null;
      for (let i = 0; i < 240 * TPS; i++) {
        w.step();
        const s = first(w.events, 'SCARE_STARTED');
        if (s && !where) {
          const p = w.at(s.e.entityId);
          where = { x: p.x, z: p.z };
          // Not seen, and not near, the tick it is put there.
          expect(w.sim.observedBy(s.e.entityId)).toEqual([]);
          expect(Math.hypot(p.x, p.z - w.z())).toBeGreaterThanOrEqual(NEAREST);
        }
        const b = first(w.events, 'SCARE_BURST');
        if (b && after(w.events, 'ATTACK_STARTED', b.e.entityId, b.at)) break;
      }
      const s = first(w.events, 'SCARE_STARTED');
      expect(s?.e.scareId).toBe('scare.first-one');
      // Not before the calm.
      expect(s!.at).toBeGreaterThanOrEqual(CALM_SECONDS * TPS);
      const burst = first(w.events, 'SCARE_BURST');
      expect(burst).toBeDefined();
      const eid = burst!.e.entityId;
      // Near (its 18 m, #505), or once they have looked at it a while without coming on (#505).
      const looked = w.seenAt.has(eid) && burst!.at - w.seenAt.get(eid)! >= LOOKED_AT_SECONDS * TPS;
      if (!looked) expect((burst!.e as Burst).distance).toBeLessThanOrEqual(18.5);
      // It screamed as it ran.
      const put = [...w.events]
        .reverse()
        .find((x) => x.e.type === 'SCARE_STARTED' && x.e.entityId === eid && x.at <= burst!.at)!;
      const rush = after(w.events, 'RUSH_STARTED', eid, put.at);
      expect(rush).toBeDefined();
      inPictureBeforeSettingOff(w, eid, rush!.at);
      // A normal foe: it came at them and swung.
      const blow = after(w.events, 'ATTACK_STARTED', eid, burst!.at);
      expect(blow).toBeDefined();
      const warned = Math.min(w.seenAt.get(eid) ?? Infinity, rush!.at);
      expect((blow!.at - warned) / TPS).toBeGreaterThanOrEqual(FAIR_DAY);
    }
  });

  it('the first one never sets off out of the picture: looking aside as they walk, only once seen there', () => {
    // #505: a blow from outside the picture is unfair, not frightening. They look 70 degrees to
    // the side of the way they walk: it is put in their picture, they pass it (it never comes
    // near enough in it), it is put ahead again; if ever it sets off, it was in their picture.
    const world = wood(5, 0.5);
    let put = 0;
    for (const seed of ['aside-a', 'aside-b', 'aside-c']) {
      const w = walk({ seed, world, only: ['scare.first-one'] });
      for (let i = 0; i < 360 * TPS; i++) {
        w.step(WALK, (70 * Math.PI) / 180);
        const r = w.events.find((x) => x.e.type === 'RUSH_STARTED');
        if (r) break;
      }
      put += w.events.filter((x) => x.e.type === 'SCARE_STARTED').length;
      const r = w.events.find((x) => x.e.type === 'RUSH_STARTED');
      if (r) inPictureBeforeSettingOff(w, (r.e as { entityId: number }).entityId, r.at);
    }
    // Passed out of the picture, it was put ahead again, not left to come from the side.
    expect(put).toBeGreaterThan(3);
  });

  it('from behind the trunk: bursts 5 to 7 m off, to the side, and never strikes sooner than fair', () => {
    const world = grove(8, 4, 0.6);
    for (const night of [false, true])
      for (const seed of ['trunk-a', 'trunk-b', 'trunk-c']) {
        const w = walk({ seed, world, metOne: true, night, only: ['scare.behind-trunk'] });
        for (let i = 0; i < 240 * TPS; i++) {
          w.step();
          const s = first(w.events, 'SCARE_STARTED');
          if (s && first(w.events, 'ATTACK_STARTED', s.e.entityId)) break;
        }
        const s = first(w.events, 'SCARE_STARTED');
        expect(s?.e.scareId, `${seed} ${night ? 'night' : 'day'}`).toBe('scare.behind-trunk');
        const eid = (s!.e as Started).entityId;
        const burst = first(w.events, 'SCARE_BURST', eid);
        expect(burst).toBeDefined();
        // Out of their sight behind its trunk until it screams and bursts out.
        expect(w.seenAt.get(eid) ?? Infinity).toBeGreaterThanOrEqual(
          first(w.events, 'RUSH_STARTED', eid)!.at,
        );
        const d = (burst!.e as Burst).distance;
        expect(d).toBeGreaterThanOrEqual(NEAREST);
        expect(d).toBeLessThanOrEqual(7);
        const blow = first(w.events, 'ATTACK_STARTED', eid);
        expect(blow).toBeDefined();
        const rush = first(w.events, 'RUSH_STARTED', eid);
        expect(rush).toBeDefined();
        const warned = Math.min(w.seenAt.get(eid) ?? Infinity, rush!.at);
        expect((blow!.at - warned) / TPS).toBeGreaterThanOrEqual(night ? FAIR_NIGHT : FAIR_DAY);
      }
  });

  it('behind a rock or a prop, by its size: high and wide enough hides one, a low or narrow one never', () => {
    // #505: not only trunks. Anything at least 1.3 m high and 0.8 m wide from every side is a candidate.
    const hides = (world: StaticWorldData) => {
      const w = walk({ seed: 'rock', world, metOne: true, only: ['scare.behind-trunk'] });
      for (let i = 0; i < 240 * TPS; i++) {
        w.step();
        if (first(w.events, 'SCARE_BURST')) break;
      }
      const s = first(w.events, 'SCARE_STARTED');
      if (!s) return false;
      const eid = (s.e as Started).entityId;
      // Out of their sight behind its rock until it bursts out.
      expect(w.seenAt.get(eid) ?? Infinity).toBeGreaterThanOrEqual(
        first(w.events, 'RUSH_STARTED', eid)?.at ?? Infinity,
      );
      return first(w.events, 'SCARE_BURST', eid) !== undefined;
    };
    expect(hides(rocks(8, 4, 1.4, 2.1))).toBe(true);
    // Big enough by size, but a standing Hollowed's head shows over 1.6 m: the sight check decides.
    expect(hides(rocks(8, 4, 1.4, 1.6))).toBe(false);
    expect(hides(rocks(8, 4, 1.4, 1.0))).toBe(false);
    expect(hides(rocks(8, 4, 0.6, 2.1))).toBe(false);
  });

  it('never behind a trunk too thin to hide it', () => {
    // A 0.45 m trunk shows a grown body's edges to the camera behind them: none is used.
    const w = walk({
      seed: 'thin',
      world: grove(5, 3.5, 0.45),
      metOne: true,
      only: ['scare.behind-trunk'],
    });
    for (let i = 0; i < 200 * TPS; i++) w.step();
    expect(first(w.events, 'SCARE_STARTED')).toBeUndefined();
  });

  it('behind you: 8 to 10 m behind them, unseen, it screams and runs at them, and strikes fair', () => {
    for (const night of [false, true])
      for (const seed of ['behind-a', 'behind-b', 'behind-c']) {
        const w = walk({ seed, metOne: true, night, only: ['scare.behind-you'] });
        let put: { x: number; z: number; walker: number } | null = null;
        for (let i = 0; i < 240 * TPS; i++) {
          w.step();
          const s = first(w.events, 'SCARE_STARTED');
          if (s && !put) {
            const p = w.at(s.e.entityId);
            put = { x: p.x, z: p.z, walker: w.z() };
            expect(w.sim.observedBy(s.e.entityId)).toEqual([]);
          }
          if (s && first(w.events, 'ATTACK_STARTED', s.e.entityId)) break;
        }
        const label = `${seed} ${night ? 'night' : 'day'}`;
        const s = first(w.events, 'SCARE_STARTED');
        expect(s?.e.scareId, label).toBe('scare.behind-you');
        // Behind them (they walk towards -z), 8 to 10 m back, up to 3 m to a side.
        const back = put!.z - put!.walker;
        expect(back, label).toBeGreaterThanOrEqual(8 - 0.1);
        expect(back, label).toBeLessThanOrEqual(10 + 0.1);
        expect(Math.abs(put!.x), label).toBeLessThanOrEqual(3 + 0.01);
        const eid = s!.e.entityId;
        expect(first(w.events, 'SCARE_BURST', eid), label).toBeDefined();
        const rush = first(w.events, 'RUSH_STARTED', eid);
        const blow = first(w.events, 'ATTACK_STARTED', eid);
        expect(rush, label).toBeDefined();
        expect(blow, label).toBeDefined();
        // Heard before it is seen (its scream, from behind them), and its first blow no sooner
        // than 1.2 s after that, by night too (#505).
        expect(rush!.at, label).toBeLessThanOrEqual(w.seenAt.get(eid) ?? Infinity);
        expect((blow!.at - rush!.at) / TPS, label).toBeGreaterThanOrEqual(1.2);
      }
  });

  it('in the beam: only at night, off to one side; when they turn their light on it, it runs, fair', () => {
    // Never by day.
    const day = walk({ seed: 'beam-day', metOne: true, only: ['scare.in-the-beam'] });
    for (let i = 0; i < 200 * TPS; i++) day.step();
    expect(first(day.events, 'SCARE_STARTED')).toBeUndefined();
    for (const seed of ['beam-a', 'beam-b', 'beam-c']) {
      // Night from 140 s: the first may come from 150 s (a test night is 240 s long).
      const w = walk({
        seed,
        metOne: true,
        nightAt: 140,
        only: ['scare.in-the-beam'],
      });
      // They walk on; once it is put there they stop and turn (30° a second) their light towards it.
      let yaw = 0;
      let turnFrom: number | null = null;
      for (let i = 0; i < 360 * TPS; i++) {
        const s = first(w.events, 'SCARE_STARTED');
        if (s && turnFrom === null) turnFrom = w.sim.tick;
        if (s && turnFrom !== null && w.sim.tick >= turnFrom) {
          const p = w.at(s.e.entityId);
          const want = Math.atan2(-p.x, -(p.z - w.z()));
          const d = Math.atan2(Math.sin(want - yaw), Math.cos(want - yaw));
          yaw += Math.sign(d) * Math.min(Math.abs(d), Math.PI / 6 / TPS);
          w.step(0, yaw);
        } else w.step();
        if (s && first(w.events, 'ATTACK_STARTED', s.e.entityId)) break;
      }
      const s = first(w.events, 'SCARE_STARTED');
      expect(s?.e.scareId, seed).toBe('scare.in-the-beam');
      const eid = s!.e.entityId;
      const burst = first(w.events, 'SCARE_BURST', eid);
      expect(burst, seed).toBeDefined();
      // Set off by the light, not by their coming near (7 m), nor by a long look.
      expect((burst!.e as Burst).distance, seed).toBeGreaterThan(7);
      expect(burst!.at - (w.seenAt.get(eid) ?? burst!.at), seed).toBeLessThan(
        LOOKED_AT_SECONDS * TPS,
      );
      const rush = first(w.events, 'RUSH_STARTED', eid);
      const blow = first(w.events, 'ATTACK_STARTED', eid);
      expect(blow, seed).toBeDefined();
      const warned = Math.min(w.seenAt.get(eid) ?? Infinity, rush!.at);
      expect((blow!.at - warned) / TPS, seed).toBeGreaterThanOrEqual(FAIR_NIGHT);
    }
  });
});
