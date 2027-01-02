/**
 * Standing among three who take turns at the player, the view stays (#484). Since they keep to the player
 * they come from every side, and each new one who struck took the camera round: 1,150 degrees in half a
 * minute with the hands off it, 81 in one second of them. The owner: "the camera when fighting the monsters
 * moves around and makes it harder to fight". Who counts is told to the camera as `game-scene.ts` does.
 */
import { SERVER_TICK_HZ } from '@fch/protocol';
import { createSim, FLAT_GROUND, initSim } from '@fch/sim';
import { beforeAll, describe, expect, it } from 'vitest';
import { acrossScreen, type FramingView } from '../src/camera/fight-framing';
import { FightStill } from '../src/camera/fight-still';
import { gameContent } from '../src/content';

const UPRIGHT: FramingView = {
  depth: 4,
  side: 0.5,
  halfWidth: 0.35,
  lens: -0.2,
  buttons: 1,
  clear: 0.27,
};
const SECONDS = 32;
const MOST = 220;
const MOST_IN_ONE = 60;
/** So long whoever struck last counts as a foe (s), and so near they do (m). */
const STRUCK_FOR = 3;
const MELEE = 3;
const DEG = 180 / Math.PI;

interface Foe {
  id: number;
  x: number;
  z: number;
  strikes: boolean;
}

/** What the view does in `SECONDS` while `foes` are where they are then; `hits`: whom the player strikes at. */
function watch(
  rate: number,
  foes: (t: number) => readonly Foe[],
  hits: (t: number, yaw: number) => number | null = () => null,
) {
  const still = new FightStill();
  const turned: number[] = [];
  let yaw = 0;
  let striker: number | null = null;
  let since = Infinity;
  let empty = 0;
  let longest = 0;
  for (let i = 1; i <= SECONDS * rate; i++) {
    const t = i / rate;
    const all = foes(t);
    const aimed = hits(t, yaw);
    since += 1 / rate;
    still.begin();
    for (const f of all) {
      if (f.strikes && Math.hypot(f.x, f.z) < MELEE) {
        striker = f.id;
        since = 0;
      }
      const foe = f.id === aimed || (f.id === striker && since < STRUCK_FOR);
      if (f.strikes || foe || Math.hypot(f.x, f.z) < MELEE)
        still.see(
          f.x,
          f.z,
          f.strikes || foe ? (f.strikes ? 2 : 0) + (foe ? 1 : 0) : -1,
          f.id,
          f.id === aimed,
        );
    }
    const by = still.turn(UPRIGHT, yaw, 0, 0, 1 / rate);
    yaw += by;
    turned.push(Math.abs(by) * DEG);
    const seen = all.some((f) => {
      const aside = Math.atan2(
        f.x * Math.cos(yaw) - f.z * Math.sin(yaw),
        -f.x * Math.sin(yaw) - f.z * Math.cos(yaw),
      );
      const far = Math.hypot(f.x, f.z);
      return Math.abs(aside) < Math.PI / 2 && Math.abs(acrossScreen(UPRIGHT, far, aside)) < 1;
    });
    empty = seen ? 0 : empty + 1 / rate;
    longest = Math.max(longest, empty);
  }
  let second = 0;
  for (let i = 0; i + rate <= turned.length; i++)
    second = Math.max(
      second,
      turned.slice(i, i + rate).reduce((a, b) => a + b, 0),
    );
  return { sum: turned.reduce((a, b) => a + b, 0), second, longest };
}

/** Three evenly round the player who stroll round (degrees a second), and strike in turn. */
const ring =
  (round: number) =>
  (t: number): Foe[] =>
    [0, 1, 2].map((i) => {
      const a = (i * 120 + 20 + round * t) / DEG;
      const r = 1.5 + 0.3 * Math.sin(1.3 * t + 2 * i);
      return {
        id: i + 1,
        x: r * Math.sin(a),
        z: -r * Math.cos(a),
        strikes: Math.floor(t / 1.2) % 3 === i && t % 1.2 < 0.9,
      };
    });

describe.each([60, 30, 10])('among three, at %i pictures a second', (rate) => {
  it.each([0, 4, -4])(
    'stands still, hands off, as they stroll round at %i degrees a second',
    (v) => {
      const { sum, second, longest } = watch(rate, ring(v));
      expect(sum).toBeLessThanOrEqual(MOST);
      expect(second).toBeLessThanOrEqual(MOST_IN_ONE);
      expect(longest, 'nobody in the picture (s)').toBeLessThan(2);
    },
  );

  it('stays for one who only strikes, at whoever is before them', () => {
    const { sum, second } = watch(rate, ring(0), (t) => (t % 0.76 < 0.4 ? 1 : null));
    expect(sum).toBeLessThanOrEqual(MOST);
    expect(second).toBeLessThanOrEqual(MOST_IN_ONE);
  });
});

/** Where three of the game's own are at each tick, by the rules' own minds; the player stands there. */
function played(kind: string, seed: string, from: number): Foe[][] {
  const sim = createSim({
    seed,
    mode: 'SINGLE_PLAYER',
    content: gameContent(),
    staticWorld: FLAT_GROUND,
    config: { combat: { playerHealthMax: 1e6 } },
  });
  sim.addPlayer('p', { displayName: 'p' });
  for (let i = 0; i < 5; i++) sim.tickOnce();
  sim.setPlayerMotion('p', { ...sim.getPlayerMotion('p')!, x: 0, y: 0, z: 0 });
  const ids = [0, 120, 240]
    .map((a) => from + a)
    .map((a) => sim.spawnEnemy(kind, { x: 4 * Math.sin(a / DEG), z: -4 * Math.cos(a / DEG) }, 0));
  const ticks: Foe[][] = [];
  const still = { moveX: 0, moveY: 0, yaw: 0, pitch: 0, buttons: 0 };
  for (let t = 1; t <= (SECONDS + 1) * SERVER_TICK_HZ; t++) {
    sim.applyInput('p', { seq: t, tick: sim.tick + 1, ...still });
    sim.tickOnce();
    sim.events.drain();
    const { entities } = sim.snapshot();
    const me = entities[sim.playerEntity('p')!]!.transform!;
    ticks.push(
      ids.map((id) => {
        const { transform: at, combat } = entities[id]!;
        const strikes = combat?.action === 'LIGHT_ATTACK' || combat?.action === 'HEAVY_ATTACK';
        return { id, x: at!.x - me.x, z: at!.z - me.z, strikes };
      }),
    );
  }
  return ticks;
}

describe.each([0, 30, 60, 90])(
  'among three Hollowed, hands off, the first at %i degrees',
  (from) => {
    let ticks: Foe[][] = [];
    beforeAll(async () => {
      await initSim();
      ticks = played('enemy.hollowed', `three-${from}`, from);
    });

    it.each([60, 30, 10])('the view stays, at %i pictures a second', (rate) => {
      const { sum, second, longest } = watch(rate, (t) => {
        const at = Math.min(ticks.length - 2, Math.floor(t * SERVER_TICK_HZ));
        const u = t * SERVER_TICK_HZ - at;
        return ticks[at]!.map((a, i) => {
          const b = ticks[at + 1]![i]!;
          return { ...a, x: a.x + (b.x - a.x) * u, z: a.z + (b.z - a.z) * u };
        });
      });
      expect(ticks.some((all) => all.some((f) => f.strikes))).toBe(true);
      expect(sum).toBeLessThanOrEqual(MOST);
      expect(second).toBeLessThanOrEqual(MOST_IN_ONE);
      expect(longest, 'nobody in the picture (s)').toBeLessThan(2);
    });
  },
);
