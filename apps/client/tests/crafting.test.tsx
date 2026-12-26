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
  makesLine,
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
    const list = craftList(content, known, {
      pack: [stack('item.stick', 3), stack('item.fiber', 2), stack('item.cloth', 1), null],
      stash: [],
    });
    expect(list.known.map((r) => [r.id, r.status])).toEqual([
      ['recipe.torch', 'READY'],
      ['recipe.camp-jacket', 'MISSING'],
      ['recipe.work-gloves', 'MISSING'],
    ]);
    expect(list.ready).toBe(1);
    const gloves = list.known.find((r) => r.id === 'recipe.work-gloves')!;
    expect(gloves.needs.map((n) => [n.name, n.have, n.need])).toEqual([
      ['Cloth', 1, 2],
      ['Fiber', 2, 2],
    ]);
    expect(gloves.missing).toEqual(['1 Cloth']);
    expect(statusLine(gloves)).toBe('Missing 1 Cloth');
    expect(list.hints).toEqual([]);
  });

  it('counts the camp stash for a campfire recipe only, and adds stacks up', () => {
    const holdings = {
      pack: [stack('item.fiber', 1), stack('item.stick', 1)],
      stash: [stack('item.cloth', 2), stack('item.fiber', 1), stack('item.fiber', 1)],
    };
    const list = craftList(content, known, holdings);
    const gloves = list.known.find((r) => r.id === 'recipe.work-gloves')!;
    expect(gloves.atCampfire).toBe(true);
    expect(gloves.status).toBe('READY');
    expect(gloves.needs.map((n) => n.have)).toEqual([2, 3]);
    expect(statusLine(gloves)).toBe('Ready to make at the campfire');
    // The torch is made by hand: the stash's fiber doesn't count.
    const torch = list.known.find((r) => r.id === 'recipe.torch')!;
    expect(torch.atCampfire).toBe(false);
    expect(torch.needs.find((n) => n.itemId === 'item.fiber')!.have).toBe(1);
    expect(torch.status).toBe('MISSING');
  });

  it('hints at recipes not known yet, never naming them or what they make', () => {
    const list = craftList(content, new Set(['recipe.torch']), { pack: [], stash: [] });
    expect(list.known.map((r) => r.id)).toEqual(['recipe.torch']);
    // Gloves and jacket are both learnt from cloth and fiber: one line for the two.
    expect(list.hints).toEqual([
      {
        ids: ['recipe.camp-jacket', 'recipe.work-gloves'],
        text: 'Two things made from Cloth and Fiber. Hold them all to work them out.',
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
    const list = craftList(fixtures, NONE, { pack: [], stash: [] });
    expect(list.hints.map((h) => h.text)).toEqual([
      'Something made from Bone, Stone and Wood. Hold them all to work it out.',
      'Something written on a note somewhere in the forest.',
    ]);
    const pup = fixtures.get(RecipeType, 'recipe.fx-pup')!;
    expect(hintFor(fixtures, pup)).toBe('Something a chihuahua could show you.');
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
    const list = craftList(fixtures, new Set(['recipe.fx-built', 'recipe.fx-role']), {
      pack: [stack('item.stick', 5)],
      stash: [],
    });
    expect(list.known.map((r) => [r.name, r.status, r.locked])).toEqual([
      ['Scout Torch', 'LOCKED', 'Needs a scout chihuahua in your party'],
      ['Torch', 'LOCKED', 'Needs something built at camp first'],
    ]);
    expect(list.ready).toBe(0);
    expect(makesLine(list.known[0]!)).toBe('Makes 2 Torch · 45 s');
    expect(makesLine(list.known[1]!)).toBe('1 s');
  });

  it('words lists, times and refusals', () => {
    expect(listNames(['Cloth'])).toBe('Cloth');
    expect(listNames(['Bone', 'Cloth', 'Fiber'])).toBe('Bone, Cloth and Fiber');
    expect(formatSeconds(3)).toBe('3 s');
    expect(formatSeconds(60)).toBe('1 min');
    expect(formatSeconds(75)).toBe('1 min 15 s');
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
    expect(interactionStore.getState().notice).toMatchObject({
      text: 'New recipe: Work Gloves',
      tone: 'GAIN',
    });
    markRecipesSeen();
    expect(craftingStore.getState().fresh.size).toBe(0);
    // Someone else's recipes are theirs.
    publishEvents([
      ev({ type: 'RECIPES_KNOWN', entityId: 99, recipeIds: [], learned: [], full: true }),
    ]);
    expect(craftingStore.getState().known!.size).toBe(2);
  });
});

describe('the craft channel', () => {
  it('names a craft the screen asked for, and says what it made', () => {
    expectChannel('CRAFT', 'Making Torch');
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
    });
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
    expect(interactionStore.getState().notice).toMatchObject({ text: '+1 Torch', tone: 'GAIN' });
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
    expect(html).toMatch(/data-testid="craft-badge"[^>]*>1</);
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
