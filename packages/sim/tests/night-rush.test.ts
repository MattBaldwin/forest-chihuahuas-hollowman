import { EnemyType, loadGameContent } from '@fch/content';
import type { SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND } from '../src/physics/static-world';
import { HUSH_HOLDS_BEYOND, HUSH_SECONDS } from '../src/ai/rush';
import { VOICE_SECONDS, VOICES } from '../src/ai/rush-voice';
import { createSim } from '../src/sim';

/**
 * Out of the light, they come (#482; owner, 2027-01-01: "when the player steps out of the
 * firelight then the monsters should rush at the player and it should feel frenetic and scary").
 * Round a burning fire the night's wave waits on his side of it, out past the edge, darting in
 * now and then; inside the light nobody is struck unless he strikes one of them first; the moment
 * he steps out, every one of them near runs at him at once.
 */

const CONTENT = loadGameContent();
const TPS = 20;
const HOLLOWED = CONTENT.require(EnemyType, 'enemy.hollowed');
const BODY = HOLLOWED.body.radius;
/** They have all come to the fire by now, seconds. */
const GATHERED = 40;

function night(fuelShare: number, seed = 'rush', crew = false) {
  const sim = createSim({
    seed,
    mode: 'MULTIPLAYER',
    content: CONTENT,
    staticWorld: FLAT_GROUND,
    campfireOn: true,
    nightWavesOn: true,
    enemySpawns: true,
    ...(crew
      ? { crewInWorld: true, start: { players: { ann: { crew: ['chihuahua.standard'] } } } }
      : {}),
    config: {
      light: { ambient: { DAY: 0, DUSK: 0, NIGHT: 0, DAWN: 0 } },
      combat: { playerHealthMax: 1e5 },
    },
  });
  sim.addPlayer('ann', { displayName: 'Ann' });
  const ann = sim.playerEntity('ann')!;
  for (let i = 0; i < 4; i++) sim.mark!.add(ann, 'LEFT_ALIVE', { enemyId: HOLLOWED.id });
  sim.skipToPhase('NIGHT');
  const fire = sim.campfire!;
  const camp = { x: fire.state().x, z: fire.state().z };
  let seq = 0;
  let struck = 0;
  /** The rushes' screams and hushes, with the tick each came on. */
  const heard: SimEvent[] = [];
  /** Where the player stands: a bearing from the fire, and metres past the edge of its light. */
  const stand = { bearing: Math.PI / 2, out: -6 };
  const edge = () => fire.zone()!.radius;
  const spot = () => {
    const r = edge() + stand.out;
    return { x: camp.x + Math.cos(stand.bearing) * r, z: camp.z + Math.sin(stand.bearing) * r };
  };
  const tick = () => {
    fire.setFuel(fuelShare * fire.state().fuelMax);
    const to = spot();
    const m = sim.getPlayerMotion('ann')!;
    sim.setPlayerMotion('ann', { ...m, x: to.x, z: to.z, vx: 0, vz: 0 });
    seq++;
    sim.applyInput('ann', {
      seq,
      tick: sim.tick + 1,
      moveX: 0,
      moveY: 0,
      yaw: 0,
      pitch: 0,
      buttons: 0,
    });
    sim.tickOnce();
    for (const e of sim.events.drain())
      if (e.type === 'ENTITY_DAMAGED' && e.entityId === ann) struck++;
      else if (
        e.type === 'RUSH_STARTED' ||
        e.type === 'RUSH_HUSHED' ||
        e.type === 'CREW_GROWLED' ||
        e.type === 'ATTACK_STARTED'
      )
        heard.push(e);
  };
  const members = () =>
    [...sim.waves!.members()].filter(
      (eid) => sim.getAi(eid)?.enemyId === HOLLOWED.id && sim.snapshot().entities[eid]?.transform,
    );
  const pos = (eid: number) => sim.snapshot().entities[eid]!.transform!;
  /** How far past the edge of the light `eid` stands, metres (its body counted). */
  const out = (eid: number) => {
    const p = pos(eid);
    return Math.hypot(p.x - camp.x, p.z - camp.z) - edge() - BODY;
  };
  return {
    sim,
    ann,
    camp,
    stand,
    spot,
    tick,
    members,
    pos,
    out,
    edge,
    run: (seconds: number, each?: () => void) => {
      for (let t = 0; t < seconds * TPS; t++) {
        tick();
        each?.();
      }
    },
    heard,
    get struck() {
      return struck;
    },
  };
}

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;

describe('the step out of the light (#482)', () => {
  it.each([1, 0.15])(
    'fuel %f: they wait at least 2 m past the edge, dart in to it now and then, and strike nobody inside',
    (share) => {
      const n = night(share);
      n.run(GATHERED);
      const before = n.struck;
      const gaps: number[] = [];
      n.run(30, () => {
        if (n.sim.tick % 4 !== 0) return;
        for (const eid of n.members()) if (n.out(eid) < 6) gaps.push(n.out(eid));
      });
      expect(gaps.length).toBeGreaterThan(50);
      expect(median(gaps)).toBeGreaterThan(1.5);
      expect(Math.min(...gaps)).toBeLessThan(0.8);
      expect(n.struck - before).toBe(0);
    },
  );

  // One night per case, so a slow machine runs each in time.
  it.each(['pip-a', 'pip-b', 'pip-c'])(
    'a rush out of the dark is at him, not at his dog nearer it, and on him till its first blow (%s)',
    (seed) => {
      const n = night(1, seed, true);
      n.run(GATHERED);
      const pip = n.sim.crewBodies()[0]!.eid;
      n.heard.length = 0;
      n.stand.out = 3;
      const before = n.struck;
      let onPip = 0;
      // Each rusher's first blow: from then on its usual choice of target holds again.
      const swung = new Set<number>();
      n.run(6, () => {
        for (const eid of n.members()) {
          const ai = n.sim.getAi(eid);
          if (ai?.state === 'ATTACK') swung.add(eid);
          const rushing = n.heard.some((e) => e.type === 'RUSH_STARTED' && e.entityId === eid);
          if (rushing && !swung.has(eid) && ai?.target === pip) onPip++;
        }
      });
      const screams = n.heard.filter((e) => e.type === 'RUSH_STARTED');
      expect(screams.length).toBeGreaterThan(0);
      for (const e of screams) expect(e.type === 'RUSH_STARTED' && e.targetId).toBe(n.ann);
      // Until its first blow at him it does not turn to the dog.
      expect(onPip).toBe(0);
      expect(n.struck).toBeGreaterThan(before);
    },
  );

  it('the first one he sees run at him: on the first step-out the first to run comes from in front of him or his side', () => {
    let fronts = 0;
    let tried = 0;
    for (const [seed, bearing] of [
      ['front-a', -Math.PI / 2],
      ['front-b', -Math.PI / 2],
      ['front-c', -Math.PI / 3],
      ['front-d', -(2 * Math.PI) / 3],
    ] as const) {
      const n = night(1, seed);
      n.stand.bearing = bearing;
      n.run(GATHERED);
      n.heard.length = 0;
      n.stand.out = 3;
      // Was any of them in front of him (yaw 0 looks along -Z) as he stepped out?
      const me = n.spot();
      const inFront = (eid: number, at?: { x: number; z: number }) => {
        const p = at ?? n.pos(eid);
        const a = Math.atan2(-(p.x - me.x), -(p.z - me.z));
        return Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) <= Math.PI / 2;
      };
      const front = n.members().some((eid) => inFront(eid));
      n.run(3);
      const first = n.heard.find((e) => e.type === 'RUSH_STARTED');
      if (!front || !first || first.type !== 'RUSH_STARTED') continue;
      tried++;
      // One already on him (within 2 m) is no run he could see coming either way.
      const onHim = Math.hypot(first.position.x - me.x, first.position.z - me.z) <= 2;
      if (onHim || inFront(first.entityId, first.position)) fronts++;
    }
    expect(tried).toBeGreaterThanOrEqual(2);
    expect(fronts).toBe(tried);
  });

  it('back in the light, it follows him to the edge and stays in his sight, pacing, for 5 s', () => {
    const n = night(1, 'home');
    // On the side of the fire where he looks out (yaw 0 faces -Z), as one who has turned round in
    // the light to look for what came after him.
    n.stand.bearing = -Math.PI / 2;
    n.run(GATHERED);
    n.stand.out = 4;
    let rusher: number | null = null;
    n.run(4, () => {
      rusher ??= n.members().find((eid) => n.sim.getAi(eid)?.target === n.ann) ?? null;
    });
    expect(rusher).not.toBeNull();
    n.stand.out = -3;
    n.run(1.5);
    const struck = n.struck;
    const near: number[] = [];
    const out: number[] = [];
    const moved: number[] = [];
    let last = n.pos(rusher!);
    n.run(5, () => {
      const p = n.pos(rusher!);
      const me = n.spot();
      near.push(Math.hypot(p.x - me.x, p.z - me.z));
      out.push(n.out(rusher!));
      moved.push(Math.hypot(p.x - last.x, p.z - last.z));
      last = p;
    });
    // Near him: in sight of him by the light, never in it, and never struck.
    expect(Math.max(...near)).toBeLessThan(9);
    expect(Math.min(...out)).toBeGreaterThan(-0.5);
    expect(n.struck).toBe(struck);
    // Pacing, not standing: it moves most of the time.
    expect(moved.filter((m) => m > 0.01).length).toBeGreaterThan(moved.length * 0.6);
  });

  it('the wave keeps to his side of the fire, from both sides of him, and goes round with him', () => {
    const n = night(1);
    n.stand.out = -3;
    for (const bearing of [Math.PI / 2, -Math.PI / 2]) {
      n.stand.bearing = bearing;
      n.run(GATHERED);
      const near: boolean[] = [];
      const sides = new Set<number>();
      n.run(20, () => {
        if (n.sim.tick % 4 !== 0) return;
        const me = n.spot();
        for (const eid of n.members()) {
          const p = n.pos(eid);
          near.push(Math.hypot(p.x - me.x, p.z - me.z) <= 15);
          const a = Math.atan2(p.z - n.camp.z, p.x - n.camp.x) - bearing;
          const off = Math.atan2(Math.sin(a), Math.cos(a));
          if (Math.abs(off) > 0.15) sides.add(Math.sign(off));
        }
      });
      expect(near.filter(Boolean).length / near.length, `bearing ${bearing}`).toBeGreaterThan(0.75);
      expect(sides.size, `bearing ${bearing}`).toBe(2);
    }
  });

  it.each([1, 0.15])(
    'fuel %f: out of the light, every one of them near runs at him at once, and reaches him',
    (share) => {
      const n = night(share);
      n.stand.out = -1;
      n.run(GATHERED);
      n.stand.out = 3;
      const before = n.struck;
      const stepped = n.sim.tick;
      n.heard.length = 0;
      // Who was further than HUSH_HOLDS_BEYOND from him as he stepped out: they wait for the hush.
      const far = new Set(
        n.members().filter((eid) => {
          const p = n.pos(eid);
          const me = n.spot();
          return Math.hypot(p.x - me.x, p.z - me.z) > HUSH_HOLDS_BEYOND;
        }),
      );
      const near = n.members().filter((eid) => {
        const p = n.pos(eid);
        const me = n.spot();
        return Math.hypot(p.x - me.x, p.z - me.z) <= HOLLOWED.ai.rushOutOfLight;
      });
      expect(near.length).toBeGreaterThan(1);
      let allAfter: number | null = null;
      let firstHit: number | null = null;
      for (let t = 1; t <= 6 * TPS; t++) {
        n.tick();
        const after = near.every((eid) => {
          const ai = n.sim.getAi(eid)!;
          return (ai.state === 'CHASE' || ai.state === 'ATTACK') && ai.target === n.ann;
        });
        if (after && allAfter === null) allAfter = t / TPS;
        if (n.struck > before && firstHit === null) firstHit = t / TPS;
      }
      // The first step-out is staged: the forest falls quiet for a moment, then they all run
      // (#482, the supervisor: the hush came after the first cut, hence HUSH_SECONDS here).
      const hush = n.heard.filter((e) => e.type === 'RUSH_HUSHED' && e.entityId === n.ann);
      expect(hush.length).toBe(1);
      expect(allAfter).not.toBeNull();
      expect(allAfter!).toBeGreaterThanOrEqual(HUSH_SECONDS);
      expect(allAfter!).toBeLessThan(HUSH_SECONDS + 0.5);
      expect(firstHit).not.toBeNull();
      // They scream as they go: one leads, the rest answer, never more than three at once; and
      // nobody is struck within a second of the first scream.
      const screams = n.heard.filter(
        (e): e is Extract<SimEvent, { type: 'RUSH_STARTED' }> => e.type === 'RUSH_STARTED',
      );
      expect(screams.length).toBeGreaterThan(0);
      expect(screams[0]!.answer).toBe(false);
      expect(screams[0]!.enemyId).toBe(HOLLOWED.id);
      for (const e of screams) {
        const sounding = screams.filter(
          (o) => o.tick <= e.tick && e.tick - o.tick < VOICE_SECONDS * TPS,
        );
        expect(sounding.length).toBeLessThanOrEqual(VOICES);
      }
      expect(new Set(screams.map((e) => e.entityId)).size).toBe(screams.length);
      for (const e of screams.filter((o) => far.has(o.entityId)))
        expect((e.tick - stepped) / TPS).toBeGreaterThanOrEqual(HUSH_SECONDS);
      // From the first scream (the run) to the first blow, four seconds at most (the goal was 2–4 s
      // from the step-out before the hush came in front of the run).
      // One already near him at the edge was in sight before he stepped out: a second at least
      // from the step-out itself.
      const fromRun = firstHit! - (screams[0]!.tick - stepped) / TPS;
      expect(firstHit!).toBeGreaterThanOrEqual(1);
      expect(fromRun).toBeLessThanOrEqual(4);
      // Back in the light and out again at once: no second hush, they come at once.
      n.stand.out = -3;
      n.run(3);
      n.stand.out = 3;
      n.heard.length = 0;
      // Hopping in and out of the light gains nothing: they come at once (the hush is once in
      // HUSH_AGAIN_SECONDS), and nobody waits.
      let again: number | null = null;
      for (let t = 1; t <= TPS && again === null; t++) {
        n.tick();
        const on = n.members().some((eid) => {
          const ai = n.sim.getAi(eid)!;
          return (ai.state === 'CHASE' || ai.state === 'ATTACK') && ai.target === n.ann;
        });
        if (on) again = t / TPS;
      }
      expect(n.heard.filter((e) => e.type === 'RUSH_HUSHED')).toEqual([]);
      expect(again).not.toBeNull();
      expect(again!).toBeLessThan(0.5);
    },
  );

  it.each([1, 0.15])(
    'fuel %f: in the hush, one already within 4 m of him does not hang frozen in his face',
    (share) => {
      const n = night(share, 'near-hush');
      n.stand.out = -0.3;
      n.run(GATHERED);
      // Beside the nearest of them, then a step out past it.
      const eid = n.members().sort((a, b) => n.out(a) - n.out(b))[0]!;
      const p = n.pos(eid);
      n.stand.bearing = Math.atan2(p.z - n.camp.z, p.x - n.camp.x);
      n.run(2);
      n.heard.length = 0;
      n.stand.out = n.out(eid) + 1.5;
      const me = n.spot();
      const q = n.pos(eid);
      expect(Math.hypot(q.x - me.x, q.z - me.z)).toBeLessThan(HUSH_HOLDS_BEYOND);
      let on: number | null = null;
      for (let t = 1; t <= TPS && on === null; t++) {
        n.tick();
        const ai = n.sim.getAi(eid)!;
        if ((ai.state === 'CHASE' || ai.state === 'ATTACK') && ai.target === n.ann) on = t / TPS;
      }
      expect(n.heard.some((e) => e.type === 'RUSH_HUSHED')).toBe(true);
      expect(on).not.toBeNull();
      expect(on!).toBeLessThan(HUSH_SECONDS);
    },
  );

  it.each([1, 0.15])(
    'fuel %f: whoever strikes one from inside the light is struck back for a moment; who does not, is not',
    (share) => {
      for (const strikes of [false, true]) {
        const n = night(share, `back-${strikes}`);
        n.stand.out = -0.3;
        n.run(GATHERED);
        // Beside the nearest of them, just inside the light.
        const eid = n.members().sort((a, b) => n.out(a) - n.out(b))[0]!;
        const p = n.pos(eid);
        n.stand.bearing = Math.atan2(p.z - n.camp.z, p.x - n.camp.x);
        n.run(2);
        const before = n.struck;
        if (strikes) {
          n.sim.events.emit({
            type: 'ENTITY_DAMAGED',
            tick: n.sim.tick,
            entityId: eid,
            sourceId: n.ann,
            amount: 1,
          } as never);
        }
        let hitAt: number | null = null;
        for (let t = 1; t <= 10 * TPS; t++) {
          n.tick();
          if (hitAt === null && n.struck > before) hitAt = t / TPS;
        }
        if (strikes) {
          expect(hitAt, `struck back`).not.toBeNull();
          expect(hitAt!).toBeLessThanOrEqual(3);
          // And only for that moment: after it, nobody in the light is struck.
          const after = n.struck;
          n.run(10);
          expect(n.struck - after).toBe(0);
        } else expect(n.struck - before).toBe(0);
      }
    },
  );

  it('the first blow of a step-out is a heavy one; later blows, and the others beside it, as always', () => {
    let opened = 0;
    let later = 0;
    let laterHeavy = 0;
    for (const seed of ['heavy-a', 'heavy-b', 'heavy-c', 'heavy-d']) {
      const n = night(1, seed);
      n.stand.bearing = -Math.PI / 2;
      n.run(GATHERED);
      n.heard.length = 0;
      n.stand.out = 3;
      n.run(6);
      const members = new Set(n.members());
      const blows = n.heard.filter((e) => e.type === 'ATTACK_STARTED' && members.has(e.entityId));
      if (blows.length === 0) continue;
      const [first, ...rest] = blows;
      expect(first!.type === 'ATTACK_STARTED' && first!.attack, seed).toBe('HEAVY');
      opened++;
      for (const e of rest)
        if (e.type === 'ATTACK_STARTED') {
          later++;
          if (e.attack === 'HEAVY') laterHeavy++;
        }
    }
    expect(opened).toBeGreaterThanOrEqual(3);
    // Later blows keep their own share of heavy ones (0.15): nowhere near all of them.
    if (later >= 4) expect(laterHeavy / later).toBeLessThan(0.6);
  });

  // One seed a case (they were one test, six nights long, which ran out of time under a full
  // run's load): the same checks, and the count over all six judged after them (below).
  const screamTally = { steps: 0, screamsSeen: 0 };
  it.each([
    ['scream-a', false],
    ['scream-b', false],
    ['scream-c', false],
    ['scream-d', true],
    ['scream-e', true],
    ['scream-f', true],
  ] as const)(
    'every step-out is led by a scream from the first to set off, and every scream runs at him at once (%s, crew %s)',
    (seed, crew) => {
      let steps = 0;
      let screamsSeen = 0;
      const n = night(1, seed, crew);
      n.stand.bearing = -Math.PI / 2;
      n.run(GATHERED);
      // Out and back three times, 4 s each way: the later step-outs come within each creature's
      // own 8 s between screams.
      for (let k = 0; k < 3; k++) {
        n.heard.length = 0;
        n.stand.out = 3;
        const members = n.members();
        const me = n.spot();
        const gap = (eid: number) => {
          const p = n.pos(eid);
          return Math.hypot(p.x - me.x, p.z - me.z);
        };
        /** Each creature's distance to him, tick by tick from the step-out. */
        const gaps = new Map(members.map((eid) => [eid, [gap(eid)]]));
        const start = n.sim.tick;
        /**
         * The first tick any of them went for him (after him, within its reach of him, and closing
         * or on him), and who. (One further off hunts him in silence, `hunt.ts`: it sets off at
         * the rush once within its reach.)
         */
        const reach = HOLLOWED.ai.rushOutOfLight;
        let wentAt: number | null = null;
        const went = new Set<number>();
        n.run(4, () => {
          for (const eid of members) gaps.get(eid)!.push(gap(eid));
          if (wentAt !== null) return;
          for (const eid of members) {
            const ai = n.sim.getAi(eid)!;
            const g = gaps.get(eid)!;
            const closing = g.length > 1 && g.at(-2)! - g.at(-1)! > 0.05;
            if (
              (ai.state === 'CHASE' || ai.state === 'ATTACK') &&
              ai.target === n.ann &&
              g.at(-1)! <= reach &&
              (closing || g.at(-1)! <= 2.5)
            )
              went.add(eid);
          }
          if (went.size > 0) wentAt = n.sim.tick - start;
        });
        const at = (e: SimEvent) => e.tick - start;
        const screams = n.heard.filter(
          (e): e is Extract<SimEvent, { type: 'RUSH_STARTED' }> =>
            e.type === 'RUSH_STARTED' && gaps.has(e.entityId),
        );
        // Who set off first: the first of them to close 1 m on him within half a second, from
        // within its reach of him.
        let first: { eid: number; t: number } | null = null;
        for (const [eid, g] of gaps)
          for (let t = 0; t + TPS / 2 < g.length; t++)
            if (g[t]! <= reach && g[t]! - g[t + TPS / 2]! >= 1) {
              if (!first || t < first.t) first = { eid, t };
              break;
            }
        // (None to set off: they are on him at once, at the step-out itself.)
        steps++;
        const lead = screams.find((e) => !e.answer);
        expect(lead, `${seed} step-out ${k}: a leading scream`).toBeDefined();
        expect(at(lead!), `${seed} step-out ${k}: as the first sets off`).toBeLessThanOrEqual(
          (first?.t ?? 0) + TPS / 2,
        );
        // And it is the one that went for him first.
        expect(
          went.has(lead!.entityId),
          `${seed} step-out ${k}: led by ${lead!.entityId}, first went ${[...went]} at ${wentAt}`,
        ).toBe(true);
        // A scream is always followed at once by running at him (or it is on him already). Judged
        // where half a second after it is seen here: one hunting him from far off (`hunt.ts`) may
        // come within its reach at the very end of these 4 s (night-hunt.test.ts judges those).
        for (const e of screams) {
          const g = gaps.get(e.entityId)!;
          if (at(e) + TPS / 2 >= g.length) continue;
          screamsSeen++;
          const t = at(e);
          const then = g[t]!;
          const soon = g[Math.min(t + TPS / 2, g.length - 1)]!;
          expect(
            then - soon >= 1 || soon <= 2.5,
            `${seed} step-out ${k}: ${e.entityId} screamed at ${then.toFixed(1)} m, then ${soon.toFixed(1)} m`,
          ).toBe(true);
        }
        n.stand.out = -3;
        n.run(4);
      }
      expect(steps).toBe(3);
      screamTally.steps += steps;
      screamTally.screamsSeen += screamsSeen;
    },
  );

  it('over those six nights, a scream judged for every step-out', () => {
    expect(screamTally.steps).toBe(18);
    expect(screamTally.screamsSeen).toBeGreaterThanOrEqual(screamTally.steps);
  });

  describe('his dog at night (#482): it keeps in the light with him', () => {
    const pip = (n: ReturnType<typeof night>) => n.sim.crewBodies()[0]!.eid;
    const fromFire = (n: ReturnType<typeof night>, eid: number) => {
      const p = n.pos(eid);
      return Math.hypot(p.x - n.camp.x, p.z - n.camp.z);
    };

    it('by the edge it stands guard between him and the nearest out there, growling, shifting about, and never goes out', () => {
      for (const seed of ['guard-a', 'guard-b']) {
        const n = night(1, seed, true);
        n.stand.bearing = -Math.PI / 2;
        n.stand.out = -2;
        n.run(GATHERED);
        const dog = pip(n);
        n.heard.length = 0;
        let outside = 0;
        let between = 0;
        let moved = 0;
        let last = n.pos(dog);
        let looks = 0;
        n.run(20, () => {
          if (n.sim.tick % 4 !== 0) return;
          looks++;
          if (fromFire(n, dog) >= n.edge()) outside++;
          const p = n.pos(dog);
          if (Math.hypot(p.x - last.x, p.z - last.z) > 0.02) moved++;
          last = p;
          const me = n.spot();
          const near = n
            .members()
            .filter((eid) => n.out(eid) > 0)
            .map((eid) => n.pos(eid))
            .sort(
              (a, b) => Math.hypot(a.x - me.x, a.z - me.z) - Math.hypot(b.x - me.x, b.z - me.z),
            )[0];
          if (
            near &&
            Math.hypot(near.x - p.x, near.z - p.z) < Math.hypot(near.x - me.x, near.z - me.z)
          )
            between++;
        });
        expect(outside).toBe(0);
        expect(n.heard.filter((e) => e.type === 'CREW_GROWLED').length).toBeGreaterThan(2);
        expect(between / looks).toBeGreaterThan(0.6);
        expect(moved / looks).toBeGreaterThan(0.4);
        expect(n.struck).toBe(0);
      }
    });

    it('when he steps out it is at his side within a second; when he is back in, it is back in the light within 2 s', () => {
      for (const seed of ['side-a', 'side-b', 'side-c']) {
        const n = night(1, seed, true);
        n.stand.bearing = -Math.PI / 2;
        n.stand.out = -1;
        n.run(GATHERED);
        const dog = pip(n);
        n.stand.out = 3;
        n.run(1);
        const me = n.spot();
        const d = n.pos(dog);
        expect(Math.hypot(d.x - me.x, d.z - me.z), seed).toBeLessThan(3);
        n.run(3);
        n.stand.out = -3;
        n.run(2);
        expect(fromFire(n, dog), seed).toBeLessThan(n.edge());
      }
    });
  });
});
