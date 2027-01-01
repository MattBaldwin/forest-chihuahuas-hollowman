import { ItemType } from '@fch/content';
import {
  PROTOCOL_VERSION,
  emptyInput,
  type EquipmentState,
  type EventsMessage,
  type InputCommand,
  type Intent,
  type IntentResultMessage,
  type ItemStackState,
  type ServerMessage,
  type SimEvent,
  type SnapshotMessage,
  type WelcomeMessage,
} from '@fch/protocol';
import * as simModule from '@fch/sim';
import { testStaticWorld } from '@fch/sim/test-arena';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { gameContent } from '../src/content';
import { GameSession } from '../src/net/game-session';
import { LOCAL_PLAYER_ID, LocalGameHost } from '../src/net/local-host';
import { starterKit, wantsStarterKit } from '../src/net/starter-kit';
import type { GameTransport } from '../src/net/transport';
import {
  bindIntentSink,
  gameStore,
  publishEvents,
  publishGameState,
  publishIntentResult,
  requestPause,
  resetGameState,
} from '../src/state/game-store';
import { INITIAL_VIEW_STATE, viewStore } from '../src/state/view-store';
import {
  InventoryView,
  ItemCard,
  type InventoryViewProps,
} from '../src/ui/screens/inventory/InventoryScreen';
import {
  GRID_COLUMNS,
  SHORTCUTS,
  actionForKey,
  compareItems,
  comparisonPlan,
  equipTarget,
  intentForDrop,
  itemLookup,
  moveFocus,
  quickActions,
  refusalText,
  type ItemSource,
} from '../src/ui/screens/inventory/model';
import { setInventoryOpen, toggleInventory } from '../src/ui/screens/inventory/open';

const items = itemLookup(gameContent());
const stack = (itemId: string, instanceId = 1, count = 1): ItemStackState => ({
  instanceId,
  itemId,
  count,
});
const inv = (index: number, s: ItemStackState): ItemSource => ({
  kind: 'INVENTORY',
  index,
  stack: s,
});
const emptyEquipment = (): EquipmentState => ({
  HEAD: null,
  BODY: null,
  HANDS: null,
  FEET: null,
  MAIN_HAND: null,
  OFF_HAND: null,
  TRINKET_1: null,
  TRINKET_2: null,
});

describe('inventory model: drops become intents', () => {
  const jacket = stack('item.camp-jacket', 4);

  it('moves within the pack, and nothing happens when put back where it was', () => {
    expect(intentForDrop(inv(2, jacket), { kind: 'INVENTORY', index: 7 }, items)).toEqual({
      intent: { type: 'MOVE_ITEM', itemInstanceId: 4, toSlot: 7 },
    });
    expect(intentForDrop(inv(2, jacket), { kind: 'INVENTORY', index: 2 }, items)).toBeNull();
  });

  it('equips into a matching slot, and explains a wrong one without sending anything', () => {
    expect(intentForDrop(inv(2, jacket), { kind: 'EQUIPMENT', slot: 'BODY' }, items)).toEqual({
      intent: { type: 'EQUIP', itemInstanceId: 4, slot: 'BODY' },
    });
    expect(intentForDrop(inv(2, jacket), { kind: 'EQUIPMENT', slot: 'HEAD' }, items)).toEqual({
      hint: 'That goes in body',
    });
    expect(
      intentForDrop(inv(0, stack('item.wood')), { kind: 'EQUIPMENT', slot: 'HEAD' }, items),
    ).toEqual({ hint: "That can't be worn" });
    // Either trinket slot takes a trinket.
    expect(
      intentForDrop(
        inv(0, stack('item.lucky-acorn', 9)),
        { kind: 'EQUIPMENT', slot: 'TRINKET_2' },
        items,
      ),
    ).toEqual({ intent: { type: 'EQUIP', itemInstanceId: 9, slot: 'TRINKET_2' } });
  });

  it('unequips onto the pack, drops a whole stack on the ground, never drops worn gear', () => {
    const worn: ItemSource = { kind: 'EQUIPMENT', slot: 'BODY', stack: jacket };
    expect(intentForDrop(worn, { kind: 'INVENTORY', index: 3 }, items)).toEqual({
      intent: { type: 'UNEQUIP', slot: 'BODY' },
    });
    expect(intentForDrop(worn, { kind: 'EQUIPMENT', slot: 'BODY' }, items)).toBeNull();
    expect(intentForDrop(worn, { kind: 'GROUND' }, items)).toHaveProperty('hint');
    expect(intentForDrop(inv(1, stack('item.wood', 5, 4)), { kind: 'GROUND' }, items)).toEqual({
      intent: { type: 'DROP_ITEM', itemInstanceId: 5, count: 4 },
    });
  });
});

describe('inventory model: quick actions and shortcuts', () => {
  it('offers use, split and drops for a consumable stack', () => {
    const actions = quickActions(inv(0, stack('item.marshmallow', 3, 5)), items, emptyEquipment());
    expect(actions.map((a) => a.id)).toEqual(['USE', 'SPLIT', 'DROP_ONE', 'DROP_ALL']);
    expect(actions.find((a) => a.id === 'SPLIT')?.intent).toEqual({
      type: 'SPLIT_STACK',
      itemInstanceId: 3,
      count: 2,
    });
    expect(actionForKey(actions, 'u', false)?.id).toBe('USE');
    expect(actionForKey(actions, 'X', true)?.id).toBe('DROP_ONE');
    expect(actionForKey(actions, 'x', false)?.id).toBe('DROP_ALL');
    expect(actionForKey(actions, 'e', false)).toBeUndefined(); // not gear
  });

  it('equips gear into the first free trinket slot, and E unequips worn gear', () => {
    const eq = { ...emptyEquipment(), TRINKET_1: stack('item.lucky-acorn', 1) };
    const actions = quickActions(inv(0, stack('item.lucky-acorn', 2)), items, eq);
    expect(actions[0]).toMatchObject({
      id: 'EQUIP',
      intent: { type: 'EQUIP', itemInstanceId: 2, slot: 'TRINKET_2' },
    });
    const worn: ItemSource = {
      kind: 'EQUIPMENT',
      slot: 'TRINKET_1',
      stack: stack('item.lucky-acorn', 1),
    };
    const off = quickActions(worn, items, eq);
    expect(actionForKey(off, 'e', false)?.intent).toEqual({ type: 'UNEQUIP', slot: 'TRINKET_1' });
    expect(equipTarget(items('item.wood'), eq)).toBeNull();
  });

  it('documents every shortcut it handles', () => {
    const keys = SHORTCUTS.map((s) => s.keys).join(' ');
    for (const k of ['I', 'Enter', 'E', 'U', 'S', 'X', 'Esc', 'Arrows', 'Shift+F10']) {
      expect(keys).toContain(k);
    }
  });

  it('explains refusals in words', () => {
    expect(refusalText('INVENTORY_FULL')).toBe('No room in your pack');
    expect(refusalText('SOMETHING_NEW')).toBe('That didn’t work');
  });
});

describe('inventory model: comparison', () => {
  it('compares stats and modifiers with the equipped item; higher is better', () => {
    const rows = compareItems(items('item.splitting-maul'), items('item.torch'));
    const damage = rows.find((r) => r.key === 'DAMAGE')!;
    expect(damage).toMatchObject({ from: '4', to: '14', better: true });
    const light = rows.find((r) => r.key === 'LIGHT_RADIUS')!;
    expect(light).toMatchObject({ from: '8 m', to: '—', better: false });
    // The maul's −5% move speed is a modifier row.
    expect(rows.find((r) => r.key === 'MOVE_SPEED:MULTIPLY')).toMatchObject({
      to: '−5%',
      better: false,
    });
    expect(
      compareItems(items('item.camp-jacket'), items('item.camp-jacket'))[0]?.better,
    ).toBeNull();
  });

  it('notes what else comes off for two-handed gear', () => {
    const eq = {
      ...emptyEquipment(),
      MAIN_HAND: stack('item.splitting-maul', 1),
    };
    const torch = comparisonPlan(items('item.torch'), eq, items)!;
    expect(torch).toMatchObject({ slot: 'OFF_HAND', current: null });
    expect(torch.alsoRemoved?.itemId).toBe('item.splitting-maul');
    const withTorch = { ...emptyEquipment(), OFF_HAND: stack('item.torch', 2) };
    expect(
      comparisonPlan(items('item.splitting-maul'), withTorch, items)?.alsoRemoved?.itemId,
    ).toBe('item.torch');
    expect(comparisonPlan(items('item.wood'), eq, items)).toBeNull();
  });
});

describe('inventory model: keyboard focus', () => {
  it('moves across the doll and the pack grid', () => {
    const start = { kind: 'INVENTORY', index: 0 } as const;
    expect(moveFocus(start, 'RIGHT', 20)).toEqual({ kind: 'INVENTORY', index: 1 });
    expect(moveFocus(start, 'DOWN', 20)).toEqual({ kind: 'INVENTORY', index: GRID_COLUMNS });
    expect(moveFocus(start, 'UP', 20)).toEqual(start); // edge
    expect(moveFocus(start, 'LEFT', 20)).toEqual({ kind: 'EQUIPMENT', slot: 'MAIN_HAND' });
    expect(moveFocus({ kind: 'EQUIPMENT', slot: 'MAIN_HAND' }, 'LEFT', 20)).toEqual({
      kind: 'EQUIPMENT',
      slot: 'HEAD',
    });
    expect(moveFocus({ kind: 'EQUIPMENT', slot: 'TRINKET_2' }, 'RIGHT', 20)).toEqual({
      kind: 'INVENTORY',
      index: 15,
    });
    // A taller pack than the doll: moving left from a low row lands on the doll's last row.
    expect(moveFocus({ kind: 'INVENTORY', index: 25 }, 'LEFT', 30)).toEqual({
      kind: 'EQUIPMENT',
      slot: 'TRINKET_2',
    });
    expect(moveFocus({ kind: 'INVENTORY', index: 19 }, 'DOWN', 20)).toEqual({
      kind: 'INVENTORY',
      index: 19,
    });
  });
});

describe('starter kit (test and preview builds only)', () => {
  it('holds one of every item, a few of each stackable one, from content', () => {
    const kit = starterKit(gameContent());
    expect(kit).toHaveLength(gameContent().all(ItemType).length);
    expect(kit.find((k) => k.itemId === 'item.camp-jacket')?.count).toBe(1);
    expect(kit.find((k) => k.itemId === 'item.wood')?.count).toBe(5);
  });

  it('is honoured only when allowed and asked for', () => {
    expect(wantsStarterKit('?kit=1', true)).toBe(true);
    expect(wantsStarterKit('?kit=1', false)).toBe(false);
    expect(wantsStarterKit('?quality=low', true)).toBe(false);
  });
});

/** A minimal transport for GameSession: records pauses and inputs. */
function fakeTransport(mode: WelcomeMessage['mode'], pausable: boolean) {
  const handlers = {
    event: [] as ((m: EventsMessage) => void)[],
    result: [] as ((m: IntentResultMessage) => void)[],
  };
  const pauses: boolean[] = [];
  const inputs: InputCommand[][] = [];
  const welcome: WelcomeMessage = {
    type: 'WELCOME',
    protocolVersion: PROTOCOL_VERSION,
    playerId: 'me',
    entityId: 1,
    mode,
    code: mode === 'MULTIPLAYER' ? 'ABCDEF' : null,
    seed: 's',
    tick: 0,
  };
  const t: GameTransport = {
    connect: async () => welcome,
    sendInput: (c) => void inputs.push([...c]),
    sendIntent: () => 1,
    onSnapshot: (_h: (m: SnapshotMessage) => void) => () => undefined,
    onEvent: (h) => {
      handlers.event.push(h);
      return () => undefined;
    },
    onIntentResult: (h) => {
      handlers.result.push(h);
      return () => undefined;
    },
    onLobby: () => () => undefined,
    onConnectionChange: () => () => undefined,
    onDisconnect: () => () => undefined,
    disconnect: () => undefined,
    ...(pausable ? { setPaused: (p: boolean) => void pauses.push(p) } : {}),
  };
  return { t, pauses, inputs, handlers };
}

/**
 * A single-player game in play: shown, so its world no longer waits (#353). The hold before it was
 * shown and its release are left out of what the test records.
 */
function inPlay(session: GameSession, pauses: boolean[]): void {
  session.worldShown();
  pauses.length = 0;
}

describe('pausing: single player only (#36)', () => {
  afterEach(() => {
    resetGameState();
    viewStore.setState(INITIAL_VIEW_STATE);
  });

  it('pauses a single-player session and holds inputs back until it resumes', async () => {
    const { t, pauses, inputs } = fakeTransport('SINGLE_PLAYER', true);
    const session = new GameSession(t, { interpolationDelayMs: 50, now: () => 0 });
    await session.start();
    inPlay(session, pauses);
    expect(gameStore.getState().mode).toBe('SINGLE_PLAYER');
    expect(requestPause(true)).toBe(true);
    expect(gameStore.getState().paused).toBe(true);
    session.sendInput(emptyInput(1, 1));
    expect(inputs).toHaveLength(0);
    expect(requestPause(false)).toBe(false);
    expect(pauses).toEqual([true, false]);
    session.sendInput(emptyInput(2, 2));
    expect(inputs).toHaveLength(1);
    session.stop();
  });

  it('never pauses multiplayer, even over a transport that could', async () => {
    const { t, pauses } = fakeTransport('MULTIPLAYER', true);
    const session = new GameSession(t, { interpolationDelayMs: 50, now: () => 0 });
    await session.start();
    expect(requestPause(true)).toBe(false);
    expect(gameStore.getState().paused).toBe(false);
    expect(pauses).toEqual([]);
    session.stop();
  });

  it('opening the inventory leaves pointer lock and pauses; closing resumes', async () => {
    const { t, pauses } = fakeTransport('SINGLE_PLAYER', true);
    const session = new GameSession(t, { interpolationDelayMs: 50, now: () => 0 });
    await session.start();
    inPlay(session, pauses);
    const doc = { pointerLockElement: {}, exitPointerLock: vi.fn() } as unknown as Document;
    setInventoryOpen(true, doc);
    expect(doc.exitPointerLock).toHaveBeenCalledOnce();
    expect(viewStore.getState().inventoryOpen).toBe(true);
    expect(gameStore.getState().paused).toBe(true);
    toggleInventory();
    expect(viewStore.getState().inventoryOpen).toBe(false);
    expect(pauses).toEqual([true, false]);
    session.stop();
  });
});

describe('the store keeps the local player’s inventory, equipment and refusals', () => {
  afterEach(() => resetGameState());

  it('takes private inventory and equipment events; ignores other entities’', () => {
    publishGameState({ localEntityId: 7 });
    const inventory = { capacity: 2, slots: [stack('item.wood', 1, 3), null] };
    const equipment = { ...emptyEquipment(), BODY: stack('item.camp-jacket', 2) };
    const events: SimEvent[] = [
      {
        type: 'INVENTORY_CHANGED',
        tick: 1,
        entityId: 7,
        reason: 'SYNC',
        inventory,
        audience: 'me',
      },
      {
        type: 'EQUIPMENT_CHANGED',
        tick: 1,
        entityId: 7,
        reason: 'SYNC',
        equipment,
        stats: { ARMOR: 2 },
        audience: 'me',
      },
      {
        type: 'INVENTORY_CHANGED',
        tick: 1,
        entityId: 9,
        reason: 'SYNC',
        inventory: { capacity: 0, slots: [] },
      },
    ];
    publishEvents(events);
    const s = gameStore.getState();
    expect(s.inventory).toBe(inventory);
    expect(s.equipment).toBe(equipment);
    expect(s.stats).toEqual({ ARMOR: 2 });
    publishIntentResult({ type: 'INTENT_RESULT', requestId: 4, ok: true });
    expect(s.lastRefusal).toBeNull();
    publishIntentResult({
      type: 'INTENT_RESULT',
      requestId: 5,
      ok: false,
      reason: 'INVENTORY_FULL',
    });
    expect(gameStore.getState().lastRefusal?.reason).toBe('INVENTORY_FULL');
  });
});

describe('InventoryView', () => {
  const view = (props: Partial<InventoryViewProps>) =>
    renderToStaticMarkup(
      <InventoryView
        inventory={null}
        equipment={null}
        stats={null}
        mode="SINGLE_PLAYER"
        paused={false}
        lastRefusal={null}
        {...props}
      />,
    );

  it('renders the doll, the pack with rarity frames, and the pause state; changes nothing itself', () => {
    const sink = { sendIntent: vi.fn(() => 1) };
    bindIntentSink(sink);
    const before = gameStore.getState();
    const html = view({
      paused: true,
      inventory: {
        capacity: 3,
        slots: [stack('item.hiking-boots', 1), null, stack('item.wood', 2, 5)],
      },
      equipment: { ...emptyEquipment(), MAIN_HAND: stack('item.splitting-maul', 3) },
      stats: { DAMAGE: 14, ARMOR: 0 },
    });
    expect(html).toContain('data-testid="paper-doll"');
    expect(html).toContain('data-testid="inv-2"');
    expect(html).toContain('data-rarity="UNCOMMON"'); // the boots
    expect(html).toContain('--rarity:var(--rarity-uncommon)');
    expect(html).toContain('Game paused');
    expect(html).toContain('Hiking Boots');
    // The off hand shows as blocked by the two-handed maul.
    expect(html).toContain('blocked by a two-handed item');
    expect(html).toContain('role="dialog"');
    expect(gameStore.getState()).toBe(before);
    expect(sink.sendIntent).not.toHaveBeenCalled();
    bindIntentSink(null);
  });

  it("says an item's price in plain words on its card (#485)", () => {
    const card = (itemId: string) =>
      renderToStaticMarkup(
        <ItemCard source={inv(0, stack(itemId))} equipment={emptyEquipment()} />,
      );
    expect(card('item.heartwood-sliver')).toContain('Your armor counts for nothing.');
    expect(card('item.drowned-mans-waders')).toContain('data-testid="item-note"');
    expect(card('item.cairnstone-coat')).toContain('data-testid="item-note"');
    // Items whose numbers say it all have no line.
    expect(card('item.hiking-boots')).not.toContain('data-testid="item-note"');
  });

  it('says the world keeps going in multiplayer', () => {
    const html = view({ mode: 'MULTIPLAYER', inventory: { capacity: 1, slots: [null] } });
    expect(html).toContain('data-mode="live"');
    expect(html).toContain('the forest doesn’t wait');
  });
});

describe('LocalGameHost pause', () => {
  it('runs no ticks while paused, still answers intents with their events, and never catches up', async () => {
    const sent: ServerMessage[] = [];
    let now = 0;
    const host = new LocalGameHost(
      {
        seed: 'test',
        displayName: 'Solo',
        staticWorld: testStaticWorld(),
        starterKit: [{ itemId: 'item.camp-jacket', count: 1 }],
      },
      (m) => sent.push(m),
      () => now,
    );
    await host.start(simModule, false);
    const events = () => sent.flatMap((m) => (m.type === 'EVENTS' ? m.events : []));
    // The kit arrives with the first sync, not as separate ADDED events.
    const sync = events().find((e) => e.type === 'INVENTORY_CHANGED');
    expect(sync).toMatchObject({ reason: 'SYNC' });
    const jacket = (sync as { inventory: { slots: (ItemStackState | null)[] } }).inventory
      .slots[0]!;
    expect(jacket.itemId).toBe('item.camp-jacket');
    expect(events().filter((e) => e.type === 'INVENTORY_CHANGED')).toHaveLength(1);

    const snapshots = () => sent.filter((m) => m.type === 'SNAPSHOT').length;
    host.setPaused(true);
    expect(host.isPaused).toBe(true);
    const before = snapshots();
    now = 5000;
    host.update();
    expect(snapshots()).toBe(before);

    const intent: Intent = { type: 'EQUIP', itemInstanceId: jacket.instanceId, slot: 'BODY' };
    host.receive({ type: 'INTENT', requestId: 1, intent });
    expect(sent.find((m) => m.type === 'INTENT_RESULT')).toMatchObject({ ok: true });
    expect(events().some((e) => e.type === 'EQUIPMENT_CHANGED' && e.reason === 'EQUIPPED')).toBe(
      true,
    );

    host.setPaused(false);
    now = 5060; // one tick after resuming, not 84 ticks of catch-up
    host.update();
    expect(snapshots()).toBe(before + 1);
    host.stop();
    expect(LOCAL_PLAYER_ID).toBe('local');
  });
});
