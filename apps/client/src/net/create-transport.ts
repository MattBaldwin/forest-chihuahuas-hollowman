import {
  TICK_MS,
  normalizeDisplayName,
  sanitizeAppearance,
  type Appearance,
  type Phase,
} from '@fch/protocol';
import { PLAYABLE_BUILD, PLAYABLE_CHIHUAHUAS, playableStart } from './playable-build';
import { appearancePresets, DeathRulesType } from '@fch/content';
import { gameContent } from '../content';
import { DEBUG_HANDLES } from '../debug';
import { INITIAL_SEARCH } from '../router';
import { INTERPOLATION_DELAY_MS } from './entity-mirror';
import { parseNetworkConditions, SimulatedNetworkTransport } from './network-simulator';
import { trialStamp } from '../scenes/look-trial/flag';
import { SINGLE_PLAYER_SEED } from './single-player-seed';
import {
  TEST_KIT,
  starterKit,
  wantsStarterKit,
  wantsTestPhase,
  wantsTestFireFuel,
  wantsTestLootSeed,
  wantsTestSpawn,
  wantsCampfire,
  wantsNightWaves,
  wantsPacks,
  wantsScares,
  wantsChihuahuas,
  wantsCreatures,
  wantsTestStart,
} from './starter-kit';
import { soloBots } from './solo-bots';
import {
  duelistOptions,
  sparDeathRules,
  sparDistance,
  sparDownRules,
  sparTeam,
  sparDownsYou,
  sparFights,
  sparFlat,
  sparFoe,
  sparOthers,
  sparHeight,
  sparTargetHealth,
  wantsSparring,
} from './sparring';
import { wantsCrewInWorld } from './crew-on';
import type { ResumeTicket } from './resume-ticket';
import type { GameTransport } from './transport';

/** What the GAME scene was asked to start (scene params). */
export type GameLaunch =
  | {
      mode: 'SINGLE_PLAYER';
      scenario?: string;
      creatures?: true;
      chihuahuas?: true;
      /** A crew in the world (#465: the playable build's unless `?crew=off`). */
      crew?: true;
      campfire?: true;
      nightWaves?: true;
      scares?: true;
    }
  | { mode: 'MULTIPLAYER'; host: true }
  | { mode: 'MULTIPLAYER'; host: false; code: string }
  | { mode: 'MULTIPLAYER'; resume: ResumeTicket };

function isResumeTicket(value: unknown): value is ResumeTicket {
  const v = value as Partial<ResumeTicket> | null;
  return typeof v?.token === 'string' && typeof v.code === 'string';
}

/** Read launch params passed to the GAME scene; anything unrecognized is single player. */
export function parseGameLaunch(
  params: Readonly<Record<string, unknown>>,
  search = INITIAL_SEARCH,
  testKit = TEST_KIT,
): GameLaunch {
  if (params.mode !== 'MULTIPLAYER') {
    // A test start (#306): test-kit builds only, and single player only.
    // Or one of the playable build's own starts, from its menu (#393, owner order #308).
    const scenario = wantsTestStart(params, search, testKit) ?? playableStart(params);
    // Creatures on (#46): test-kit builds only, like a test start.
    const creatures = PLAYABLE_BUILD || wantsCreatures(params, search, testKit);
    // Wild chihuahua encounters on (#64): the same.
    const chihuahuas = PLAYABLE_CHIHUAHUAS || wantsChihuahuas(params, search, testKit);
    // A crew in the world (#465): the playable build's unless `?crew=off`; a test kit's on `?crew=on`.
    const crew = wantsCrewInWorld(search, testKit);
    // The simulated camp fire (#52): the same.
    const campfire = PLAYABLE_BUILD || wantsCampfire(search, testKit);
    // Mark and the night's wave (#51): the same, but the playable build's is off on `?nightwaves=off`.
    const nightWaves = wantsNightWaves(search, testKit, PLAYABLE_BUILD);
    // Staged scares (#491, rough cut): `?scares=on`.
    const scares = wantsScares(search, testKit, PLAYABLE_BUILD);
    return {
      mode: 'SINGLE_PLAYER',
      ...(scenario ? { scenario } : {}),
      ...(creatures ? { creatures: true as const } : {}),
      ...(chihuahuas ? { chihuahuas: true as const } : {}),
      ...(crew ? { crew: true as const } : {}),
      ...(campfire ? { campfire: true as const } : {}),
      ...(nightWaves ? { nightWaves: true as const } : {}),
      ...(scares ? { scares: true as const } : {}),
    };
  }
  if (isResumeTicket(params.resume)) return { mode: 'MULTIPLAYER', resume: params.resume };
  if (typeof params.code === 'string')
    return { mode: 'MULTIPLAYER', host: false, code: params.code };
  return { mode: 'MULTIPLAYER', host: true };
}

type PageLocation = Pick<Location, 'protocol' | 'hostname' | 'origin'>;
const FALLBACK_PAGE: PageLocation = {
  protocol: 'http:',
  hostname: 'localhost',
  origin: 'http://localhost',
};

/**
 * Path under the page's origin where a deployed build reaches the game server. Caddy proxies it
 * to the server container (`infra/caddy/Caddyfile`), so client and server share one origin.
 */
export const SAME_ORIGIN_SERVER_PATH = '/ws';

/**
 * Game server base URL (it may include a path, such as `https://host/ws`):
 * - `VITE_SERVER_URL` when the build sets it;
 * - else, in a production build, the page's own origin plus `/ws` (the deployed setup);
 * - else, in dev, port 2567 on the page's host.
 */
export function serverUrl(
  env: { VITE_SERVER_URL?: string; DEV?: boolean } = import.meta.env,
  page: PageLocation = globalThis.location ?? FALLBACK_PAGE,
): string {
  const configured = env.VITE_SERVER_URL?.trim();
  if (configured) return configured.replace(/\/+$/, '');
  if (!env.DEV) return `${page.origin}${SAME_ORIGIN_SERVER_PATH}`;
  return `${page.protocol}//${page.hostname}:2567`;
}

/** Who the local player is: what others see. */
export interface PlayerProfile {
  displayName: string;
  appearance: Appearance;
}

/** The player profile carried in scene params (`displayName`, `appearance`), cleaned. */
export function playerProfile(params: Readonly<Record<string, unknown>>): PlayerProfile {
  return {
    displayName: normalizeDisplayName(params.displayName),
    appearance: sanitizeAppearance(params.appearance),
  };
}

export interface TransportChoice {
  transport: GameTransport;
  interpolationDelayMs: number;
}

/**
 * Pick the transport for a launch. In dev and end-to-end test builds (`DEBUG_HANDLES`, never a
 * deployed build), `?lag=&jitter=&loss=` adds the network simulator: around the transport, or
 * with `&netsim=wire` inside the multiplayer transport, below the snapshot decoder. The
 * interpolation delay grows by the jitter so remote motion stays smooth.
 * Transports load on demand, so the menu bundle carries neither the Colyseus SDK nor the sim.
 */
export async function createTransport(
  launch: GameLaunch,
  player: PlayerProfile,
  search = INITIAL_SEARCH,
  dev = DEBUG_HANDLES,
): Promise<TransportChoice> {
  let transport: GameTransport;
  let delay: number;
  const conditions = dev ? parseNetworkConditions(search) : null;
  if (launch.mode === 'MULTIPLAYER') {
    const { ColyseusTransport } = await import('./colyseus-transport');
    transport = new ColyseusTransport({
      serverUrl: serverUrl(),
      ...player,
      request:
        'resume' in launch
          ? { resume: launch.resume }
          : launch.host
            ? { host: true }
            : { host: false, code: launch.code },
      ...(conditions?.wire ? { network: conditions } : {}),
    });
    delay = INTERPOLATION_DELAY_MS;
  } else {
    // Single player: the sim in a Web Worker, in the world the worker generates from the seed
    // (#161: the page never generates or posts it). The local player alone: scripted test bots
    // only for the benchmark or on request (`?bots=N`, test builds; #261, see `solo-bots.ts`).
    const [{ WorkerTransport }, { releaseSimWorker, takeSimWorker }] = await Promise.all([
      import('./worker-transport'),
      import('./sim-worker-pool'),
    ]);
    const seed = SINGLE_PLAYER_SEED;
    // The sparring ground (`?spar=1`) has scripted fighters and a sparring teen, wearing the
    // first `TEEN` preset (#40), and no roaming bots.
    const spar = wantsSparring(search);
    const targetHealth = sparTargetHealth(search);
    const downYou = spar && sparDownsYou(search);
    const presets = appearancePresets(gameContent());
    const teen = presets.find((p) => p.appearance.ageBand === 'TEEN')?.appearance;
    const mate = presets.find((p) => p.appearance.ageBand !== 'TEEN')?.appearance;
    const deathRules = gameContent().all(DeathRulesType)[0];
    // `?spar=1` holds the downed (the teen's fade stays for review); `?spar=down` downs the local
    // player under the real rules instead, and has no teen (#42).
    const sparring = downYou
      ? {
          downYou: true,
          ...(deathRules ? { deathRules: sparDownRules(deathRules) } : {}),
          ...(sparTeam(search) && mate ? { team: mate } : {}),
        }
      : {
          ...(teen ? { teenAppearance: teen } : {}),
          ...(deathRules ? { deathRules: sparDeathRules(deathRules, search) } : {}),
          duelist: duelistOptions(search),
          ...(targetHealth === undefined
            ? {}
            : {
                targetHealth,
                targetAhead: sparDistance(search),
                targetHeight: sparHeight(search),
                targetFights: sparFights(search) || sparFlat(search),
                flat: sparFlat(search),
                others: sparOthers(search),
                foe: sparFoe(search),
              }),
        };
    const stamp = await trialStamp(search);
    const options = {
      seed,
      // The world waits until the game is shown (#353): `GameSession` lets it go.
      startHeld: true,
      ...(stamp ? { stamp } : {}),
      ...player,
      bots: spar ? 0 : soloBots(search),
      ...(spar ? { sparring } : {}),
      // Bots wear the presets, so a test crowd shows the range of looks.
      botAppearances: presets.map((p) => p.appearance),
      ...(wantsStarterKit(search) ? { starterKit: starterKit(gameContent()) } : {}),
      // Containers are off in every preset until their art passes review (#37); on here.
      ...(TEST_KIT || PLAYABLE_BUILD ? { containersOn: true } : {}),
      // So are the downed rules (#42): on here, for the e2e, previews and review captures.
      ...(TEST_KIT || PLAYABLE_BUILD ? { downedRulesOn: true } : {}),
      // And crafting (#307), until its screens and items pass review.
      ...(TEST_KIT || PLAYABLE_BUILD ? { craftingOn: true } : {}),
      ...(wantsTestSpawn(search) ? { spawnNear: wantsTestSpawn(search) as string } : {}),
      ...(wantsTestLootSeed(search) ? { lootSeed: wantsTestLootSeed(search) as string } : {}),
      ...(wantsTestPhase(search) ? { startPhase: wantsTestPhase(search) as Phase } : {}),
      ...(wantsTestFireFuel(search) !== null
        ? { startFireFuel: wantsTestFireFuel(search) as number }
        : {}),
      ...(launch.scenario ? { scenario: launch.scenario } : {}),
      ...(launch.creatures ? { enemySpawns: true } : {}),
      // One Hollowed at a time by day, the first two to three minutes in, after the stones, wood
      // and reeds by the camp: the new look's walkable ground reaches only ~70 m from camp, so the
      // day's clear radius is the camp's own clearing (#393).
      ...(PLAYABLE_BUILD
        ? {
            enemySpawnTuning: {
              campClearRadius: 30,
              graceSeconds: 150,
              visitPlayer: true,
              dayHoldSeconds: 20,
              // The first days' pace (the supervisor): three by day at most, 2:30 apart, and 2 min
              // of quiet after going down.
              dayPace: { perDay: 3, gapSeconds: 150, downedQuietSeconds: 120 },
              // Sitting in the fire's light heals, slowly (the supervisor: one way back on Day 1).
              fireHealPerSecond: 1,
              // The first straggler comes 20 s after a stick (or anything) is first in hand, not
              // before 2:30 and at 5:00 at the latest (the supervisor, playable 7).
              armedGrace: { afterSeconds: 20, earliestSeconds: 150, latestSeconds: 300 },
            },
            enemiesPerPlayer: 1,
            // At least three come to camp every night (combat lane, #396) ...
            nightWaveAtLeast: 3,
            // ... but the first night one, two from half-way through, one more each night after
            // (the supervisor, #482): 1→2, 2→3, 3→4, then 3→4 every night.
            nightWaveLadder: { byNight: [1, 2, 3], halfNightExtra: 1 },
            // One killed is replaced 30–45 s later, up to the wave's count, at most four times the
            // wave a night, none in the last 40 s; on night one each a little later (the supervisor, #482).
            nightWaveReplace: {
              afterSeconds: [30, 45] as const,
              firstNightSlower: 10,
              notInLastSeconds: 40,
              mostTimes: 4,
            },
            // A pack of Rattlers now and then between the Hollowed's attacks, from night two (so
            // the midway start from its first night): the content's `waves.packs` (#486). Only on
            // `?packs=on` until the Rattler has its model and sounds (the supervisor).
            ...(wantsPacks(search, TEST_KIT, PLAYABLE_BUILD) ? { nightWavePacks: true } : {}),
          }
        : {}),
      ...(launch.chihuahuas ? { chihuahuaEncounters: true } : {}),
      ...(launch.crew ? { crewInWorld: true } : {}),
      ...(launch.campfire ? { campfireOn: true } : {}),
      ...(launch.nightWaves ? { nightWavesOn: true } : {}),
      ...(launch.scares ? { scaresOn: true } : {}),
    };
    // The worker is handed back when the game ends and reused for the next one.
    transport = new WorkerTransport(takeSimWorker(), options, releaseSimWorker);
    delay = TICK_MS;
  }
  if (conditions) {
    // Single player has no wire: its conditions always apply around the transport.
    if (!(conditions.wire && launch.mode === 'MULTIPLAYER')) {
      transport = new SimulatedNetworkTransport(transport, conditions);
    }
    delay += conditions.jitterMs;
  }
  return { transport, interpolationDelayMs: delay };
}
