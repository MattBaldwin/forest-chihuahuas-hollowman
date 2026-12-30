/**
 * Node-side sim measurements (#156): the authority's tick time with a full room. What each client
 * receives on the wire is measured by `net-bench` (#159).
 *
 * The room: 10 players driven by the same scripted inputs as single player's bots, in the world
 * generated from single player's seed. With chihuahuas on, every player also starts with a full
 * crew (#458: 4 each, bible: max 4 per party), whose passives are in their stats.
 */
import { MAX_PARTY_SIZE, MAX_PLAYERS, SERVER_TICK_HZ } from '@fch/protocol';
import {
  ChihuahuaType,
  MarkRulesType,
  SessionPresetType,
  loadGameContent,
  sessionPresetFor,
  worldContent,
} from '@fch/content';
import { TickProfiler, createSim, initSim } from '@fch/sim';
import { generateWorld } from '@fch/worldgen';
import { botInput } from '../../../apps/client/src/scenes/test-bots';
import { SINGLE_PLAYER_SEED } from '../../../apps/client/src/net/single-player-seed';

export interface SimBenchResult {
  players: number;
  /** Wild chihuahua entities in the room when measuring ended. */
  chihuahuas: number;
  /** Chihuahuas in players' parties (#458): 4 each with chihuahuas on, else 0. */
  crew: number;
  /** Creatures in the room when measuring ended (#46: 0 unless spawning is switched on). */
  enemies: number;
  /** The night wave's enemies alive when measuring ended, and its live cap (#51: 0 when off). */
  wave: number;
  waveCap: number;
  warmupTicks: number;
  ticks: number;
  tickMs: { mean: number; p50: number; p95: number; max: number };
  systems: Record<string, number>;
  worldgenMs: number;
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;

export async function runSimBench(
  opts: {
    warmup?: number;
    ticks?: number;
    /**
     * Switch creature spawning on (#46), as test builds do, and start at night, when they come
     * nearest the camp. Warm-up then runs past the preset's quiet start, so they are out.
     */
    creatures?: boolean;
    /**
     * Switch wild chihuahua encounters on (#64), as test builds do: in a game started under way,
     * every player meets one at once.
     */
    chihuahuas?: boolean;
    /**
     * Switch the night's wave on (#51), with every player as marked as the wave's cap allows: a
     * full wave at its live cap, converging on camp, on top of everything else at night.
     */
    waves?: boolean;
  } = {},
): Promise<SimBenchResult> {
  const content = loadGameContent();
  const grace = sessionPresetFor(content.all(SessionPresetType), 'MULTIPLAYER', 'STANDARD')
    .enemySpawns.graceSeconds;
  const waves = content.all(MarkRulesType)[0]!.waves;
  // With the wave on, long enough for it to reach its live cap.
  const waveFill = opts.waves ? waves.liveCap * waves.spawnEverySeconds * 1.5 + 10 : 0;
  const warmupTicks =
    opts.warmup ??
    (opts.creatures ? Math.ceil(Math.max(grace + 20, waveFill) * SERVER_TICK_HZ) : 200);
  const ticks = opts.ticks ?? SERVER_TICK_HZ * 60;
  await initSim();
  const t0 = performance.now();
  const world = generateWorld({ seed: SINGLE_PLAYER_SEED, ...worldContent(content) });
  const worldgenMs = performance.now() - t0;
  const profiler = new TickProfiler(() => performance.now(), ticks);
  // A full crew each, of every type in turn, so every kind of passive is in play (#458).
  const types = content.all(ChihuahuaType).map((t) => t.id);
  const crews = Object.fromEntries(
    Array.from({ length: MAX_PLAYERS }, (_, p) => [
      `p${p}`,
      {
        crew: Array.from({ length: MAX_PARTY_SIZE }, (_, i) => types[(p * 4 + i) % types.length]!),
      },
    ]),
  );
  const sim = createSim({
    seed: SINGLE_PLAYER_SEED,
    mode: 'MULTIPLAYER',
    world,
    content,
    profiler,
    ...(opts.creatures ? { enemySpawns: true } : {}),
    start: {
      ...(opts.creatures ? { phase: 'NIGHT' as const } : {}),
      ...(opts.chihuahuas ? { players: crews } : {}),
    },
    ...(opts.chihuahuas ? { chihuahuaEncounters: true } : {}),
    ...(opts.waves ? { nightWavesOn: true } : {}),
  });
  const players = MAX_PLAYERS;
  for (let p = 0; p < players; p++) sim.addPlayer(`p${p}`, { displayName: `P${p}` });
  let crew = 0;
  for (let p = 0; p < players; p++) crew += sim.getParty(`p${p}`).members.length;
  if (opts.waves && sim.mark) {
    // A hard day for everyone, against every kind: more than the wave's cap needs.
    const kinds = ['enemy.hollowed', 'enemy.rattler', 'enemy.needle-crow', 'enemy.snot-meat'];
    for (let p = 0; p < players; p++) {
      const eid = sim.playerEntity(`p${p}`)!;
      for (let i = 0; i < 20; i++) {
        sim.mark.add(eid, 'LEFT_ALIVE', { enemyId: kinds[(p + i) % kinds.length]! });
      }
    }
  }
  const run = (n: number) => {
    for (let i = 0; i < n; i++) {
      const tick = sim.tick + 1;
      for (let p = 0; p < players; p++) sim.applyInput(`p${p}`, botInput(p + 1, tick, tick));
      sim.tickOnce();
      sim.events.drain();
    }
  };
  run(warmupTicks);
  profiler.reset();
  // Measure each tick (raw values too, for the percentiles).
  run(ticks);
  const s = profiler.summary();
  // The AI drives wild chihuahuas too: count them apart.
  const chihuahuas = Object.keys(sim.snapshot().entities).filter(
    (eid) => sim.wildChihuahua(Number(eid)) !== undefined,
  ).length;
  const enemies = sim.aiCost().enemies - chihuahuas;
  const wave = sim.waves
    ? sim.waves.members().filter((eid) => sim.getAi(eid) !== undefined).length
    : 0;
  sim.dispose();
  return {
    players,
    chihuahuas,
    crew,
    enemies,
    wave,
    waveCap: opts.waves ? waves.liveCap : 0,
    warmupTicks,
    ticks: s.ticks,
    tickMs: { mean: r3(s.mean), p50: r3(s.p50), p95: r3(s.p95), max: r3(s.max) },
    systems: Object.fromEntries(s.systems.map((x) => [x.name, r3(x.mean)])),
    worldgenMs: Math.round(worldgenMs),
  };
}
