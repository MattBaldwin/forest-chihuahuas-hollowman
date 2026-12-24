import type { ItemStackState, SimEvent } from '@fch/protocol';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import { InteractionTargets } from '../src/scenes/gathering/interaction-targets';
import {
  gameStore,
  publishEvents,
  publishGameState,
  resetGameState,
} from '../src/state/game-store';
import { INITIAL_VIEW_STATE, viewStore } from '../src/state/view-store';
import { InventoryView } from '../src/ui/screens/inventory/InventoryScreen';
import {
  GRID_COLUMNS,
  STASH_COLUMNS,
  SHORTCUTS,
  actionForKey,
  intentForDrop,
  itemLookup,
  moveFocus,
  quickActions,
  refusalText,
  type ItemSource,
} from '../src/ui/screens/inventory/model';
import { closeStash, receiveStashEvents, setInventoryOpen } from '../src/ui/screens/inventory/open';

const items = itemLookup(gameContent());
const stack = (itemId: string, instanceId = 1, count = 1): ItemStackState => ({
  instanceId,
  itemId,
  count,
});
const inPack = (index: number, s: ItemStackState): ItemSource => ({
  kind: 'INVENTORY',
  index,
  stack: s,
});
const inStash = (index: number, s: ItemStackState): ItemSource => ({
  kind: 'STASH',
  index,
  stack: s,
});

afterEach(() => {
  resetGameState();
  viewStore.setState(INITIAL_VIEW_STATE, true);
});

describe('camp stash model: drops become stash intents (#38)', () => {
  const wood = stack('item.wood', 5, 8);

  it('stores a pack stack into the slot it is dropped on, whole', () => {
    expect(intentForDrop(inPack(2, wood), { kind: 'STASH', index: 4 }, items)).toEqual({
      intent: { type: 'STASH_DEPOSIT', itemInstanceId: 5, count: 8, toSlot: 4 },
    });
  });

  it('takes a stash stack into the pack slot it is dropped on, whole', () => {
    expect(intentForDrop(inStash(1, wood), { kind: 'INVENTORY', index: 3 }, items)).toEqual({
      intent: { type: 'STASH_WITHDRAW', itemInstanceId: 5, count: 8, toSlot: 3 },
    });
  });

  it('rearranges within the stash, and nothing happens when put back', () => {
    expect(intentForDrop(inStash(1, wood), { kind: 'STASH', index: 9 }, items)).toEqual({
      intent: { type: 'STASH_MOVE', itemInstanceId: 5, toSlot: 9 },
    });
    expect(intentForDrop(inStash(1, wood), { kind: 'STASH', index: 1 }, items)).toBeNull();
  });

  it('explains what it will not do instead of sending it', () => {
    const boots = stack('item.hiking-boots', 6);
    expect(intentForDrop(inStash(0, boots), { kind: 'EQUIPMENT', slot: 'FEET' }, items)).toEqual({
      hint: 'Take it out of the stash first',
    });
    expect(intentForDrop(inStash(0, boots), { kind: 'GROUND' }, items)).toEqual({
      hint: 'Take it out of the stash first',
    });
    const worn: ItemSource = { kind: 'EQUIPMENT', slot: 'FEET', stack: boots };
    expect(intentForDrop(worn, { kind: 'STASH', index: 0 }, items)).toEqual({
      hint: 'Take it off first',
    });
  });
});

describe('camp stash model: quick actions, keys and focus', () => {
  it('offers Store first for pack items while the stash is open, and only then', () => {
    const wood = inPack(0, stack('item.wood', 3, 6));
    const open = quickActions(wood, items, null, true).map((a) => a.id);
    expect(open.slice(0, 2)).toEqual(['STORE_ALL', 'STORE_ONE']);
    expect(quickActions(wood, items, null).map((a) => a.id)).not.toContain('STORE_ALL');
    const one = quickActions(inPack(0, stack('item.torch', 2)), items, null, true);
    expect(one[0]).toMatchObject({
      label: 'Store',
      intent: { type: 'STASH_DEPOSIT', itemInstanceId: 2, count: 1 },
    });
    expect(one.map((a) => a.id)).not.toContain('STORE_ONE');
  });

  it('offers only Take for stash items', () => {
    const actions = quickActions(inStash(4, stack('item.stone', 9, 5)), items, null, true);
    expect(actions.map((a) => a.id)).toEqual(['TAKE_ALL', 'TAKE_ONE']);
    expect(actions[0]!.intent).toEqual({ type: 'STASH_WITHDRAW', itemInstanceId: 9, count: 5 });
    expect(actions[1]!.intent).toEqual({ type: 'STASH_WITHDRAW', itemInstanceId: 9, count: 1 });
  });

  it('T stores or takes, ⇧T one unit, and the shortcut is documented', () => {
    const store = quickActions(inPack(0, stack('item.wood', 3, 6)), items, null, true);
    expect(actionForKey(store, 't', false)?.id).toBe('STORE_ALL');
    expect(actionForKey(store, 'T', true)?.id).toBe('STORE_ONE');
    const take = quickActions(inStash(0, stack('item.wood', 3, 6)), items, null, true);
    expect(actionForKey(take, 't', false)?.id).toBe('TAKE_ALL');
    expect(actionForKey(take, 't', true)?.id).toBe('TAKE_ONE');
    expect(SHORTCUTS.some((s) => s.keys === 'T')).toBe(true);
    expect(refusalText('STASH_FULL')).toBe('The stash is full');
    expect(refusalText('OUT_OF_REACH')).toBe('Too far from the stash');
  });

  it('moves keyboard focus across the pack and the stash, row for row', () => {
    const pack = 20;
    const stash = 30;
    const right = (index: number) => moveFocus({ kind: 'INVENTORY', index }, 'RIGHT', pack, stash);
    expect(right(0)).toEqual({ kind: 'INVENTORY', index: 1 });
    // The last pack column steps into the first stash column of the same row.
    expect(right(GRID_COLUMNS - 1)).toEqual({ kind: 'STASH', index: 0 });
    expect(right(2 * GRID_COLUMNS - 1)).toEqual({ kind: 'STASH', index: STASH_COLUMNS });
    // And back.
    expect(moveFocus({ kind: 'STASH', index: STASH_COLUMNS }, 'LEFT', pack, stash)).toEqual({
      kind: 'INVENTORY',
      index: 2 * GRID_COLUMNS - 1,
    });
    // The stash's last row is below the pack's: going left clamps to the pack's last row.
    expect(moveFocus({ kind: 'STASH', index: 24 }, 'LEFT', pack, stash)).toEqual({
      kind: 'INVENTORY',
      index: pack - 1,
    });
    expect(moveFocus({ kind: 'STASH', index: 3 }, 'DOWN', pack, stash)).toEqual({
      kind: 'STASH',
      index: 3 + STASH_COLUMNS,
    });
    // Edges stay put.
    expect(moveFocus({ kind: 'STASH', index: 5 }, 'RIGHT', pack, stash)).toEqual({
      kind: 'STASH',
      index: 5,
    });
    expect(moveFocus({ kind: 'STASH', index: 27 }, 'DOWN', pack, stash)).toEqual({
      kind: 'STASH',
      index: 27,
    });
    // Without the stash the old board applies, and a stale stash cell goes home.
    expect(moveFocus({ kind: 'STASH', index: 3 }, 'UP', pack)).toEqual({
      kind: 'INVENTORY',
      index: 0,
    });
  });
});

describe('the store and the stash view', () => {
  const stashEvent = (inventory = { capacity: 2, slots: [stack('item.wood', 7, 4), null] }) =>
    ({
      type: 'STASH_CHANGED',
      tick: 3,
      entityId: 1,
      reason: 'DEPOSITED',
      by: 9,
      position: { x: -2.6, y: 0.1, z: 2.4 },
      radius: 0.45,
      inventory,
    }) satisfies SimEvent;

  it('keeps every player’s view of the shared stash (public events)', () => {
    publishGameState({ localEntityId: 4 });
    publishEvents([stashEvent()]);
    expect(gameStore.getState().stash).toEqual({
      id: 1,
      position: { x: -2.6, y: 0.1, z: 2.4 },
      radius: 0.45,
      inventory: stashEvent().inventory,
    });
    // Nobody's pack changes from a stash event.
    expect(gameStore.getState().inventory).toBeNull();
  });

  it('opens the inventory with the stash when the authority says I opened it', () => {
    publishGameState({ localEntityId: 4 });
    receiveStashEvents([{ type: 'STASH_OPENED', tick: 1, entityId: 5, stashId: 1 }]);
    expect(viewStore.getState().stashOpen).toBe(false);
    receiveStashEvents([
      { type: 'STASH_OPENED', tick: 1, entityId: 4, stashId: 1, audience: 'me' },
    ]);
    expect(viewStore.getState()).toMatchObject({ inventoryOpen: true, stashOpen: true });
    closeStash();
    expect(viewStore.getState()).toMatchObject({ inventoryOpen: true, stashOpen: false });
    receiveStashEvents([{ type: 'STASH_OPENED', tick: 2, entityId: 4, stashId: 1 }]);
    setInventoryOpen(false);
    expect(viewStore.getState()).toMatchObject({ inventoryOpen: false, stashOpen: false });
  });

  it('offers the stash to a player looking at it, and nothing out of reach', () => {
    const targets = new InteractionTargets({ nodes: [], content: gameContent(), nodeDefs: [] });
    const base = {
      x: 0,
      z: 0,
      yaw: 0,
      depleted: new Set<number>(),
      mainHand: undefined,
      items: [],
      item: () => undefined,
    };
    // Forward is −z: the stash 1.5 m ahead.
    const ahead = { id: 1, x: 0, z: -1.5, radius: 0.45 };
    const prompt = targets.pick({ ...base, stash: ahead });
    expect(prompt).toEqual({ target: { kind: 'STASH', id: 1 }, verb: 'Open', name: 'Camp stash' });
    expect(targets.pick({ ...base, stash: ahead })).toBe(prompt);
    expect(targets.pick({ ...base, stash: { ...ahead, z: -5 } })).toBeNull();
    expect(targets.pick({ ...base, stash: null })).toBeNull();
  });

  it('shows the stash beside the pack in place of the paper doll', () => {
    const html = renderToStaticMarkup(
      <InventoryView
        inventory={{ capacity: 2, slots: [stack('item.stone', 2, 3), null] }}
        equipment={null}
        stats={null}
        mode="MULTIPLAYER"
        paused={false}
        lastRefusal={null}
        stash={{ capacity: 3, slots: [null, stack('item.wood', 7, 4), null] }}
      />,
    );
    expect(html).toContain('Camp stash');
    expect(html).toContain('data-testid="stash-grid"');
    expect(html).toContain('data-testid="stash-1"');
    expect(html).toContain('data-drop="st-2"');
    expect(html).toContain('1 / 3');
    expect(html).not.toContain('data-testid="paper-doll"');
    expect(html).not.toContain('data-testid="drop-ground"');
    const plain = renderToStaticMarkup(
      <InventoryView
        inventory={{ capacity: 1, slots: [null] }}
        equipment={null}
        stats={null}
        mode="SINGLE_PLAYER"
        paused
        lastRefusal={null}
      />,
    );
    expect(plain).toContain('data-testid="paper-doll"');
    expect(plain).not.toContain('stash-grid');
  });
});
