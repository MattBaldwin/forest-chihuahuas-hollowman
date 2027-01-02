import { CARVED } from '../src/ui/icons/carved-icons';
import type { EntityState, SimEvent } from '@fch/protocol';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlayerInput } from '../src/input/player-input';
import { touchSink } from '../src/input/touch/touch-bridge';
import { TouchController } from '../src/input/touch/touch-controller';
import {
  buttonVisible,
  clampStick,
  inStickZone,
  movedOnSwap,
  placeButtons,
  SLOT_SWAP_LOCKOUT_MS,
  SlotSwap,
  attackHasCorner,
  STICK_SIDE_COMMIT_MS,
  STICK_SIDE_GAP,
  stickHome,
  TOUCH_BUTTONS,
  TOUCH_LAYOUTS,
  useIcon,
  type Orientation,
  type PlacedButton,
  type Viewport,
} from '../src/input/touch/touch-layout';
import { INITIAL_GAME_STATE, type ClientGameState } from '../src/state/game-store';
import { buttonSpecs } from '../src/ui/touch/TouchControls';
import {
  AWARE_RANGE,
  CALLED_MS,
  closingOn,
  receiveThreatEvents,
  resetThreatMemory,
  threatNow,
  selectThreat,
} from '../src/ui/touch/touch-context';

/*
 * #296 review round 3: the thumb arc (Use and Attack share the corner), CROUCH by the stick
 * sideways, the swap's safety rules, and when BLOCK shows.
 */

const IPHONE_13: Record<Orientation, Viewport> = {
  PORTRAIT: { width: 390, height: 844, safe: { top: 47, right: 0, bottom: 34, left: 0 } },
  LANDSCAPE: { width: 844, height: 390, safe: { top: 0, right: 47, bottom: 21, left: 47 } },
};
const SIDE = IPHONE_13.LANDSCAPE;
const UP = IPHONE_13.PORTRAIT;

/** Distance from the safe area's bottom outer corner on the button's side, pt. */
function thumb(vp: Viewport, b: PlacedButton, mirror = false): number {
  const cx = mirror ? vp.safe.left : vp.width - vp.safe.right;
  return Math.hypot(b.x - cx, vp.height - vp.safe.bottom - b.y);
}
const find = (placed: PlacedButton[], id: string) => placed.find((b) => b.def.id === id)!;

describe('thumb arc (#296 round 3)', () => {
  // Measured on main before #296 (sideways, same metric).
  const MAIN = {
    attack: 96.2,
    interact: 190.9,
    jump: 219.4,
    dodge: 220.3,
    block: 211.0,
    flashlight: 187.5,
  };

  it('sideways: the corner slot is within 100 pt, and every ring button is nearer than on main', () => {
    for (const mirror of [false, true]) {
      const armed = placeButtons(TOUCH_LAYOUTS.LANDSCAPE, SIDE, mirror, { swapped: false });
      expect(thumb(SIDE, find(armed, 'attack'), mirror)).toBeLessThanOrEqual(100);
      expect(find(armed, 'attack').corner).toBe(true);
      // Use, armed: no farther than main's 191.
      expect(thumb(SIDE, find(armed, 'interact'), mirror)).toBeLessThanOrEqual(191);
      // The arc round Attack (#296 round 4) is nearer than on main; the quieter outer tier
      // stays within a thumb's reach (240 pt).
      for (const id of ['jump', 'dodge'] as const) {
        expect(thumb(SIDE, find(armed, id), mirror), id).toBeLessThan(MAIN[id]);
      }
      for (const id of ['block', 'flashlight'] as const) {
        expect(thumb(SIDE, find(armed, id), mirror), id).toBeLessThanOrEqual(240);
      }
      // Unarmed: Use in the corner, Attack where Use was.
      const bare = placeButtons(TOUCH_LAYOUTS.LANDSCAPE, SIDE, mirror, { swapped: true });
      expect(find(bare, 'interact').corner).toBe(true);
      expect(thumb(SIDE, find(bare, 'interact'), mirror)).toBeLessThanOrEqual(100);
      expect(thumb(SIDE, find(bare, 'attack'), mirror)).toBeLessThanOrEqual(191);
      expect(find(bare, 'interact').size).toBe(find(armed, 'attack').size);
    }
  });

  it('upright: Attack never farther than 104.4 pt, and the same swap rule', () => {
    const armed = placeButtons(TOUCH_LAYOUTS.PORTRAIT, UP, false, { swapped: false });
    expect(thumb(UP, find(armed, 'attack'))).toBeLessThanOrEqual(104.41);
    const bare = placeButtons(TOUCH_LAYOUTS.PORTRAIT, UP, false, { swapped: true });
    expect(find(bare, 'interact').corner).toBe(true);
    expect(find(bare, 'interact').x).toBe(find(armed, 'attack').x);
    // #296 round 6: unarmed, Attack takes Use's armed place, and nothing else moves.
    expect([find(bare, 'attack').x, find(bare, 'attack').y]).toEqual([
      find(armed, 'interact').x,
      find(armed, 'interact').y,
    ]);
    expect(TOUCH_LAYOUTS.PORTRAIT.armed).toBeUndefined();
    // #296 round 5 review: CROUCH keeps one place, by the stick, armed or not (it was in the
    // cluster unarmed).
    expect(find(bare, 'crouch').stickSide).toBe(true);
    expect(find(armed, 'crouch').stickSide).toBe(true);
    expect(find(bare, 'crouch').x).toBe(find(armed, 'crouch').x);
    expect(find(bare, 'crouch').y).toBe(find(armed, 'crouch').y);
  });
});

describe('armed arc (#296 round 4)', () => {
  // #296 round 5 review (upright): the fight cluster is Attack with Dodge and Block on one tight
  // arc round the thumb, Block above Attack (clear of an attacker at contact distance with
  // #310's closer camera); Jump, Use (only with something to use) and the light on the outer
  // tier, the light smaller and furthest out.
  it('upright: DODGE and BLOCK on one tight arc round ATTACK; Jump, Use and the light outside', () => {
    for (const mirror of [false, true]) {
      const armed = placeButtons(TOUCH_LAYOUTS.PORTRAIT, UP, mirror, { swapped: false });
      const attack = find(armed, 'attack');
      const dodge = find(armed, 'dodge');
      const block = find(armed, 'block');
      const jump = find(armed, 'jump');
      const use = find(armed, 'interact');
      const light = find(armed, 'flashlight');
      const gap = (p: PlacedButton, q: PlacedButton) =>
        Math.hypot(p.x - q.x, p.y - q.y) - (p.size + q.size) / 2;
      const reach = (p: PlacedButton) => Math.hypot(p.x - attack.x, p.y - attack.y);
      expect(dodge.size).toBeGreaterThanOrEqual(56);
      expect(dodge.size).toBeLessThanOrEqual(60);
      // One tight arc: each 8 to 12 pt off Attack, within 6 pt of one radius, full look.
      for (const [id, p] of [
        ['dodge', dodge],
        ['block', block],
      ] as const) {
        expect(gap(p, attack), id).toBeGreaterThanOrEqual(8);
        expect(gap(p, attack), id).toBeLessThanOrEqual(12);
        expect(p.secondary, id).toBe(false);
      }
      expect(Math.abs(reach(dodge) - reach(block))).toBeLessThanOrEqual(6);
      expect(gap(dodge, block)).toBeGreaterThanOrEqual(8);
      // Dodge on the stick's side, Block above Attack (towards the screen's edge from Dodge).
      const side = (p: PlacedButton) => (p.x - attack.x) * (mirror ? 1 : -1);
      expect(side(dodge)).toBeGreaterThan(side(block));
      // …and toward the screen's edge from Attack's centre, off an attacker at contact distance
      // (who stands right of the middle, #310's camera).
      // #296 round 7: straight above Attack, in one column with Jump, Use and the light; never
      // toward the middle.
      expect(side(block)).toBeLessThanOrEqual(0.5);
      expect(block.y).toBeLessThan(attack.y - attack.size / 2);
      expect(Math.abs(block.x - attack.x)).toBeLessThanOrEqual(attack.size / 2);
      // Jump, Use and the light outside the arc; the light smaller and furthest out.
      const arc = Math.max(reach(dodge), reach(block));
      for (const [id, p] of [
        ['jump', jump],
        ['use', use],
        ['light', light],
      ] as const) {
        expect(reach(p), id).toBeGreaterThan(arc + 40);
        for (const q of [dodge, block]) expect(gap(p, q), id).toBeGreaterThanOrEqual(8);
      }
      expect(use.secondary).toBe(true);
      expect(light.secondary).toBe(true);
      expect(light.size).toBeLessThan(Math.min(dodge.size, block.size, jump.size));
      expect(light.size).toBeGreaterThanOrEqual(48);
      expect(reach(light)).toBeGreaterThan(Math.max(reach(use), reach(jump)));
    }
    // Armed, Use shows only with something to use; unarmed it stays (quiet with nothing).
    const use = TOUCH_BUTTONS.find((b) => b.id === 'interact')!;
    expect(buttonVisible(use, { interact: false, armed: true, threat: true })).toBe(false);
    expect(buttonVisible(use, { interact: true, armed: true, threat: true })).toBe(true);
    expect(buttonVisible(use, { interact: false, armed: false, threat: false })).toBe(true);
  });

  for (const [name, vp, layout] of [['sideways', SIDE, TOUCH_LAYOUTS.LANDSCAPE]] as const) {
    it(`${name}: DODGE, GATHER, then JUMP round ATTACK; DODGE 56-60 pt and 12 pt off GATHER`, () => {
      for (const mirror of [false, true]) {
        const armed = placeButtons(layout, vp, mirror, { swapped: false });
        const attack = find(armed, 'attack');
        const dodge = find(armed, 'dodge');
        const use = find(armed, 'interact');
        const jump = find(armed, 'jump');
        expect(dodge.size).toBeGreaterThanOrEqual(56);
        expect(dodge.size).toBeLessThanOrEqual(60);
        const gap = (p: PlacedButton, q: PlacedButton) =>
          Math.hypot(p.x - q.x, p.y - q.y) - (p.size + q.size) / 2;
        expect(gap(dodge, use)).toBeGreaterThanOrEqual(12);
        // Next to Attack: the nearest ring button to it.
        expect(gap(dodge, attack)).toBeLessThanOrEqual(
          Math.min(gap(use, attack), gap(jump, attack)) + 1,
        );
        // Going round from the stick's side to the top: dodge, use, jump.
        const angle = (p: PlacedButton) => {
          const dx = (p.x - attack.x) * (mirror ? 1 : -1);
          return Math.atan2(attack.y - p.y, dx);
        };
        expect(angle(dodge)).toBeLessThan(angle(use));
        expect(angle(use)).toBeLessThan(angle(jump));
        // The outer tier is quieter, and still a full touch target.
        for (const id of ['block', 'flashlight', 'crouch']) {
          expect(find(armed, id).secondary, id).toBe(true);
          expect(find(armed, id).size, id).toBeGreaterThanOrEqual(52);
        }
        for (const id of ['attack', 'dodge', 'interact', 'jump']) {
          expect(find(armed, id).secondary, id).toBe(false);
        }
      }
    });
  }

  it('unarmed, Use has the corner and every other button keeps its look (#296 round 6)', () => {
    for (const [vp, layout] of [
      [UP, TOUCH_LAYOUTS.PORTRAIT],
      [SIDE, TOUCH_LAYOUTS.LANDSCAPE],
    ] as const) {
      const bare = placeButtons(layout, vp, false, { swapped: true });
      const armed = placeButtons(layout, vp, false, { swapped: false });
      expect(find(bare, 'interact').corner).toBe(true);
      expect(find(bare, 'interact').secondary).toBe(false);
      for (const b of bare) {
        if (b.def.id === 'interact' || b.def.id === 'attack') continue;
        expect(b.secondary, b.def.id).toBe(find(armed, b.def.id).secondary);
      }
    }
  });

  it('a swap locks every button that moved, and only those', () => {
    for (const [vp, layout] of [
      [UP, TOUCH_LAYOUTS.PORTRAIT],
      [SIDE, TOUCH_LAYOUTS.LANDSCAPE],
    ] as const) {
      const moved = movedOnSwap(layout, vp, false);
      // #296 round 6: only the shared pair moves (Jump and the rest keep one place).
      expect([...moved].sort()).toEqual(['attack', 'interact']);
      const s = new SlotSwap(true);
      expect(s.update(false, false, 1000)).toBe(true);
      for (const id of moved) expect(s.accepts(id, 1100, moved), id).toBe(false);
      for (const id of moved)
        expect(s.accepts(id, 1000 + SLOT_SWAP_LOCKOUT_MS, moved), id).toBe(true);
    }
  });
});

describe('CROUCH by the stick, sideways (#296 round 3)', () => {
  const layout = TOUCH_LAYOUTS.LANDSCAPE;

  it('sits 12 pt off the stick ring and the safe edge, at every stick size, either hand', () => {
    for (const mirror of [false, true]) {
      for (const stickScale of [0.75, 1, 1.5]) {
        const placed = placeButtons(layout, SIDE, mirror, { stickScale });
        const crouch = find(placed, 'crouch');
        expect(crouch.stickSide).toBe(true);
        expect(crouch.size).toBeGreaterThanOrEqual(45);
        const edge = mirror
          ? SIDE.width - SIDE.safe.right - (crouch.x + crouch.size / 2)
          : crouch.x - crouch.size / 2 - SIDE.safe.left;
        expect(edge).toBeCloseTo(STICK_SIDE_GAP, 5);
        const homeX = mirror
          ? SIDE.width - SIDE.safe.right - layout.stickHome.left
          : SIDE.safe.left + layout.stickHome.left;
        const homeY = SIDE.height - SIDE.safe.bottom - layout.stickHome.bottom;
        const ring = layout.stickRadius * stickScale;
        const gap = Math.hypot(crouch.x - homeX, crouch.y - homeY) - ring - crouch.size / 2;
        expect(gap).toBeGreaterThanOrEqual(STICK_SIDE_GAP - 1e-6);
        // On screen, below the top row, and clear of every other button.
        expect(crouch.y - crouch.size / 2).toBeGreaterThanOrEqual(SIDE.safe.top + 64);
        for (const b of placed) {
          if (b === crouch) continue;
          const d = Math.hypot(b.x - crouch.x, b.y - crouch.y) - (b.size + crouch.size) / 2;
          expect(d, b.def.id).toBeGreaterThanOrEqual(8);
        }
      }
    }
  });

  it('is in the stick zone, so a drag starting on it can become the stick', () => {
    const crouch = find(placeButtons(layout, SIDE, false), 'crouch');
    expect(inStickZone(layout, SIDE, false, crouch.x, crouch.y)).toBe(true);
    expect(buttonSpecs(placeButtons(layout, SIDE, false)).get('crouch')?.stickSide).toBeDefined();
    // #296 round 5 review: upright and unarmed too (Crouch keeps one place, by the stick).
    expect(
      buttonSpecs(placeButtons(TOUCH_LAYOUTS.PORTRAIT, UP, false, { swapped: true })).get('crouch')
        ?.stickSide,
    ).toBeDefined();
  });
});

class FakeDoc extends EventTarget {
  pointerLockElement: unknown = null;
  defaultView = new EventTarget();
  exitPointerLock = vi.fn();
}

describe('TouchController: a stick-side button (#296 round 3)', () => {
  let input: PlayerInput;
  beforeEach(() => {
    vi.useFakeTimers();
    const doc = new FakeDoc();
    const target = Object.assign(new EventTarget(), { ownerDocument: doc });
    input = new PlayerInput(
      target as unknown as HTMLElement,
      () => ({ mouseSensitivity: 2.2, invertY: false }),
      () => {},
      { meleeAssist: () => Number.NaN, touchLookSensitivity: () => 1 },
    );
  });
  afterEach(() => {
    input.dispose();
    vi.useRealTimers();
  });

  function setup() {
    const layout = TOUCH_LAYOUTS.LANDSCAPE;
    const placed = placeButtons(layout, SIDE, false);
    const crouch = find(placed, 'crouch');
    const spec = buttonSpecs(placed).get('crouch')!;
    const c = new TouchController({
      sink: touchSink,
      inStickZone: (x, y) => inStickZone(layout, SIDE, false, x, y),
      clampStickOrigin: (x, y, out) => clampStick(layout, SIDE, x, y, out),
    });
    return { c, crouch, spec };
  }
  const crouching = () => touchSink()?.isHeld('crouch') ?? false;

  it('a tap toggles crouch on lift', () => {
    const { c, crouch, spec } = setup();
    c.down(1, crouch.x, crouch.y, spec, 'crouch');
    expect(crouching()).toBe(false);
    c.move(1, crouch.x + 4, crouch.y - 3); // a wobble, under the slop
    c.up(1);
    expect(crouching()).toBe(true);
    c.down(2, crouch.x, crouch.y, spec, 'crouch');
    c.up(2);
    expect(crouching()).toBe(false);
  });

  it('a finger held still commits after the commit time, once', () => {
    const { c, crouch, spec } = setup();
    c.down(1, crouch.x, crouch.y, spec, 'crouch');
    vi.advanceTimersByTime(STICK_SIDE_COMMIT_MS - 1);
    expect(crouching()).toBe(false);
    vi.advanceTimersByTime(1);
    expect(crouching()).toBe(true);
    c.up(1);
    expect(crouching()).toBe(true);
  });

  it('a drag that starts on it becomes movement from where it landed, with no crouch', () => {
    const { c, crouch, spec } = setup();
    expect(c.down(1, crouch.x, crouch.y, spec, 'crouch')).toBe('BUTTON');
    c.move(1, crouch.x + 6, crouch.y - 6); // 8.5 pt: still a press
    expect(c.roleOf(1)).toBe('BUTTON');
    c.move(1, crouch.x + 30, crouch.y - 40);
    expect(c.roleOf(1)).toBe('STICK');
    expect(c.pressed.has('crouch')).toBe(false);
    expect(input.sample(1).moveY).toBeGreaterThan(0.3);
    vi.advanceTimersByTime(1000);
    c.up(1);
    expect(crouching()).toBe(false);
  });

  it('with the stick already held by another finger, the drag turns the camera instead', () => {
    const { c, crouch, spec } = setup();
    expect(c.down(9, SIDE.width * 0.3, SIDE.height * 0.8)).toBe('STICK');
    c.down(1, crouch.x, crouch.y, spec, 'crouch');
    c.move(1, crouch.x + 40, crouch.y);
    expect(c.roleOf(1)).toBe('LOOK');
    c.up(1);
    expect(crouching()).toBe(false);
  });
});

describe('a drag that starts on the stick never crouches (#296 round 7)', () => {
  let input: PlayerInput;
  beforeEach(() => {
    vi.useFakeTimers();
    const doc = new FakeDoc();
    const target = Object.assign(new EventTarget(), { ownerDocument: doc });
    input = new PlayerInput(
      target as unknown as HTMLElement,
      () => ({ mouseSensitivity: 2.2, invertY: false }),
      () => {},
      { meleeAssist: () => Number.NaN, touchLookSensitivity: () => 1 },
    );
  });
  afterEach(() => {
    input.dispose();
    vi.useRealTimers();
  });

  const all = (['LANDSCAPE', 'PORTRAIT'] as Orientation[]).flatMap((o) =>
    [false, true].map((mirror) => ({ o, mirror })),
  );
  it.each(all)(
    '$o mirror=$mirror: over Crouch, resting on it and lifting there',
    ({ o, mirror }) => {
      const layout = TOUCH_LAYOUTS[o];
      const vp = IPHONE_13[o];
      const crouch = find(placeButtons(layout, vp, mirror), 'crouch');
      const home = stickHome(layout, vp, mirror);
      const c = new TouchController({
        sink: touchSink,
        inStickZone: (x, y) => inStickZone(layout, vp, mirror, x, y),
        clampStickOrigin: (x, y, out) => clampStick(layout, vp, x, y, out),
      });
      // The finger lands on the stick (not on a button: the overlay passes no spec).
      expect(c.down(1, home.x, home.y)).toBe('STICK');
      // Slides onto Crouch, rests there past the commit time, and lifts there.
      for (let i = 1; i <= 10; i++) {
        c.move(1, home.x + ((crouch.x - home.x) * i) / 10, home.y + ((crouch.y - home.y) * i) / 10);
      }
      vi.advanceTimersByTime(STICK_SIDE_COMMIT_MS * 3);
      expect(c.roleOf(1)).toBe('STICK');
      expect(c.pressed.has('crouch')).toBe(false);
      c.up(1);
      expect(touchSink()?.isHeld('crouch') ?? false).toBe(false);
      c.dispose();
    },
  );
});

describe('Use and Attack swap slots safely (#296 round 3)', () => {
  it('keeps Attack in the corner unless there is something to use (#296 round 10)', () => {
    for (const threat of [false, true]) {
      // Armed: Attack keeps the corner, something in reach or not.
      expect(attackHasCorner({ armed: true, interact: false, threat })).toBe(true);
      expect(attackHasCorner({ armed: true, interact: true, threat })).toBe(true);
    }
    // Unarmed beside something to use, calm: Use takes the corner.
    expect(attackHasCorner({ armed: false, interact: true, threat: false })).toBe(false);
    // In a fight (#393): Attack keeps the corner beside a pack, a cooler or a pile; Use is small.
    expect(attackHasCorner({ armed: false, interact: true, threat: true })).toBe(true);
    // Reviving with no foe within reach may keep it; with one in reach, Attack again.
    expect(attackHasCorner({ armed: false, interact: true, threat: true, reviveCalm: true })).toBe(
      false,
    );
    expect(attackHasCorner({ armed: false, interact: true, threat: true, reviveCalm: false })).toBe(
      true,
    );
    // Unarmed, a threat near and nothing to use: a dead Use never pushes Attack aside.
    expect(attackHasCorner({ armed: false, interact: false, threat: true })).toBe(true);
    // Calm, unarmed, nothing to use: Attack is not shown, so the dim Use keeps the spot.
    expect(attackHasCorner({ armed: false, interact: false, threat: false })).toBe(false);
  });

  it('follows the weapon in hand', () => {
    const s = new SlotSwap(false);
    expect(s.swapped).toBe(true); // unarmed: Use in the corner
    expect(s.update(true, false, 1000)).toBe(true);
    expect(s.swapped).toBe(false);
    expect(s.update(true, false, 2000)).toBe(false);
  });

  it('never swaps under a finger that is down, and swaps once it lifts', () => {
    const s = new SlotSwap(true);
    expect(s.update(false, true, 1000)).toBe(false);
    expect(s.swapped).toBe(false);
    expect(s.update(false, true, 1100)).toBe(false);
    expect(s.update(false, false, 1200)).toBe(true);
    expect(s.swapped).toBe(true);
  });

  it(`ignores presses on either for ${SLOT_SWAP_LOCKOUT_MS} ms after a swap, and nothing else`, () => {
    const s = new SlotSwap(false);
    expect(s.accepts('attack', 0)).toBe(true);
    s.update(true, false, 1000);
    for (const id of ['attack', 'interact']) {
      expect(s.accepts(id, 1000)).toBe(false);
      expect(s.accepts(id, 1000 + SLOT_SWAP_LOCKOUT_MS - 1)).toBe(false);
      expect(s.accepts(id, 1000 + SLOT_SWAP_LOCKOUT_MS)).toBe(true);
    }
    expect(s.accepts('jump', 1000)).toBe(true);
  });

  it("shows what Use will do by the target's kind", () => {
    expect(useIcon('RESOURCE_NODE')).toBe('gather');
    expect(useIcon('CONTAINER')).toBe('search');
    expect(useIcon('WORLD_ITEM')).toBe('pickUp');
    expect(useIcon('STASH')).toBe('interact');
    expect(useIcon(null)).toBe('interact');
  });

  it('FEED and USE, STRIP and GATHER each have their own glyph (#397 blind review of 2ec8df25)', () => {
    expect(useIcon('CAMPFIRE')).toBe('feed');
    expect(useIcon('RESOURCE_NODE', 'FIBER_PATCH')).toBe('strip');
    expect(useIcon('RESOURCE_NODE', 'WOOD_PILE')).toBe('gather');
    const glyphs = ['interact', 'feed', 'gather', 'strip'].map((n) => CARVED[n as never]);
    expect(new Set(glyphs).size).toBe(4);
  });

  it("CHOP shows an axe, by the node's tool kind (#397 blind review of 8bf8fb88, should 6)", () => {
    expect(useIcon('RESOURCE_NODE', 'LOG', 'CHOPPING')).toBe('chop');
    // A node worked by hand (an axe only speeds up the deadfall: its verb is Gather), or with
    // another tool, keeps its glyph.
    expect(useIcon('RESOURCE_NODE', 'WOOD_PILE')).toBe('gather');
    expect(useIcon('RESOURCE_NODE', 'STONE_PILE', 'PRYING')).toBe('gather');
    expect(useIcon('RESOURCE_NODE', 'FIBER_PATCH')).toBe('strip');
    expect(CARVED.chop).not.toBe(CARVED.gather);
  });
});

describe('BLOCK shows near a foe or one coming for the player (#296 round 3)', () => {
  const ME = 1;
  function state(entities: Record<number, EntityState>): ClientGameState {
    return {
      ...INITIAL_GAME_STATE,
      localEntityId: ME,
      entities: { [ME]: { kind: 'PLAYER', transform: { x: 0, y: 0, z: 0, yaw: 0 } }, ...entities },
    } as ClientGameState;
  }
  const enemy = (x: number, z: number, vx = 0, vz = 0): EntityState =>
    ({
      kind: 'ENEMY',
      transform: { x, y: 0, z, yaw: 0 },
      velocity: { x: vx, y: 0, z: vz },
    }) as EntityState;
  afterEach(() => resetThreatMemory());

  it('near: within 12 m', () => {
    expect(selectThreat(state({ 2: enemy(0, 11) }))).toBe(true);
    expect(selectThreat(state({ 2: enemy(0, 20) }))).toBe(false);
  });

  it('closing: running at the player from within 25 m, not walking past or away', () => {
    expect(closingOn(enemy(0, 20, 0, -3), 0, 0)).toBe(true);
    expect(closingOn(enemy(0, 20, 3, 0), 0, 0)).toBe(false); // across
    expect(closingOn(enemy(0, 20, 0, 3), 0, 0)).toBe(false); // away
    expect(closingOn(enemy(0, 20, 0, -0.5), 0, 0)).toBe(false); // ambling
    expect(closingOn(enemy(0, AWARE_RANGE + 1, 0, -3), 0, 0)).toBe(false);
    expect(selectThreat(state({ 2: enemy(0, 20, 0, -3) }))).toBe(true);
  });

  it('called: a pack call naming the player, for a while, while within 25 m', () => {
    const call = {
      type: 'ENEMY_ALERTED',
      tick: 1,
      entityId: 2,
      targetId: ME,
      alerted: [3],
    } as unknown as SimEvent;
    receiveThreatEvents([call], ME, 1000);
    const s = state({ 2: enemy(0, 20), 3: enemy(0, 24) });
    expect(selectThreat(s, 1000 + CALLED_MS)).toBe(true);
    expect(selectThreat(s, 1000 + CALLED_MS + 1)).toBe(false);
    expect(selectThreat(state({ 3: enemy(0, 30) }), 1500)).toBe(false);
    // A call on someone else doesn't count.
    resetThreatMemory();
    receiveThreatEvents([{ ...call, targetId: 7 } as SimEvent], ME, 1000);
    expect(selectThreat(s, 1500)).toBe(false);
  });

  it('reads pack calls at a time that moves only when one starts or runs out (#393)', () => {
    // A store selector must answer the same for the same state: with the clock read inside it,
    // two reads of one state could disagree. React reads at `threatNow()` instead.
    vi.useFakeTimers();
    try {
      resetThreatMemory();
      const call = {
        type: 'ENEMY_ALERTED',
        tick: 1,
        entityId: 2,
        targetId: ME,
        alerted: [],
      } as unknown as SimEvent;
      const s = state({ 2: enemy(0, 20) });
      const start = performance.now();
      receiveThreatEvents([call], ME, start);
      expect(threatNow()).toBe(start);
      expect(selectThreat(s, threatNow())).toBe(true);
      // Time passes, past the call's end: until the timer says so, every read agrees.
      vi.setSystemTime(Date.now() + CALLED_MS + 500);
      expect(selectThreat(s, threatNow())).toBe(true);
      expect(selectThreat(s, threatNow())).toBe(true);
      // The call runs out: the time moves once, past its end, and the threat goes.
      vi.advanceTimersByTime(CALLED_MS + 1);
      expect(threatNow()).toBeGreaterThan(start + CALLED_MS);
      expect(selectThreat(s, threatNow())).toBe(false);
    } finally {
      vi.useRealTimers();
      resetThreatMemory();
    }
  });
});
