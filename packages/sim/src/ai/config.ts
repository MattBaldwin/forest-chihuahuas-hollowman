/**
 * Tunables for the enemy AI framework (#44). Agent's choice starting points; each creature's own
 * behaviour lives in its `enemy` content, these are the framework's budgets and shared numbers.
 */
export interface AiConfig {
  /** Each enemy perceives once every this many ticks, staggered by entity id (4: 5 Hz). */
  perceptionEveryTicks: number;
  /** Awareness (0–1) at which an enemy goes to look. */
  suspiciousAwareness: number;
  /** Awareness at which a hunter gives chase. */
  alertAwareness: number;
  /** Path searches allowed per tick across every enemy (the rest wait their turn). */
  maxPathSearchesPerTick: number;
  /** Grid cells one path search may expand before it settles for the closest it got. */
  maxPathNodes: number;
  /**
   * After a search that could not reach its goal, wait this long before searching for the same
   * goal again, doubling with each further failure up to `pathRetryMaxSeconds` (a target it
   * cannot reach must not cost a search every second, forever).
   */
  pathRetrySeconds: number;
  pathRetryMaxSeconds: number;
  /** Navigation grid cell, metres. */
  navCell: number;
  /** Cells per side of a lazily built grid chunk. */
  navChunkCells: number;
  /** Clearance kept from obstacles on the grid, metres (the colliders stop the body itself). */
  navClearance: number;
  /** Steepest ground walked, rise over run (1 = 45°). */
  navMaxSlope: number;
  /**
   * Loading builds the grid around camp out to the night wave's farthest spawn plus this, metres
   * (#377): a wave spawning at its edge paths in over ground already built.
   */
  navPrebuildMargin: number;
  /** A goal this close counts as reached, metres. */
  arriveDistance: number;
  /** Moving less than this over `stuckSeconds` while trying to move means stuck: path again. */
  stuckDistance: number;
  stuckSeconds: number;
  /** Paths are refreshed at most this often while the goal moves, seconds. */
  repathSeconds: number;
  /**
   * Enemies pass through each other in the character controller (a crowd of touching capsules
   * costs it several times as much); they keep this gap between bodies by steering instead, metres.
   * For bodies of a person's height: taller ones bend further forward, and keep more.
   */
  separationGap: number;
  /** How fast two enemies move apart at most, m/s. */
  separationSpeed: number;
  /** An attacker given a place at its target strikes within this long, or gives it up, seconds (#372). */
  turnPatienceSeconds: number;
  /** It hands the place on this long before its pause is over, so the next one arrives in time, seconds. */
  turnHandoverSeconds: number;
  /** Noise radii, metres: a sprinting player, a swing, a blow that lands. */
  noise: { sprint: number; attack: number; hit: number };
  /**
   * Ticks a noise stays audible, so enemies perceiving on other ticks still hear it: at least
   * `perceptionEveryTicks` + 1 (a noise made after the AI thought waits a whole round).
   */
  noiseTicks: number;
  /** Awareness a noise heard at its source gives (less towards its edge). */
  noiseAwareness: number;
  /** IDLE lasts between these, seconds, before a patrol leg. */
  idleSeconds: [number, number];
  /** INVESTIGATE looks around this long at the spot, seconds. */
  searchSeconds: number;
  /** FLEE runs until the threat is this far, metres. */
  fleeDistance: number;
  /**
   * The stalker rule: how far away a player's gaze still holds a stalker, metres. The view itself
   * (field of view, darkness) is the observation system's (#45, `DEFAULT_OBSERVATION`).
   */
  playerViewRange: number;
  /** The spawner (#44): population around players, by zone and phase. */
  population: {
    /** Enemies wanted near each player. */
    perPlayer: number;
    /** Never more than this many spawned enemies alive. */
    max: number;
    /** Spawns land this far from the nearest player, metres. */
    spawnMin: number;
    spawnMax: number;
    /** Spawned enemies this far from every player are removed, metres. */
    despawn: number;
    /** The spawner runs once every this many ticks. */
    everyTicks: number;
    /** Tries per spawn before giving up until next time. */
    tries: number;
  };
}

export const DEFAULT_AI: AiConfig = {
  perceptionEveryTicks: 4,
  suspiciousAwareness: 0.3,
  alertAwareness: 0.8,
  maxPathSearchesPerTick: 2,
  maxPathNodes: 2000,
  pathRetrySeconds: 0.5,
  pathRetryMaxSeconds: 8,
  navCell: 0.5,
  navChunkCells: 64,
  navClearance: 0.3,
  navMaxSlope: 1,
  navPrebuildMargin: 16,
  arriveDistance: 0.6,
  stuckDistance: 0.25,
  stuckSeconds: 1,
  repathSeconds: 1,
  separationGap: 0.6,
  separationSpeed: 2,
  turnPatienceSeconds: 2,
  turnHandoverSeconds: 0.2,
  noise: { sprint: 12, attack: 10, hit: 16 },
  noiseTicks: 5,
  noiseAwareness: 0.6,
  idleSeconds: [2, 5],
  searchSeconds: 3,
  fleeDistance: 20,
  playerViewRange: 60,
  population: {
    perPlayer: 3,
    max: 30,
    spawnMin: 35,
    spawnMax: 60,
    despawn: 90,
    everyTicks: 20,
    tries: 6,
  },
};
