/**
 * The crafting screen (#307), a tab of the inventory panel: the recipes the player knows, each
 * with what it needs against what they hold, and the ones they don't know yet as hints. Make
 * only sends a `CRAFT` intent; the authority decides. The craft is a channel in the world
 * (moving or being hurt stops it), so once the authority starts it the panel closes and the
 * interaction prompt shows its progress. A refusal stays on the panel, beside Make.
 */
import { resolveText, type ItemDef } from '@fch/content';
import type { IntentResultMessage, InventoryState, ItemStackState } from '@fch/protocol';
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { gameContent } from '../../../content';
import { markRecipesSeen, useCraftingState } from '../../../state/crafting-store';
import { dispatchIntent, useGameState } from '../../../state/game-store';
import { expectChannel, useInteractionState } from '../../../state/interaction-store';
import { ItemIcon } from '../inventory/icons';
import { setInventoryOpen } from '../inventory/open';
import {
  craftList,
  craftRefusalText,
  makesLine,
  statusLine,
  type KnownRecipe,
} from './crafting-model';
import styles from './CraftingPanel.module.css';

const NO_SLOTS: readonly (ItemStackState | null)[] = [];

function rarityStyle(def: ItemDef | undefined): CSSProperties | undefined {
  return def
    ? ({ '--rarity': `var(--rarity-${def.rarity.toLowerCase()})` } as CSSProperties)
    : undefined;
}

/** The crafting tab, from the stores (the pack comes from the inventory screen). */
export function CraftingPanel({ inventory }: { inventory: InventoryState | null }) {
  const known = useCraftingState((s) => s.known);
  const fresh = useCraftingState((s) => s.fresh);
  const stash = useGameState((s) => s.stash);
  const lastRefusal = useGameState((s) => s.lastRefusal);
  const channel = useInteractionState((s) => s.channel);
  return (
    <CraftingView
      inventory={inventory}
      stash={stash?.inventory ?? null}
      known={known}
      fresh={fresh}
      lastRefusal={lastRefusal}
      crafting={channel?.target.kind === 'CRAFT'}
    />
  );
}

export interface CraftingViewProps {
  inventory: InventoryState | null;
  /** The camp stash, counted for campfire recipes. */
  stash: InventoryState | null;
  known: ReadonlySet<string> | null;
  /** Recipes learnt since the screen last showed them. */
  fresh: ReadonlySet<string>;
  lastRefusal: IntentResultMessage | null;
  /** A craft of the local player's is running. */
  crafting: boolean;
}

/** The tab itself, from the authority's state (testable without the stores). */
export function CraftingView({
  inventory,
  stash,
  known,
  fresh,
  lastRefusal,
  crafting,
}: CraftingViewProps) {
  const list = useMemo(
    () =>
      craftList(gameContent(), known ?? new Set(), {
        pack: inventory?.slots ?? NO_SLOTS,
        stash: stash?.slots ?? NO_SLOTS,
      }),
    [known, inventory, stash],
  );
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = list.known.find((r) => r.id === selectedId) ?? list.known[0] ?? null;

  // What is new stays marked while the screen is open, and is seen once it closes.
  const freshOnOpen = useRef(fresh);
  useEffect(() => () => markRecipesSeen(), []);

  const [waiting, setWaiting] = useState<number | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  useEffect(() => {
    if (waiting !== null && lastRefusal?.requestId === waiting) {
      setWaiting(null);
      setMessage(craftRefusalText(lastRefusal.reason));
    }
  }, [lastRefusal, waiting]);
  useEffect(() => {
    // The authority started the craft: back to the world, where it runs.
    if (waiting !== null && crafting) setInventoryOpen(false);
  }, [crafting, waiting]);

  const make = (recipe: KnownRecipe) => {
    setMessage(null);
    expectChannel('CRAFT', `Making ${recipe.name}`);
    const id = dispatchIntent({ type: 'CRAFT', recipeId: recipe.id, count: 1 });
    setWaiting(id);
  };

  return (
    <div className={styles.craft} data-testid="crafting">
      <div className={styles.listColumn}>
        <h3 className={styles.sectionLabel}>
          Recipes
          {list.known.length > 0 && (
            <span className={styles.sectionMeta}>
              {' '}
              · {list.ready} of {list.known.length} ready
            </span>
          )}
        </h3>
        {list.known.length === 0 && (
          <p className={styles.empty}>You don’t know how to make anything yet.</p>
        )}
        <div className={styles.list} role="listbox" aria-label="Recipes you know">
          {list.known.map((r) => (
            <button
              key={r.id}
              type="button"
              role="option"
              aria-selected={r.id === selected?.id}
              className={styles.row}
              data-testid={`recipe-${r.id}`}
              data-status={r.status}
              style={rarityStyle(r.output.def)}
              onClick={() => {
                setSelectedId(r.id);
                setMessage(null);
              }}
            >
              <span className={styles.rowIcon}>
                <ItemIcon def={r.output.def} size={32} className={styles.icon} fluid />
              </span>
              <span className={styles.rowText}>
                <span className={styles.rowName}>
                  {r.name}
                  {freshOnOpen.current.has(r.id) && <span className={styles.new}>New</span>}
                </span>
                <span className={styles.rowStatus}>{statusLine(r)}</span>
              </span>
            </button>
          ))}
        </div>
        {list.hints.length > 0 && (
          <>
            <h3 className={`${styles.sectionLabel} ${styles.hintsLabel}`}>Not worked out yet</h3>
            <ul className={styles.hints}>
              {list.hints.map((h) => (
                <li key={h.ids.join()} className={styles.hint} data-testid="recipe-hint">
                  <span className={styles.hintMark} aria-hidden="true">
                    ?
                  </span>
                  {h.text}
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      {selected && (
        <section
          className={styles.detail}
          data-testid="recipe-detail"
          data-status={selected.status}
          aria-label={selected.name}
        >
          <header className={styles.detailHead} style={rarityStyle(selected.output.def)}>
            <span className={styles.detailIcon}>
              <ItemIcon def={selected.output.def} size={56} className={styles.icon} fluid />
            </span>
            <span className={styles.detailTitle}>
              <span className={styles.detailName}>{selected.name}</span>
              <span className={styles.detailMakes}>{makesLine(selected)}</span>
            </span>
          </header>
          {selected.output.def && (
            <p className={styles.description}>{resolveText(selected.output.def.description)}</p>
          )}
          <ul className={styles.needs} aria-label="Needs">
            {selected.needs.map((n) => (
              <li
                key={n.itemId}
                className={styles.need}
                data-short={n.have < n.need ? 'true' : undefined}
                data-testid={`need-${n.itemId}`}
              >
                <span className={styles.needIcon}>
                  <ItemIcon def={n.def} size={24} className={styles.icon} fluid />
                </span>
                <span className={styles.needName}>{n.name}</span>
                <span className={styles.needCount}>
                  <span className={styles.have}>{Math.min(n.have, 99)}</span> / {n.need}
                </span>
              </li>
            ))}
          </ul>
          <p className={styles.where}>
            {selected.atCampfire
              ? 'At the campfire · the camp stash counts too'
              : 'By hand, anywhere'}
          </p>
          <div className={styles.makeRow}>
            <button
              type="button"
              className={styles.make}
              data-testid="craft-make"
              disabled={selected.status !== 'READY' || waiting !== null}
              onClick={() => make(selected)}
            >
              Make {selected.name}
            </button>
            <p
              className={styles.reason}
              role="status"
              data-testid="craft-reason"
              data-refused={message ? 'true' : undefined}
            >
              {message ?? (selected.status === 'READY' ? '' : statusLine(selected))}
            </p>
          </div>
        </section>
      )}
    </div>
  );
}
