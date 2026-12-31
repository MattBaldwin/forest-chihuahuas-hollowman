import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { fightUse } from '../src/camera/fight-quiet';
import {
  attackHasCorner,
  type NameBox,
  placeUseName,
  USE_NAME_LINES_MAX,
  USE_NAME_MAX,
  USE_NAME_MIN,
} from '../src/input/touch/touch-layout';
import { gameStore } from '../src/state/game-store';
import { interactionStore } from '../src/state/interaction-store';
import {
  FOE_ATTACKING_RANGE,
  FOE_CLOSE_RANGE,
  promptHeld,
  selectFoeClose,
} from '../src/ui/touch/touch-context';

/*
 * #397, the supervisor on playable 12's fight films (fire out, an attacker 1.5 m in front,
 * upright): "Camp fire · to your left" and a lit FEED stayed up through the whole fight, the label
 * against the attacker and wrapped to FOUR lines near the button column. Wanted:
 * (1) while an enemy is in reach or attacking, no use label and no gold on Use for anything
 *     unrelated to the fight (reviving a teammate stays);
 * (2) a label never wraps to more than two lines: with no room it goes above the button, or drops
 *     "· to your left".
 */

const OUT = { lit: false, fuel: 0, burnPerSecond: 1 };
const DYING = { lit: true, fuel: 30, burnPerSecond: 1 };
const fire = { target: { kind: 'CAMPFIRE', id: 50 } } as const;
const cooler = { target: { kind: 'CONTAINER', id: 9 } } as const;
const pack = { target: { kind: 'PACK', id: 40 }, own: true } as const;
const mate = { target: { kind: 'DOWNED_PLAYER', id: 2 } } as const;

const foe = (x: number, phase = 'NONE', action = 'IDLE') => ({
  id: 9,
  kind: 'ENEMY',
  transform: { x, y: 0, z: 0, yaw: 0 },
  combat: { health: 10, healthMax: 10, action, phase },
});
const world = (...foes: ReturnType<typeof foe>[]) =>
  gameStore.setState({
    localEntityId: 7,
    entities: {
      7: { id: 7, kind: 'PLAYER', transform: { x: 0, y: 0, z: 0, yaw: 0 }, player: {} },
      ...Object.fromEntries(foes.map((f, i) => [10 + i, { ...f, id: 10 + i }])),
    } as never,
  });

afterEach(() => {
  gameStore.setState({ localEntityId: null, entities: {} } as never);
  interactionStore.setState({ prompt: null, campfire: null } as never);
});

describe('(1) a foe in reach or attacking: Use offers only a revive', () => {
  it('the fire, out or dying, and a crate are held back; a revive and your own pack are not', () => {
    for (const f of [OUT, DYING]) expect(fightUse(fire, f, true)).toBe(false);
    expect(fightUse(cooler, null, true)).toBe(false);
    // Your own pack stays, like a revive (#397, the supervisor); someone else's does not.
    expect(fightUse(pack, null, true)).toBe(true);
    expect(fightUse({ ...pack, own: false }, null, true)).toBe(false);
    expect(fightUse(mate, null, true)).toBe(true);
    // A fight with no foe close keeps the rules it had (the fire by its state).
    expect(fightUse(fire, OUT, false)).toBe(true);
    expect(fightUse(fire, DYING, false)).toBe(true);
  });

  it('in reach: within FOE_CLOSE_RANGE; attacking: mid-attack within FOE_ATTACKING_RANGE', () => {
    world(foe(1.5));
    expect(selectFoeClose(gameStore.getState())).toBe(true);
    world(foe(FOE_CLOSE_RANGE + 1));
    expect(selectFoeClose(gameStore.getState())).toBe(false);
    world(foe(FOE_CLOSE_RANGE + 1, 'WINDUP', 'ATTACK'));
    expect(selectFoeClose(gameStore.getState())).toBe(true);
    world(foe(FOE_ATTACKING_RANGE + 1, 'ACTIVE', 'ATTACK'));
    expect(selectFoeClose(gameStore.getState())).toBe(false);
    world(foe(1, 'NONE', 'DEFEATED'));
    expect(selectFoeClose(gameStore.getState())).toBe(false);
  });

  it('the touch overlay holds back the fire with the attacker 1.5 m away, not a revive', () => {
    // `useFightHeld` is `promptHeld` with `selectFoeClose`, while there is a threat.
    const held = () =>
      promptHeld(interactionStore.getState(), selectFoeClose(gameStore.getState()));
    interactionStore.setState({
      campfire: { entityId: 50, x: 0, z: -4, ...OUT } as never,
      prompt: { target: { kind: 'CAMPFIRE', id: 50 }, verb: 'Light', name: 'Camp fire' } as never,
    });
    world(foe(1.5));
    expect(held()).toBe(true);
    // The same fight with the foe further off and not striking: LIGHT as before.
    world(foe(8));
    expect(held()).toBe(false);
    // A downed teammate in reach, the foe at 1.5 m: REVIVE stays.
    world(foe(1.5));
    interactionStore.setState({
      prompt: { target: { kind: 'DOWNED_PLAYER', id: 2 }, verb: 'Revive', name: 'Teen' } as never,
    });
    expect(held()).toBe(false);
    // The supervisor's case: a foe at 2 m. Your own pack in reach: Use names it, and ATTACK keeps
    // the corner (Use in its small slot, both pressable). The camp fire in reach: quiet.
    world(foe(2));
    interactionStore.setState({
      prompt: {
        target: { kind: 'PACK', id: 40 },
        own: true,
        verb: 'Take',
        name: 'Your pack',
      } as never,
    });
    expect(held()).toBe(false);
    expect(attackHasCorner({ armed: false, interact: true, threat: true, reviveCalm: false })).toBe(
      true,
    );
    interactionStore.setState({
      prompt: { target: { kind: 'CAMPFIRE', id: 50 }, verb: 'Light', name: 'Camp fire' } as never,
    });
    expect(held()).toBe(true);
    // The overlay's hook is this rule.
    const src = readFileSync(new URL('../src/ui/touch/touch-context.ts', import.meta.url), 'utf8');
    expect(src).toMatch(
      /const close = useGameState\(selectFoeClose\);\s*const held = useInteractionState\(\(s\) => promptHeld\(s, close\)\);/,
    );
  });
});

describe('(2) a use label takes two lines at most', () => {
  // The label's CSS: 14 px Barlow-like text (about 7.6 px a character), 10 px padding a side.
  const CHAR = 7.6;
  const PAD = 20;
  /** Lines `text` takes in a box `width` px wide, wrapping at spaces. */
  const lines = (text: string) => (width: number) => {
    const room = width - PAD;
    let n = 1;
    let line = 0;
    for (const word of text.split(' ')) {
      const w = word.length * CHAR;
      const add = line === 0 ? w : line + CHAR + w;
      if (add <= room || line === 0) line = add;
      else {
        n++;
        line = w;
      }
    }
    return n;
  };
  const size = (text: string, max: number) => {
    const n = lines(text)(max);
    const one = text.length * CHAR + PAD;
    return { width: Math.min(max, one), height: 12 + 16 * n };
  };
  const PHONES = [
    {
      name: 'upright',
      view: { width: 390, height: 844 },
      use: { left: 302, top: 540, right: 352, bottom: 590 },
    },
    {
      name: 'sideways',
      view: { width: 844, height: 390 },
      use: { left: 690, top: 200, right: 742, bottom: 252 },
    },
  ] as const;
  const FULL = 'Camp fire · to your left';
  const SHORT = 'Camp fire';

  for (const p of PHONES)
    it(`${p.name}: never more than ${USE_NAME_LINES_MAX} lines, whatever room the player leaves`, () => {
      for (let room = 0; room <= 220; room += 4) {
        // The player stands level with Use, `room` px to its side (the attacker in front).
        const right = p.use.left - 8 - 8 - room;
        const player: NameBox = {
          left: right - 80,
          top: p.use.top - 200,
          right,
          bottom: p.use.bottom + 40,
        };
        const blocked: NameBox[] = [
          { left: p.use.left, top: p.use.top - 64, right: p.use.right, bottom: p.use.top - 14 },
        ];
        const max = 150;
        const full = placeUseName(
          p.use,
          max,
          size(FULL, max),
          player,
          blocked,
          false,
          p.view,
          false,
          lines(FULL),
        );
        // Without `linesAt` (the old way) the narrowest beside place wraps it to 4 lines.
        if (room === USE_NAME_MIN) {
          const old = placeUseName(p.use, max, size(FULL, max), player, blocked, false, p.view);
          expect(old.place).toBe('BESIDE');
          expect(lines(FULL)(old.width)).toBeGreaterThan(USE_NAME_LINES_MAX);
        }
        if (full.place !== 'NONE') {
          const w = full.place === 'ABOVE' ? USE_NAME_MAX : full.width;
          expect(lines(FULL)(w), `${room} px: ${full.place}`).toBeLessThanOrEqual(
            USE_NAME_LINES_MAX,
          );
          continue;
        }
        // No place for the whole: the name alone, which never takes more than two lines either.
        const short = placeUseName(
          p.use,
          max,
          size(SHORT, max),
          player,
          blocked,
          false,
          p.view,
          false,
          lines(SHORT),
        );
        if (short.place !== 'NONE') {
          const w = short.place === 'ABOVE' ? USE_NAME_MAX : short.width;
          expect(lines(SHORT)(w)).toBeLessThanOrEqual(USE_NAME_LINES_MAX);
        }
      }
    });
});
