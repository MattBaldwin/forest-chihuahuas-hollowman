import { EnemyType, loadGameContent, MarkRulesType } from '@fch/content';
import { INPUT_BUTTON, SERVER_TICK_HZ, type SimEvent } from '@fch/protocol';
import { describe, expect, it } from 'vitest';
import { FLAT_GROUND } from '../src/physics/static-world';
import { createSim } from '../src/sim';
import { startStateForScenario, type GameStartState } from '../src/start/start-state';

/*
 * A night's pack against a player who fights like a person (#486's acceptance): a pause of 0.6 s
 * before the first swing once within reach, 0.4 s after each attack, every fourth swing wide of
 * the mark, no dodging; always at the nearest. With fists, with the stick, and with the stick and
 * the dog by the fire (from scratch, night two). Over 10 seeds: how long, how much health lost,
 * how often put down. The pack is the content's (`mark-rules` `waves.packs`), of its size.
 *
 * Her flashlight is off: Rattlers keep out of light (AVOID), so with the beam on them they hang
 * back at its edge and the fight does not come (with it on, most seeds were still going at 90 s,
 * a few percent of her health lost). Whether the beam should hold them off so is open (#486).
 */

const CONTENT = loadGameContent();
const PACKS = CONTENT.all(MarkRulesType)[0]!.waves.packs!;
const KIND = PACKS.kinds[0]!;
const ticks = (seconds: number) => Math.round(seconds * SERVER_TICK_HZ);
const SEEDS = 10;
const LIMIT = 90;

type Kit = 'fists' | 'stick' | 'stick and the dog' | 'stick and the light';

function fight(kit: Kit, n: number) {
  const lightOn = kit === 'stick and the light';
  const base = startStateForScenario(CONTENT, 'start-scenario.scratch', 'a', {
    crew: kit === 'stick and the dog',
  })!;
  const me0 = base.players!.a!;
  const start: GameStartState = {
    ...base,
    day: 2,
    phase: 'NIGHT',
    players: { a: { ...me0, equipped: kit === 'fists' ? [] : ['item.stick'] } },
  };
  const sim = createSim({
    seed: `rattler-fight-${n}`,
    mode: 'MULTIPLAYER',
    content: CONTENT,
    staticWorld: FLAT_GROUND,
    start,
    crewInWorld: kit === 'stick and the dog',
  });
  sim.addPlayer('a', { displayName: 'A' });
  const m0 = sim.getPlayerMotion('a')!;
  sim.setPlayerMotion('a', { ...m0, x: 60, z: 10, yaw: 0, vx: 0, vy: 0, vz: 0 });
  let seq = 0;
  let downed = false;
  const step = (moveY: number, yaw: number, buttons: number) => {
    sim.applyInput('a', {
      seq: ++seq,
      tick: sim.tick + 1,
      moveX: 0,
      moveY,
      yaw,
      pitch: 0,
      buttons,
    });
    sim.tickOnce();
    return sim.events.drain() as SimEvent[];
  };
  for (let i = 0; i < ticks(3); i++) step(0, 0, 0);
  const me = sim.playerEntity('a')!;
  expect(sim.handleIntent('a', { type: 'TOGGLE_FLASHLIGHT', on: lightOn })).toEqual({ ok: true });
  const full = sim.getCombatant(me)!.health;
  // The pack comes out of the dark in front of her, together.
  // Night two's pack (the content's `early` size while it applies).
  const sized = KIND.early && 2 <= KIND.early.throughNight ? KIND.early.size : KIND.size;
  const size = sized.min + (n % (sized.max - sized.min + 1));
  const a = (n * 2 * Math.PI) / SEEDS;
  const at = { x: 60 + Math.sin(a) * 8, z: 10 - Math.cos(a) * 8 };
  const foes = Array.from({ length: size }, (_, k) =>
    sim.spawnEnemy(
      KIND.enemy,
      { x: at.x + Math.cos(k * 1.3) * 1.2, z: at.z + Math.sin(k * 1.3) * 1.2 },
      Math.atan2(-(60 - at.x), -(10 - at.z)),
    ),
  );
  const alive = () => foes.filter((x) => (sim.getCombatant(x)?.health ?? 0) > 0);
  const crew = new Set(sim.crewBodies().map((b) => b.eid));
  const done = { owner: 0, crew: 0 };
  /** Who each of the pack went for first (its first blow's target), and most winding up or biting at her at once. */
  const firstOn = new Map<number, number>();
  let mostAtOnce = 0;
  let reachSince = -1;
  let nextAt = -1;
  let swings = 0;
  let t = 0;
  for (; t < ticks(LIMIT) && alive().length > 0 && !downed; t++) {
    const snap = sim.snapshot().entities;
    const p = snap[me]?.transform;
    let near: { x: number; z: number } | null = null;
    let best = Infinity;
    for (const f of alive()) {
      const e = snap[f]?.transform;
      if (!p || !e) continue;
      const d = Math.hypot(e.x - p.x, e.z - p.z);
      if (d < best) {
        best = d;
        near = e;
      }
    }
    mostAtOnce = Math.max(
      mostAtOnce,
      alive().filter((f) => {
        const ai = sim.getAi(f);
        const phase = sim.getCombatant(f)?.phase;
        return ai?.target === me && (phase === 'WINDUP' || phase === 'ACTIVE');
      }).length,
    );
    let moveY = 0;
    let yaw = 0;
    let buttons = 0;
    if (p && near) {
      yaw = Math.atan2(-(near.x - p.x), -(near.z - p.z));
      if (best > 1.4) {
        moveY = 1;
        reachSince = -1;
      } else {
        if (reachSince < 0) reachSince = t;
        if (t - reachSince >= ticks(0.6) && t >= nextAt) {
          buttons = INPUT_BUTTON.ATTACK_LIGHT;
          if (++swings % 4 === 0) yaw += Math.PI / 2;
          nextAt = t + ticks(1);
        }
      }
    }
    for (const ev of step(moveY, yaw, buttons)) {
      if (ev.type === 'ATTACK_STARTED' && foes.includes(ev.entityId)) {
        const on = sim.getAi(ev.entityId)?.target ?? null;
        if (on !== null && !firstOn.has(ev.entityId)) firstOn.set(ev.entityId, on);
      }
      if (ev.type === 'ENTITY_DAMAGED' && foes.includes(ev.entityId) && ev.amount > 0) {
        if (ev.sourceId === me) done.owner += ev.amount;
        else if (ev.sourceId !== null && crew.has(ev.sourceId)) done.crew += ev.amount;
      }
      if (ev.type === 'ATTACK_STARTED' && ev.entityId === me)
        nextAt = t + ticks((ev.windupMs + ev.activeMs + ev.recoveryMs) / 1000 + 0.4);
      if (ev.type === 'PLAYER_DOWNED' && ev.entityId === me) downed = true;
    }
  }
  const health = sim.getCombatant(me)?.health ?? 0;
  const onHer = [...firstOn.values()].filter((x) => x === me).length;
  return {
    size,
    seconds: t / SERVER_TICK_HZ,
    won: alive().length === 0,
    downed,
    lost: downed ? 1 : (full - health) / full,
    crewShare: done.crew + done.owner > 0 ? done.crew / (done.crew + done.owner) : 0,
    onHer: firstOn.size > 0 ? onHer / firstOn.size : 1,
    mostAtOnce,
  };
}

const mean = (xs: number[]) => xs.reduce((s, x) => s + x, 0) / xs.length;

describe('a night’s pack against a player who fights like a person (#486)', () => {
  const table = new Map<Kit, ReturnType<typeof fight>[]>();
  const runs = (kit: Kit) => {
    if (!table.has(kit))
      table.set(
        kit,
        Array.from({ length: SEEDS }, (_, n) => fight(kit, n)),
      );
    if (process.env.RATTLER_FIGHT_TABLE)
      console.log(
        kit,
        JSON.stringify(
          table
            .get(kit)!
            .map((x) => [
              x.size,
              +x.seconds.toFixed(1),
              x.won ? 'W' : 'L',
              +x.lost.toFixed(2),
              +x.crewShare.toFixed(2),
              +x.onHer.toFixed(2),
              x.mostAtOnce,
            ]),
        ),
      );
    return table.get(kit)!;
  };

  it('with fists it is a real danger: most of her health or all of it', () => {
    const r = runs('fists');
    expect(mean(r.map((x) => x.lost))).toBeGreaterThan(0.5);
  });

  it('with the stick it is won every time, quickly, for a fair part of her health', () => {
    const r = runs('stick');
    expect(r.filter((x) => x.won).length).toBe(SEEDS);
    expect(mean(r.map((x) => x.seconds))).toBeLessThan(20);
    const lost = mean(r.map((x) => x.lost));
    expect(lost).toBeGreaterThan(0.15);
    expect(lost).toBeLessThan(0.6);
  });

  it('the beam is no safe ground: with it on she fights it out, much as without', () => {
    const r = runs('stick and the light');
    expect(r.filter((x) => x.won).length).toBe(SEEDS);
    const dark = mean(runs('stick').map((x) => x.lost));
    expect(Math.abs(mean(r.map((x) => x.lost)) - dark)).toBeLessThan(0.1);
  });

  it('at most two go at her at once; with one winding up or biting, the next waits (#372)', () => {
    for (const kit of ['fists', 'stick', 'stick and the dog', 'stick and the light'] as const)
      for (const x of runs(kit)) expect(x.mostAtOnce).toBeLessThanOrEqual(2);
  });

  it('with the dog beside her, at least half the pack goes for her, and she does most of it', () => {
    const r = runs('stick and the dog');
    for (const x of r) expect(x.onHer).toBeGreaterThanOrEqual(0.5);
    for (const x of r) expect(x.crewShare).toBeLessThanOrEqual(0.5);
    // She still feels it: not nothing lost on most nights.
    expect(r.filter((x) => x.lost > 0).length).toBeGreaterThanOrEqual(SEEDS / 2);
  });

  it('with the dog beside her it is no harder than alone', () => {
    const alone = runs('stick');
    const dog = runs('stick and the dog');
    expect(dog.filter((x) => x.won).length).toBeGreaterThanOrEqual(
      alone.filter((x) => x.won).length,
    );
    expect(mean(dog.map((x) => x.lost))).toBeLessThanOrEqual(mean(alone.map((x) => x.lost)) + 0.05);
  });
});

/*
 * Bare-handed, a pack is deadly (above); the way out is the firelight (#486). She is 15 m out
 * past the edge of the fire's safe ground when the pack comes out of the dark (10 m off, anywhere but between her and the
 * fire), and runs for the fire at once: she gets into its light, where they will not come, alive.
 */
function runForTheFire(n: number, fireSide = false) {
  const base = startStateForScenario(CONTENT, 'start-scenario.scratch', 'a', { crew: false })!;
  const me0 = base.players!.a!;
  const sim = createSim({
    seed: `rattler-run-${n}`,
    mode: 'MULTIPLAYER',
    content: CONTENT,
    staticWorld: FLAT_GROUND,
    start: { ...base, day: 2, phase: 'NIGHT', players: { a: { ...me0, equipped: [] } } },
    campfireOn: true,
  });
  sim.addPlayer('a', { displayName: 'A' });
  const fire = sim.campfire!.state();
  const out = (n / SEEDS) * 2 * Math.PI;
  const from = fire.radius + 15;
  const start = { x: fire.x + Math.sin(out) * from, z: fire.z + Math.cos(out) * from };
  const m0 = sim.getPlayerMotion('a')!;
  sim.setPlayerMotion('a', { ...m0, ...start, vx: 0, vy: 0, vz: 0 });
  const me = sim.playerEntity('a')!;
  let seq = 0;
  let downed = false;
  const step = (moveY: number, yaw: number, buttons: number) => {
    sim.applyInput('a', {
      seq: ++seq,
      tick: sim.tick + 1,
      moveX: 0,
      moveY,
      yaw,
      pitch: 0,
      buttons,
    });
    sim.tickOnce();
    for (const ev of sim.events.drain() as SimEvent[])
      if (ev.type === 'PLAYER_DOWNED' && ev.entityId === me) downed = true;
  };
  for (let i = 0; i < ticks(1); i++) step(0, 0, 0);
  // From anywhere but the fire's side of her: 10 m off, 60° to 300° round from the fire.
  // (`out` points from the fire to her.) Or, `fireSide`, between her and the fire: within 30° of
  // her way in.
  const spread = ((n * 7) % 10) / 10 - 0.5;
  const away = fireSide ? out + Math.PI + (spread * Math.PI) / 3 : out + (spread * Math.PI * 4) / 3;
  const at = { x: start.x + Math.sin(away) * 10, z: start.z + Math.cos(away) * 10 };
  const sized = KIND.early && 2 <= KIND.early.throughNight ? KIND.early.size : KIND.size;
  for (let k = 0; k < sized.min; k++)
    sim.spawnEnemy(
      KIND.enemy,
      { x: at.x + Math.cos(k * 2.1) * 1.2, z: at.z + Math.sin(k * 2.1) * 1.2 },
      Math.atan2(-(start.x - at.x), -(start.z - at.z)),
    );
  // Alerted and running, as a pack of the night comes (#486): she stands till every one of it is
  // after her and it has had its run-up, and only then turns for the fire.
  const foes = () =>
    Object.keys(sim.snapshot().entities)
      .map(Number)
      .filter((e) => sim.getAi(e)?.enemyId === KIND.enemy);
  const runUp = ticks(CONTENT.require(EnemyType, KIND.enemy).runUpMs / 1000);
  let after = -1;
  const face = Math.atan2(-(at.x - start.x), -(at.z - start.z));
  for (let i = 0; i < ticks(4) && !downed; i++) {
    const all = foes();
    if (after < 0 && all.length > 0 && all.every((e) => sim.getAi(e)!.target === me)) after = i;
    if (after >= 0 && i - after >= runUp) break;
    // She steps to and fro where she is, and is heard (their hearing is sharp).
    step(i % ticks(1) < ticks(0.5) ? 1 : -1, face, 0);
  }
  let t = 0;
  let safe = false;
  for (; t < ticks(20) && !downed && !safe; t++) {
    const p = sim.snapshot().entities[me]!.transform!;
    const yaw = Math.atan2(-(fire.x - p.x), -(fire.z - p.z));
    step(1, yaw, INPUT_BUTTON.SPRINT);
    // Inside the fire's safe ground: no creature that fears fire comes there.
    safe = Math.hypot(p.x - fire.x, p.z - fire.z) <= sim.campfire!.state().radius;
  }
  const c = sim.getCombatant(me);
  return {
    safe: safe && !downed,
    seconds: t / SERVER_TICK_HZ,
    lost: c ? 1 - c.health / c.healthMax : 1,
    alerted: after >= 0,
  };
}

describe('bare-handed, the way out is the fire (#486)', () => {
  it('running for the firelight as soon as the pack comes, she gets there alive 7 times in 10 or more', () => {
    const r = Array.from({ length: SEEDS }, (_, n) => runForTheFire(n));
    if (process.env.RATTLER_FIGHT_TABLE)
      console.log(
        'run',
        JSON.stringify(
          r.map((x) => [
            x.safe ? 'S' : 'D',
            +x.seconds.toFixed(1),
            +x.lost.toFixed(2),
            x.alerted ? 'A' : '-',
          ]),
        ),
      );
    for (const x of r) expect(x.alerted).toBe(true);
    expect(r.filter((x) => x.safe).length).toBeGreaterThanOrEqual(7);
  });

  it('with the pack between her and the fire, she gets through alive in most seeds, hurt', () => {
    const r = Array.from({ length: SEEDS }, (_, n) => runForTheFire(n, true));
    if (process.env.RATTLER_FIGHT_TABLE)
      console.log(
        'through',
        JSON.stringify(
          r.map((x) => [
            x.safe ? 'S' : 'D',
            +x.seconds.toFixed(1),
            +x.lost.toFixed(2),
            x.alerted ? 'A' : '-',
          ]),
        ),
      );
    for (const x of r) expect(x.alerted).toBe(true);
    expect(r.filter((x) => x.safe).length).toBeGreaterThanOrEqual(5);
  });
});
