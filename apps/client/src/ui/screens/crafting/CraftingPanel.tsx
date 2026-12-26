/**
 * The crafting screen (#307), a tab of the inventory panel: the recipes the player knows, each
 * with what it needs against what they hold, and the ones they don't know yet as hints. Make
 * only sends a `CRAFT` intent; the authority decides. The craft is a channel in the world
 * (moving or being hurt stops it), so once the authority starts it the panel closes and the
 * interaction prompt shows its progress. A refusal stays on the panel, beside Make.
 *
 * #362: a campfire recipe is lit only where the authority says the player is at the campfire;
 * elsewhere it has its own look, mark and words. Every state reads without colour (a mark and
 * words). Make has its own solid footer; the list and the recipe scroll above it.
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
  makeLabel,
  makeNote,
  makesLine,
  needLine,
  readyLine,
  statusLine,
  type CraftStatus,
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
  const atCampfire = useCraftingState((s) => s.atCampfire);
  const stash = useGameState((s) => s.stash);
  const lastRefusal = useGameState((s) => s.lastRefusal);
  const channel = useInteractionState((s) => s.channel);
  return (
    <CraftingView
      inventory={inventory}
      stash={stash?.inventory ?? null}
      known={known}
      fresh={fresh}
      atCampfire={atCampfire}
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
  /** The authority says the player stands at the campfire. */
  atCampfire: boolean;
  lastRefusal: IntentResultMessage | null;
  /** A craft of the local player's is running. */
  crafting: boolean;
}

/** A state's mark, so no state is told by colour alone: a tick, the campfire, a cross, a lock. */
export function StatusMark({ status, className }: { status: CraftStatus; className?: string }) {
  return (
    <svg
      className={className}
      data-mark={status}
      width="16"
      height="16"
      viewBox="0 0 16 16"
      aria-hidden="true"
      focusable="false"
    >
      {status === 'READY' && (
        <path
          d="M3 8.5 6.5 12 13 4.5"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {status === 'ELSEWHERE' && (
        <path
          d="M8 1.5c.6 2.4 3.9 4 3.9 7.6A3.9 3.9 0 0 1 4.1 9.1c0-1.6.8-2.7 1.8-3.5-.1 1.3.4 2.2 1.3 2.6C6.9 5.6 7.4 3.4 8 1.5Z"
          fill="currentColor"
        />
      )}
      {status === 'MISSING' && (
        <path
          d="M4 4l8 8M12 4l-8 8"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
        />
      )}
      {status === 'LOCKED' && (
        <path
          d="M5 7V5.2a3 3 0 0 1 6 0V7M3.8 7h8.4v6.5H3.8Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
      )}
    </svg>
  );
}

/** The tab itself, from the authority's state (testable without the stores). */
export function CraftingView({
  inventory,
  stash,
  known,
  fresh,
  atCampfire,
  lastRefusal,
  crafting,
}: CraftingViewProps) {
  const list = useMemo(
    () =>
      craftList(
        gameContent(),
        known ?? new Set(),
        { pack: inventory?.slots ?? NO_SLOTS, stash: stash?.slots ?? NO_SLOTS },
        atCampfire,
      ),
    [known, inventory, stash, atCampfire],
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
    expectChannel('CRAFT', `Making ${recipe.name}`, recipe.output.itemId);
    const id = dispatchIntent({ type: 'CRAFT', recipeId: recipe.id, count: 1 });
    setWaiting(id);
  };

  return (
    <div className={styles.craft} data-testid="crafting" data-at-campfire={atCampfire}>
      <div className={styles.scroller} data-testid="craft-scroll">
        <div className={styles.listColumn}>
          <h3 className={styles.sectionLabel}>
            Recipes
            {list.known.length > 0 && (
              <span className={styles.sectionMeta} data-testid="craft-ready">
                {' '}
                · {readyLine(list)}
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
                  <span className={styles.rowStatus}>
                    <StatusMark status={r.status} className={styles.mark} />
                    {statusLine(r)}
                  </span>
                </span>
              </button>
            ))}
          </div>
          {list.hints.length > 0 && (
            <>
              <h3 className={`${styles.sectionLabel} ${styles.hintsLabel}`}>Not discovered yet</h3>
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
            <div className={styles.detailBody}>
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
                <p className={styles.description} data-testid="recipe-description">
                  {resolveText(selected.output.def.description)}
                </p>
              )}
              <ul className={styles.needs} aria-label="Needs">
                {selected.needs.map((n) => (
                  <li
                    key={n.itemId}
                    className={styles.need}
                    data-ok={n.ok ? 'true' : 'false'}
                    data-testid={`need-${n.itemId}`}
                  >
                    <StatusMark status={n.ok ? 'READY' : 'MISSING'} className={styles.needMark} />
                    <span className={styles.needIcon}>
                      <ItemIcon def={n.def} size={24} className={styles.icon} fluid />
                    </span>
                    <span className={styles.needName}>{n.name}</span>
                    <span className={styles.needCount}>{needLine(n)}</span>
                  </li>
                ))}
              </ul>
              <p className={styles.where} data-testid="craft-where">
                {selected.atCampfire
                  ? 'Made at the campfire. The camp stash counts there too.'
                  : 'Made by hand, anywhere.'}
              </p>
            </div>
          </section>
        )}
      </div>

      {selected && (
        <div className={styles.makeBar} data-testid="craft-footer" data-status={selected.status}>
          <button
            type="button"
            className={styles.make}
            data-testid="craft-make"
            data-status={selected.status}
            disabled={selected.status !== 'READY' || waiting !== null}
            onClick={() => make(selected)}
          >
            {selected.status !== 'READY' && (
              <StatusMark status={selected.status} className={styles.makeMark} />
            )}
            {makeLabel(selected)}
          </button>
          <p
            className={styles.reason}
            role="status"
            data-testid="craft-reason"
            data-refused={message ? 'true' : undefined}
          >
            {message ?? makeNote(selected)}
          </p>
        </div>
      )}
    </div>
  );
}
