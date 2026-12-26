/**
 * The crafting screen (#307): what it lists and how, from content and the authority's state; the
 * store of known recipes; the craft channel's label and notices. Nothing here decides a craft.
 */
import { ChihuahuaType, ContentRegistry, ItemType, RecipeType } from '@fch/content';
import type { Intent, ItemStackState, SimEvent } from '@fch/protocol';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { gameContent } from '../src/content';
import { craftingStore, markRecipesSeen, resetCraftingState } from '../src/state/crafting-store';
import {
  bindIntentSink,
  gameStore,
  publishEvents,
  publishGameState,
  resetGameState,
} from '../src/state/game-store';
import {
  expectChannel,
  interactionStore,
  resetInteractionState,
} from '../src/state/interaction-store';
import { CraftingView } from '../src/ui/screens/crafting/CraftingPanel';
import {
  craftList,
  craftRefusalText,
  formatSeconds,
  hintFor,
  listNames,
  makeLabel,
  makeNote,
  makesLine,
  needLine,
  readyLine,
  statusLine,
} from '../src/ui/screens/crafting/crafting-model';
import {
  InventoryView,
  type InventoryViewProps,
} from '../src/ui/screens/inventory/InventoryScreen';

const ME = 7;
const ev = (e: Record<string, unknown>) => ({ tick: 1, ...e }) as unknown as SimEvent;
let nextInstance = 1;
const stack = (itemId: string, count = 1): ItemStackState => ({
  itemId,
  count,
  instanceId: nextInstance++,
});
const content = gameContent();
const NONE = new Set<string>();

/** The game's items and chihuahuas, with these recipes in place of the game's. */
function withRecipes(recipes: readonly Record<string, unknown>[]): ContentRegistry {
  const r = new ContentRegistry().addTypes([RecipeType, ItemType, ChihuahuaType]);
  r.register(content.all(ItemType));
  r.register(content.all(ChihuahuaType));
  r.register(recipes.map((d) => RecipeType.define(d as never)));
  return r;
}

let sent: Intent[] = [];
beforeEach(() => {
  sent = [];
  let id = 0;
  bindIntentSink({
    sendIntent: (intent) => {
      sent.push(intent);
      return ++id;
    },
  });
  publishGameState({ localEntityId: ME });
});
afterEach(() => {
  bindIntentSink(null);
  resetGameState();
  resetInteractionState();
  resetCraftingState();
});

describe('the crafting list', () => {
  const known = new Set(['recipe.torch', 'recipe.work-gloves', 'recipe.camp-jacket']);

  it('counts what each known recipe needs against the pack, and puts what can be made first', () => {
    const list = craftList(
      content,
      known,
      {
        pack: [stack('item.stick', 3), stack('item.fiber', 2), stack('item.cloth', 1), null],
        stash: [],
      },
      true,
    );
    expect(list.known.map((r) => [r.id, r.status])).toEqual([
      ['recipe.torch', 'READY'],
      ['recipe.camp-jacket', 'MISSING'],
      ['recipe.work-gloves', 'MISSING'],
    ]);
    expect(list.ready).toBe(1);
    const gloves = list.known.find((r) => r.id === 'recipe.work-gloves')!;
    expect(gloves.needs.map((n) => [n.name, n.have, n.need, n.ok])).toEqual([
      ['Cloth', 1, 2, false],
      ['Fiber', 2, 2, true],
    ]);
    expect(gloves.needs.map(needLine)).toEqual(['Need 2, have 1', 'Need 2, have 2']);
    expect(gloves.missing).toEqual(['1 Cloth']);
    expect(statusLine(gloves)).toBe('Missing 1 Cloth');
    expect(list.hints).toEqual([]);
  });

  it('counts the camp stash for a campfire recipe only, and adds stacks up', () => {
    const holdings = {
      pack: [stack('item.fiber', 1), stack('item.stick', 1)],
      stash: [stack('item.cloth', 2), stack('item.fiber', 1), stack('item.fiber', 1)],
    };
    const list = craftList(content, known, holdings, true);
    const gloves = list.known.find((r) => r.id === 'recipe.work-gloves')!;
    expect(gloves.atCampfire).toBe(true);
    expect(gloves.status).toBe('READY');
    expect(gloves.needs.map((n) => n.have)).toEqual([2, 3]);
    expect(statusLine(gloves)).toBe('Ready');
    expect(makeLabel(gloves)).toBe('Make Work Gloves');
    // The torch is made by hand: the stash's fiber doesn't count.
    const torch = list.known.find((r) => r.id === 'recipe.torch')!;
    expect(torch.atCampfire).toBe(false);
    expect(torch.needs.find((n) => n.itemId === 'item.fiber')!.have).toBe(1);
    expect(torch.status).toBe('MISSING');
  });

  it('away from the campfire, a campfire recipe is never ready: its own state, words and count (#362)', () => {
    const holdings = {
      pack: [stack('item.stick', 3), stack('item.fiber', 9), stack('item.cloth', 9)],
      stash: [],
    };
    const away = craftList(content, known, holdings, false);
    expect(away.known.map((r) => [r.id, r.status])).toEqual([
      ['recipe.torch', 'READY'],
      ['recipe.camp-jacket', 'ELSEWHERE'],
      ['recipe.work-gloves', 'ELSEWHERE'],
    ]);
    expect([away.ready, away.atCampfire]).toEqual([1, 2]);
    expect(readyLine(away)).toBe('1 ready here, 2 at the campfire');
    const gloves = away.known.find((r) => r.id === 'recipe.work-gloves')!;
    expect(statusLine(gloves)).toBe('Needs the campfire');
    expect(makeLabel(gloves)).toBe('Needs the campfire');
    expect(makeNote(gloves)).toBe('Go to the campfire to make this.');

    const there = craftList(content, known, holdings, true);
    expect([there.ready, there.atCampfire]).toEqual([3, 0]);
    expect(readyLine(there)).toBe('3 of 3 ready');
    // Short of something is short of something, wherever the player is.
    const short = craftList(content, known, { pack: [stack('item.cloth', 1)], stash: [] }, false);
    expect(short.known.find((r) => r.id === 'recipe.work-gloves')!.status).toBe('MISSING');
  });

  it('hints at recipes not known yet, never naming them or what they make', () => {
    const list = craftList(content, new Set(['recipe.torch']), { pack: [], stash: [] }, true);
    expect(list.known.map((r) => r.id)).toEqual(['recipe.torch']);
    // Gloves and jacket are both learnt from cloth and fiber: one line for the two.
    expect(list.hints).toEqual([
      {
        ids: ['recipe.camp-jacket', 'recipe.work-gloves'],
        text: 'Carry Cloth and Fiber together to discover two recipes.',
      },
    ]);
    const text = list.hints.map((h) => h.text).join(' ');
    expect(text).not.toMatch(/Gloves|Jacket/);
  });

  it('hints at each way of learning, and only at chihuahua recipes a chihuahua really teaches', () => {
    const fixtures = withRecipes([
      {
        id: 'recipe.fx-note',
        inputs: [{ item: 'item.stick', count: 1 }],
        outputs: [{ item: 'item.torch', count: 1 }],
        seconds: 1,
        unlock: { kind: 'NOTE', note: 'item.cloth' },
      },
      {
        id: 'recipe.fx-pup',
        inputs: [{ item: 'item.stick', count: 1 }],
        outputs: [{ item: 'item.torch', count: 1 }],
        seconds: 1,
        unlock: { kind: 'CHIHUAHUA' },
      },
      {
        id: 'recipe.fx-mats',
        inputs: [{ item: 'item.bone', count: 1 }],
        outputs: [{ item: 'item.torch', count: 1 }],
        seconds: 1,
        unlock: { kind: 'MATERIALS', items: ['item.bone', 'item.stone', 'item.wood'] },
      },
    ]);
    const list = craftList(fixtures, NONE, { pack: [], stash: [] }, true);
    expect(list.hints.map((h) => h.text)).toEqual([
      'Carry Bone, Stone and Wood together to discover a recipe.',
      'Find a note somewhere in the forest to discover a recipe.',
    ]);
    const pup = fixtures.get(RecipeType, 'recipe.fx-pup')!;
    expect(hintFor(fixtures, pup)).toBe('A chihuahua could teach you a recipe.');
    expect(hintFor(fixtures, pup, 3)).toBe('A chihuahua could teach you three recipes.');
  });

  it('says why a known recipe is locked (a camp structure, a chihuahua in the party)', () => {
    const fixtures = withRecipes([
      {
        id: 'recipe.fx-built',
        inputs: [{ item: 'item.stick', count: 1 }],
        outputs: [{ item: 'item.torch', count: 1 }],
        seconds: 1,
        unlock: { kind: 'START' },
        requiresStructure: 'structure.workbench',
      },
      {
        id: 'recipe.fx-role',
        name: 'Scout Torch',
        inputs: [{ item: 'item.stick', count: 1 }],
        outputs: [{ item: 'item.torch', count: 2 }],
        seconds: 45,
        unlock: { kind: 'START' },
        requiresChihuahua: { role: 'SCOUT' },
      },
    ]);
    const list = craftList(
      fixtures,
      new Set(['recipe.fx-built', 'recipe.fx-role']),
      { pack: [stack('item.stick', 5)], stash: [] },
      true,
    );
    expect(list.known.map((r) => [r.name, r.status, r.locked])).toEqual([
      ['Scout Torch', 'LOCKED', 'Needs a scout chihuahua in your party'],
      ['Torch', 'LOCKED', 'Needs something built at camp first'],
    ]);
    expect(list.ready).toBe(0);
    expect(makesLine(list.known[0]!)).toBe('Makes 2 Torch · takes 45 seconds');
    expect(makesLine(list.known[1]!)).toBe('Takes 1 second');
  });

  it('words lists, times and refusals', () => {
    expect(listNames(['Cloth'])).toBe('Cloth');
    expect(listNames(['Bone', 'Cloth', 'Fiber'])).toBe('Bone, Cloth and Fiber');
    expect(formatSeconds(3)).toBe('3 seconds');
    expect(formatSeconds(1)).toBe('1 second');
    expect(formatSeconds(60)).toBe('1 minute');
    expect(formatSeconds(75)).toBe('1 minute 15 seconds');
    expect(craftRefusalText('MISSING_MATERIALS')).toBe('You’re missing something for this');
    expect(craftRefusalText('OUT_OF_RANGE')).toBe('Make this at the campfire');
    expect(craftRefusalText('NEEDS_STATION')).toBe('Make this at the campfire');
    expect(craftRefusalText('SOMETHING_NEW')).toBe('Can’t make that now');
  });
});

describe('the crafting store', () => {
  it('is null until the authority says what is known, and marks what was learnt since', () => {
    expect(craftingStore.getState().known).toBeNull();
    publishEvents([
      ev({
        type: 'RECIPES_KNOWN',
        entityId: ME,
        recipeIds: ['recipe.torch'],
        learned: [],
        full: true,
      }),
    ]);
    expect([...craftingStore.getState().known!]).toEqual(['recipe.torch']);
    expect(craftingStore.getState().fresh.size).toBe(0);
    publishEvents([
      ev({
        type: 'RECIPES_KNOWN',
        entityId: ME,
        recipeIds: ['recipe.torch', 'recipe.work-gloves'],
        learned: ['recipe.work-gloves'],
      }),
    ]);
    expect([...craftingStore.getState().fresh]).toEqual(['recipe.work-gloves']);
    // Said on its own, not as the prompt's notice (#362: never on top of a craft's progress).
    expect(interactionStore.getState().learnt).toMatchObject({ count: 1 });
    expect(interactionStore.getState().notice).toBeNull();
    markRecipesSeen();
    expect(craftingStore.getState().fresh.size).toBe(0);
    // Someone else's recipes are theirs.
    publishEvents([
      ev({ type: 'RECIPES_KNOWN', entityId: 99, recipeIds: [], learned: [], full: true }),
    ]);
    expect(craftingStore.getState().known!.size).toBe(2);
  });

  it('knows whether the player is at the campfire only from the authority (#362)', () => {
    expect(craftingStore.getState().atCampfire).toBe(false);
    publishEvents([ev({ type: 'CRAFT_PLACE', entityId: ME, atCampfire: true })]);
    expect(craftingStore.getState().atCampfire).toBe(true);
    publishEvents([ev({ type: 'CRAFT_PLACE', entityId: 99, atCampfire: false })]);
    expect(craftingStore.getState().atCampfire).toBe(true);
    publishEvents([ev({ type: 'CRAFT_PLACE', entityId: ME, atCampfire: false })]);
    expect(craftingStore.getState().atCampfire).toBe(false);
  });
});

describe('the craft channel', () => {
  it('names a craft the screen asked for, and says what it made', () => {
    expectChannel('CRAFT', 'Making Torch', 'item.torch');
    publishEvents([
      ev({
        type: 'INTERACTION_STARTED',
        entityId: ME,
        target: { kind: 'CRAFT', id: 0 },
        durationMs: 3000,
      }),
    ]);
    expect(interactionStore.getState().channel).toMatchObject({
      label: 'Making Torch',
      durationMs: 3000,
      itemId: 'item.torch',
    });
    expect(interactionStore.getState().madeCount).toBe(0);
    publishEvents([
      ev({
        type: 'CRAFTED',
        entityId: ME,
        recipeId: 'recipe.torch',
        made: [{ itemId: 'item.torch', count: 1 }],
        dropped: [],
        used: [],
      }),
    ]);
    expect(interactionStore.getState().notice).toMatchObject({
      text: 'Torch',
      tone: 'MADE',
      itemId: 'item.torch',
    });
    // The backpack button pulses.
    expect(interactionStore.getState().madeCount).toBe(1);
  });
});

describe('the crafting tab', () => {
  const view = (props: Partial<InventoryViewProps>) =>
    renderToStaticMarkup(
      <InventoryView
        inventory={{
          capacity: 4,
          slots: [stack('item.stick'), stack('item.fiber', 2), null, null],
        }}
        equipment={null}
        stats={null}
        mode="SINGLE_PLAYER"
        paused
        lastRefusal={null}
        {...props}
      />,
    );

  it('is there only where the game has crafting, with how many can be made', () => {
    expect(view({})).not.toContain('data-testid="tab-craft"');
    const html = view({ knownRecipes: new Set(['recipe.torch']) });
    expect(html).toContain('data-testid="tab-craft"');
    // The badge says what it counts.
    expect(html).toMatch(/data-testid="craft-badge"[^>]*>1 ready</);
    expect(html).toContain('aria-label="1 recipe ready to make here"');
    expect(html).toContain('data-testid="inventory-grid"');
  });

  it('opens on the crafting tab when asked, in place of the pack', () => {
    const html = view({
      initialTab: 'CRAFT',
      knownRecipes: new Set(['recipe.torch']),
      craftingPanel: (pack) => (
        <CraftingView
          inventory={pack}
          stash={null}
          known={new Set(['recipe.torch'])}
          fresh={new Set()}
          atCampfire={false}
          lastRefusal={null}
          crafting={false}
        />
      ),
    });
    expect(html).toContain('>Crafting<');
    expect(html).toContain('data-testid="crafting"');
    expect(html).toMatch(
      /<div[^>]*hidden=""[^>]*role="application"|role="application"[^>]*hidden=""/,
    );
  });

  it('lists recipes with their needs and Make, and sends nothing until Make', () => {
    const html = renderToStaticMarkup(
      <CraftingView
        inventory={{ capacity: 2, slots: [stack('item.stick'), null] }}
        stash={{ capacity: 2, slots: [stack('item.fiber', 5), null] }}
        known={new Set(['recipe.torch'])}
        fresh={new Set(['recipe.torch'])}
        atCampfire={false}
        lastRefusal={null}
        crafting={false}
      />,
    );
    expect(html).toContain('data-testid="recipe-recipe.torch"');
    expect(html).toContain('data-status="MISSING"');
    expect(html).toContain('Missing 2 Fiber');
    expect(html).toMatch(/data-testid="craft-make"[^>]*disabled/);
    expect(html).toContain('data-testid="recipe-hint"');
    expect(html).not.toContain('Work Gloves');
    expect(html).toContain('>New<'); // learnt since the tab last showed it
    expect(sent).toEqual([]);
    expect(gameStore.getState().lastRefusal).toBeNull();
  });
});

describe('the crafting tab away from the campfire (#362)', () => {
  const at = (atCampfire: boolean) =>
    renderToStaticMarkup(
      <CraftingView
        inventory={{
          capacity: 4,
          slots: [stack('item.cloth', 5), stack('item.fiber', 5), stack('item.stick', 1), null],
        }}
        stash={null}
        known={new Set(['recipe.torch', 'recipe.work-gloves', 'recipe.camp-jacket'])}
        fresh={new Set()}
        atCampfire={atCampfire}
        lastRefusal={null}
        crafting={false}
      />,
    );

  it('never lights a campfire recipe there: its row, header and Make say so, with a mark', () => {
    const html = at(false);
    expect(html).toContain('1 ready here, 2 at the campfire');
    expect(html).toMatch(/data-testid="recipe-recipe.camp-jacket"[^>]*data-status="ELSEWHERE"/);
    expect(html).toContain('Needs the campfire');
    expect(html).toContain('data-mark="ELSEWHERE"');
    // The first row (the torch) is ready here; the jacket's Make, once picked, is unlit.
    expect(html).toMatch(/data-testid="craft-make"[^>]*data-status="READY"/);
  });

  it('at the campfire they are ready, and Make says what it makes', () => {
    const html = at(true);
    expect(html).toContain('3 of 3 ready');
    expect(html).not.toContain('ELSEWHERE');
    expect(html).toContain('Moving or getting hurt stops a craft.');
  });

  it('shows each ingredient with a mark and "Need N, have M"', () => {
    const html = at(true);
    expect(html).toMatch(/Need \d+, have \d+/);
    expect(html).toContain('data-mark="READY"');
  });
});
