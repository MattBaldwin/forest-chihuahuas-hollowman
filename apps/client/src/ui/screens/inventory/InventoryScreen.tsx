import { ITEM_STATS, resolveText, type ItemDef } from '@fch/content';
import {
  PLAYER_EQUIPMENT_SLOTS,
  type EquipmentState,
  type Intent,
  type InventoryState,
  type ItemStackState,
  type PlayerEquipmentSlot,
} from '@fch/protocol';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import { gameContent } from '../../../content';
import { dispatchIntent, useGameState, type ClientGameState } from '../../../state/game-store';
import { useCraftingState } from '../../../state/crafting-store';
import { useViewState } from '../../../state/view-store';
import { CraftingPanel } from '../crafting/CraftingPanel';
import { softHyphenate } from './soft-hyphen';
import { craftList } from '../crafting/crafting-model';
import { Icon, ItemIcon, SLOT_ICON } from './icons';
import {
  CATEGORY_LABEL,
  DOLL_COLUMNS,
  RARITY_LABEL,
  SHORTCUTS,
  SLOT_LABEL,
  STASH_COLUMNS,
  STAT_FORMAT,
  TIER_LABEL,
  USABLE_BY_LABEL,
  actionForKey,
  carriedWeight,
  cellKey,
  compareItems,
  comparisonPlan,
  effectLines,
  fitsSlot,
  formatStat,
  formatWeight,
  intentForDrop,
  itemLookup,
  itemName,
  moveFocus,
  quickActions,
  refusalText,
  sameCell,
  statSummary,
  type CellId,
  type DropTarget,
  type ItemLookup,
  type ItemSource,
  type QuickAction,
} from './model';
import { setInventoryOpen } from './open';
import plainStyles from './InventoryScreen.module.css';
import craftingStyles from './InventoryCrafting.module.css';

/**
 * The screen's stylesheet (#362 review): main's where the game has no crafting, so the ordinary
 * inventory and stash are unchanged; the crafting look where it does.
 */
const InventoryStyles = createContext<Record<string, string>>(plainStyles);
const useStyles = () => useContext(InventoryStyles);
/** Whether the screen wears the crafting look (its text too: #362 review). */
const useCraftingLook = () => useContext(InventoryStyles) === craftingStyles;

let lookup: ItemLookup | null = null;
function items(): ItemLookup {
  lookup ??= itemLookup(gameContent());
  return lookup;
}

/** Pixels a pointer must travel before a press becomes a drag (larger for a finger). */
const DRAG_THRESHOLD = { mouse: 5, pen: 6, touch: 10 } as const;
const HINT_MS = 2600;

interface DragState {
  source: ItemSource;
  pointerId: number;
  pointerType: string;
  startX: number;
  startY: number;
  x: number;
  y: number;
  active: boolean;
  over: DropTarget | null;
}

interface MenuState {
  source: ItemSource;
  cell: CellId;
  x: number;
  y: number;
}

/** What the screen reads items from: the pack, the equipment and (when open) the camp stash. */
interface Holdings {
  slots: readonly (ItemStackState | null)[];
  equipment: EquipmentState | null;
  stash: readonly (ItemStackState | null)[];
}

function sourceAt(cell: CellId, { slots, equipment, stash }: Holdings): ItemSource | null {
  if (cell.kind === 'INVENTORY') {
    const stack = slots[cell.index];
    return stack ? { kind: 'INVENTORY', index: cell.index, stack } : null;
  }
  if (cell.kind === 'STASH') {
    const stack = stash[cell.index];
    return stack ? { kind: 'STASH', index: cell.index, stack } : null;
  }
  const stack = equipment?.[cell.slot];
  return stack ? { kind: 'EQUIPMENT', slot: cell.slot, stack } : null;
}

/** The cell an item source sits in. */
function cellOf(source: ItemSource): CellId {
  return source.kind === 'EQUIPMENT'
    ? { kind: 'EQUIPMENT', slot: source.slot }
    : { kind: source.kind, index: source.index };
}

/** Read the drop target under a point from the `data-drop` attributes of the screen's cells. */
function dropTargetAt(x: number, y: number): DropTarget | null {
  const el = document.elementFromPoint(x, y)?.closest<HTMLElement>('[data-drop]');
  const drop = el?.dataset.drop;
  if (!drop) return null;
  if (drop === 'GROUND') return { kind: 'GROUND' };
  if (drop.startsWith('inv-')) return { kind: 'INVENTORY', index: Number(drop.slice(4)) };
  if (drop.startsWith('st-')) return { kind: 'STASH', index: Number(drop.slice(3)) };
  const slot = drop.slice(3) as PlayerEquipmentSlot;
  return PLAYER_EQUIPMENT_SLOTS.includes(slot) ? { kind: 'EQUIPMENT', slot } : null;
}

function targetCell(target: DropTarget | null): CellId | null {
  return target && target.kind !== 'GROUND' ? target : null;
}

/**
 * The inventory and equipment screen (#36): a paper doll with the eight equipment slots, the
 * pack grid, tooltips with stat comparison, drag and drop (mouse, pen and touch), right-click
 * quick actions and a full keyboard path. It only displays the authority's state and sends
 * intents; nothing changes until the authority's `INVENTORY_CHANGED` / `EQUIPMENT_CHANGED`
 * comes back.
 */
export function InventoryScreen() {
  const inventory = useGameState((s) => s.inventory);
  const equipment = useGameState((s) => s.equipment);
  const stats = useGameState((s) => s.stats);
  const mode = useGameState((s) => s.mode);
  const paused = useGameState((s) => s.paused);
  const lastRefusal = useGameState((s) => s.lastRefusal);
  const stash = useGameState((s) => s.stash);
  // The level lives here; the XP bar only shows when it changes (#296 round 3).
  const level = useGameState((s) => s.progression?.level ?? null);
  const stashOpen = useViewState((s) => s.stashOpen);
  const knownRecipes = useCraftingState((s) => s.known);
  const freshRecipes = useCraftingState((s) => s.fresh.size);
  const atCampfire = useCraftingState((s) => s.atCampfire);
  return (
    <InventoryView
      inventory={inventory}
      equipment={equipment}
      stats={stats}
      mode={mode}
      paused={paused}
      lastRefusal={lastRefusal}
      stash={stashOpen ? (stash?.inventory ?? null) : null}
      knownRecipes={knownRecipes}
      freshRecipes={freshRecipes}
      craftingStash={stash?.inventory ?? null}
      atCampfire={atCampfire}
      level={level}
    />
  );
}

export type InventoryViewProps = Pick<
  ClientGameState,
  'inventory' | 'equipment' | 'stats' | 'mode' | 'paused' | 'lastRefusal'
> & {
  /**
   * The camp stash's contents while the player has it open (#38): shown beside the pack in place
   * of the paper doll. Null or absent for the plain inventory.
   */
  stash?: InventoryState | null;
  /** The tab it opens on (#307): the pack, or crafting where the game has it. */
  initialTab?: 'PACK' | 'CRAFT';
  /** The recipes the player knows (#307); null or absent where the game has no crafting. */
  knownRecipes?: ReadonlySet<string> | null;
  /** How many recipes were learnt since the crafting tab last showed them. */
  freshRecipes?: number;
  /** The camp stash, which campfire recipes draw on (open or not). */
  craftingStash?: InventoryState | null;
  /** The authority says the player stands at the campfire (#362). */
  atCampfire?: boolean;
  /** The crafting tab (a prop so tests can render it without the stores). */
  craftingPanel?: (inventory: InventoryState | null) => ReactNode;
  /** The player's level, shown in the header (#296 round 3). */
  level?: number | null;
};

/** The screen itself, from the authority's state (testable without the store). */
export function InventoryView({
  inventory,
  equipment,
  stats,
  mode,
  paused,
  lastRefusal,
  stash = null,
  initialTab = 'PACK',
  knownRecipes = null,
  freshRecipes = 0,
  craftingStash = null,
  atCampfire = false,
  craftingPanel = (pack) => <CraftingPanel inventory={pack} />,
  level = null,
}: InventoryViewProps) {
  const slots = useMemo(() => inventory?.slots ?? [], [inventory]);
  const capacity = inventory?.capacity ?? 0;
  const stashOpen = stash !== null;
  const stashSlots = useMemo(() => stash?.slots ?? [], [stash]);
  const holdings: Holdings = useMemo(
    () => ({ slots, equipment, stash: stashSlots }),
    [slots, equipment, stashSlots],
  );
  const actionsFor = useCallback(
    (source: ItemSource) => quickActions(source, items(), equipment, stashOpen),
    [equipment, stashOpen],
  );

  // Crafting (#307): a second tab, where this game has crafting (the authority said what is known).
  const known = knownRecipes;
  // Main's look without crafting, the crafting look with it (#362 review).
  const styles = known !== null ? craftingStyles : plainStyles;
  const [tab, setTab] = useState<'PACK' | 'CRAFT'>(initialTab);
  const crafting = known !== null && tab === 'CRAFT';
  // The badge counts what the crafting tab calls ready: makeable here and now.
  const readyToMake = useMemo(
    () =>
      known
        ? craftList(
            gameContent(),
            known,
            { pack: slots, stash: craftingStash?.slots ?? [] },
            atCampfire,
          ).ready
        : 0,
    [known, slots, craftingStash, atCampfire],
  );

  const [focus, setFocus] = useState<CellId>({ kind: 'INVENTORY', index: 0 });
  const [keyboard, setKeyboard] = useState(false);
  const [hover, setHover] = useState<CellId | null>(null);
  const [held, setHeld] = useState<ItemSource | null>(null);
  const [drag, setDrag] = useState<DragState | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [selected, setSelected] = useState<CellId | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const sent = useRef(new Set<number>());
  const cells = useRef(new Map<string, HTMLElement>());
  const hintTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showHint = useCallback((text: string) => {
    setHint(text);
    if (hintTimer.current) clearTimeout(hintTimer.current);
    hintTimer.current = setTimeout(() => setHint(null), HINT_MS);
  }, []);
  useEffect(
    () => () => {
      if (hintTimer.current) clearTimeout(hintTimer.current);
    },
    [],
  );

  const send = useCallback((intent: Intent) => {
    const id = dispatchIntent(intent);
    if (id !== null) sent.current.add(id);
  }, []);

  // Refusals of this screen's own intents are explained in place.
  useEffect(() => {
    if (lastRefusal && sent.current.delete(lastRefusal.requestId)) {
      showHint(refusalText(lastRefusal.reason));
    }
  }, [lastRefusal, showHint]);

  // Focus the board when the screen opens, so the keyboard works at once.
  useEffect(() => {
    cells.current.get(cellKey(focus))?.focus({ preventScroll: true });
    // Only on open.
  }, []);

  const focusCell = useCallback((cell: CellId) => {
    setFocus(cell);
    cells.current.get(cellKey(cell))?.focus({ preventScroll: true });
  }, []);

  /** Put an item down: send the intent, or explain why not. */
  const place = useCallback(
    (source: ItemSource, target: DropTarget) => {
      const result = intentForDrop(source, target, items());
      if (!result) return;
      if ('hint' in result) showHint(result.hint);
      else send(result.intent);
    },
    [send, showHint],
  );

  const run = useCallback(
    (action: QuickAction) => {
      send(action.intent);
      setMenu(null);
      setSelected(null);
    },
    [send],
  );

  const openMenuFor = useCallback(
    (cell: CellId, x?: number, y?: number) => {
      const source = sourceAt(cell, holdings);
      if (!source) return;
      const rect = cells.current.get(cellKey(cell))?.getBoundingClientRect();
      setMenu({
        source,
        cell,
        x: x ?? (rect ? rect.left + rect.width / 2 : 0),
        y: y ?? (rect ? rect.bottom : 0),
      });
    },
    [holdings],
  );

  // --- Pointer drag -------------------------------------------------------------------------

  const dragRef = useRef<DragState | null>(null);
  dragRef.current = drag;

  useEffect(() => {
    if (!drag) return;
    const move = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d || e.pointerId !== d.pointerId) return;
      const threshold =
        DRAG_THRESHOLD[d.pointerType as keyof typeof DRAG_THRESHOLD] ?? DRAG_THRESHOLD.mouse;
      const active = d.active || Math.hypot(e.clientX - d.startX, e.clientY - d.startY) > threshold;
      setDrag({
        ...d,
        x: e.clientX,
        y: e.clientY,
        active,
        over: active ? dropTargetAt(e.clientX, e.clientY) : null,
      });
      if (active) e.preventDefault();
    };
    const up = (e: PointerEvent) => {
      const d = dragRef.current;
      if (!d || e.pointerId !== d.pointerId) return;
      setDrag(null);
      if (d.active) {
        const target = dropTargetAt(e.clientX, e.clientY);
        if (target) {
          place(d.source, target);
          const cell = targetCell(target);
          if (cell) setFocus(cell);
        }
      } else if (d.pointerType === 'touch') {
        // A tap: open the item's sheet (no hover on touch screens).
        setSelected(cellOf(d.source));
      }
    };
    const cancel = (e: PointerEvent) => {
      if (dragRef.current?.pointerId === e.pointerId) setDrag(null);
    };
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', cancel);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', cancel);
    };
    // Re-subscribe only when a drag starts or ends.
  }, [drag === null, place]);

  const onCellPointerDown = (cell: CellId, e: ReactPointerEvent<HTMLElement>) => {
    if (e.button !== 0) return;
    setKeyboard(false);
    setMenu(null);
    setFocus(cell);
    const source = sourceAt(cell, holdings);
    if (!source) {
      if (e.pointerType === 'touch') setSelected(null);
      return;
    }
    if (held) return; // a keyboard move is in progress; clicks put it down (onClick)
    setDrag({
      source,
      pointerId: e.pointerId,
      pointerType: e.pointerType,
      startX: e.clientX,
      startY: e.clientY,
      x: e.clientX,
      y: e.clientY,
      active: false,
      over: null,
    });
  };

  // --- Keyboard ------------------------------------------------------------------------------

  const onBoardKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    const arrows: Record<string, 'UP' | 'DOWN' | 'LEFT' | 'RIGHT'> = {
      ArrowUp: 'UP',
      ArrowDown: 'DOWN',
      ArrowLeft: 'LEFT',
      ArrowRight: 'RIGHT',
    };
    const dir = arrows[e.key];
    if (dir) {
      e.preventDefault();
      setKeyboard(true);
      focusCell(moveFocus(focus, dir, capacity, stashOpen ? stashSlots.length : undefined));
      return;
    }
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      setKeyboard(true);
      if (held) {
        place(held, focus);
        setHeld(null);
      } else {
        setHeld(sourceAt(focus, holdings));
      }
      return;
    }
    if (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey)) {
      e.preventDefault();
      openMenuFor(focus);
      return;
    }
    if (e.key === 'Escape' && held) {
      e.preventDefault();
      e.stopPropagation();
      setHeld(null);
      return;
    }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const source = sourceAt(focus, holdings);
    if (!source) return;
    const action = actionForKey(actionsFor(source), e.key, e.shiftKey);
    if (action) {
      e.preventDefault();
      setKeyboard(true);
      send(action.intent);
    }
  };

  // Screen-level keys: Escape closes (after cancelling a move, a menu or a sheet), I closes.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      if (menu) setMenu(null);
      else if (selected) setSelected(null);
      else if (held) setHeld(null);
      else setInventoryOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [menu, selected, held]);

  // An item that disappears (used up, dropped) cannot stay held.
  useEffect(() => {
    if (!held) return;
    const now = sourceAt(cellOf(held), holdings)?.stack;
    if (now?.instanceId !== held.stack.instanceId) setHeld(null);
  }, [held, holdings]);

  // Closing the stash view leaves nothing focused or held in it.
  useEffect(() => {
    if (stashOpen) return;
    if (focus.kind === 'STASH') setFocus({ kind: 'INVENTORY', index: 0 });
    if (held?.kind === 'STASH') setHeld(null);
    if (selected?.kind === 'STASH') setSelected(null);
    if (menu?.source.kind === 'STASH') setMenu(null);
  }, [stashOpen, focus, held, selected, menu]);

  // --- Derived view state ---------------------------------------------------------------------

  const moving = drag?.active ? drag.source : held;
  const tooltipCell = drag?.active || menu || selected ? null : keyboard ? focus : hover;
  const tooltipSource = tooltipCell ? sourceAt(tooltipCell, holdings) : null;
  const weight = carriedWeight([...slots, ...Object.values(equipment ?? {})], items());
  const twoHanded = equipment?.MAIN_HAND
    ? items()(equipment.MAIN_HAND.itemId)?.twoHanded === true
    : false;
  const selectedSource = selected ? sourceAt(selected, holdings) : null;
  useEffect(() => {
    if (selected && !selectedSource) setSelected(null);
  }, [selected, selectedSource]);

  const cellProps = (cell: CellId) => {
    const key = cellKey(cell);
    const isFocus = sameCell(cell, focus);
    const over = drag?.active ? sameCell(targetCell(drag.over), cell) : held && keyboard && isFocus;
    let valid: boolean | undefined;
    if (moving && cell.kind === 'EQUIPMENT') {
      valid =
        moving.kind === 'INVENTORY'
          ? fitsSlot(items()(moving.stack.itemId), cell.slot)
          : moving.kind === 'EQUIPMENT' && moving.slot === cell.slot;
    }
    const source = moving && sameCell(cellOf(moving), cell);
    return {
      ref: (el: HTMLElement | null) => {
        if (el) cells.current.set(key, el);
        else cells.current.delete(key);
      },
      'data-drop': key,
      'data-focus': isFocus && keyboard ? 'true' : undefined,
      'data-over': over ? 'true' : undefined,
      'data-valid': valid === undefined ? undefined : valid ? 'true' : 'false',
      'data-moving': source ? 'true' : undefined,
      tabIndex: isFocus ? 0 : -1,
      onPointerDown: (e: ReactPointerEvent<HTMLElement>) => onCellPointerDown(cell, e),
      onPointerEnter: (e: ReactPointerEvent<HTMLElement>) => {
        if (e.pointerType !== 'touch') {
          setHover(cell);
          setKeyboard(false);
        }
      },
      onPointerLeave: () => setHover((h) => (sameCell(h, cell) ? null : h)),
      onFocus: () => setFocus(cell),
      onClick: () => {
        if (held) {
          place(held, cell);
          setHeld(null);
        }
      },
      onDoubleClick: () => {
        const src = sourceAt(cell, holdings);
        const first = src && actionsFor(src)[0];
        if (first && first.id !== 'DROP_ALL') send(first.intent);
      },
      onContextMenu: (e: React.MouseEvent) => {
        e.preventDefault();
        setDrag(null);
        setFocus(cell);
        openMenuFor(cell, e.clientX, e.clientY);
      },
    };
  };

  return (
    <InventoryStyles.Provider value={styles}>
      <div
        className={`${styles.backdrop} ui-interactive`}
        data-testid="inventory"
        data-paused={paused ? 'true' : 'false'}
        data-dragging={drag?.active ? 'true' : undefined}
        onPointerDown={(e) => {
          if (e.target === e.currentTarget) setMenu(null);
        }}
        onContextMenu={(e) => e.preventDefault()}
      >
        <section
          className={styles.panel}
          data-tab={crafting ? 'craft' : 'pack'}
          role="dialog"
          aria-modal="true"
          aria-labelledby="inventory-title"
          aria-describedby={crafting ? undefined : 'inventory-help'}
        >
          <header className={styles.header}>
            <div className={styles.titleBlock}>
              <h2 id="inventory-title" className={styles.title}>
                {crafting ? 'Crafting' : stashOpen ? 'Camp stash' : 'Inventory'}
              </h2>
              {known !== null ? (
                <span className={styles.meta}>
                  <span className={styles.metaPart}>
                    {level !== null && <span data-testid="inventory-level">Level {level} · </span>}
                    {formatWeight(weight)} carried
                  </span>
                  <span className={styles.metaSep} aria-hidden="true">
                    {' · '}
                  </span>
                  <span className={styles.metaPart}>
                    {slots.filter(Boolean).length} / {capacity} slots
                  </span>
                </span>
              ) : (
                <span className={styles.meta}>
                  {level !== null && <span data-testid="inventory-level">Level {level} · </span>}
                  {formatWeight(weight)} carried · {slots.filter(Boolean).length} / {capacity} slots
                </span>
              )}
            </div>
            {known !== null && (
              <div className={styles.tabs} role="tablist" aria-label="Inventory or crafting">
                <button
                  type="button"
                  role="tab"
                  className={styles.tab}
                  aria-selected={!crafting}
                  data-testid="tab-pack"
                  onClick={() => setTab('PACK')}
                >
                  {stashOpen ? 'Stash' : 'Inventory'}
                </button>
                <button
                  type="button"
                  role="tab"
                  className={styles.tab}
                  aria-selected={crafting}
                  data-testid="tab-craft"
                  onClick={() => setTab('CRAFT')}
                >
                  Crafting
                  {(readyToMake > 0 || freshRecipes > 0) && (
                    <span
                      className={styles.tabBadge}
                      data-testid="craft-badge"
                      aria-label={
                        freshRecipes > 0
                          ? `${freshRecipes} new ${freshRecipes === 1 ? 'recipe' : 'recipes'}`
                          : `${readyToMake} ${readyToMake === 1 ? 'recipe' : 'recipes'} ready to make here`
                      }
                    >
                      {freshRecipes > 0 ? 'New' : `${readyToMake} ready`}
                    </span>
                  )}
                </button>
              </div>
            )}
            <span
              className={styles.status}
              data-testid="inventory-status"
              data-mode={paused ? 'paused' : 'live'}
              role="status"
            >
              <span className={styles.statusDot} aria-hidden="true" />
              {paused
                ? 'Game paused'
                : mode === 'MULTIPLAYER'
                  ? 'Live · the forest doesn’t wait'
                  : 'Live'}
            </span>
            <button
              type="button"
              className={styles.close}
              onClick={() => setInventoryOpen(false)}
              aria-label={crafting ? 'Close crafting' : 'Close inventory'}
              data-testid="inventory-close"
            >
              <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" focusable="false">
                <path
                  d="M2 2l10 10M12 2 2 12"
                  stroke="currentColor"
                  strokeWidth="1.6"
                  strokeLinecap="round"
                />
              </svg>
              Close
              <kbd className={styles.closeKey}>I</kbd>
            </button>
          </header>

          {crafting && craftingPanel(inventory)}
          <div
            className={styles.board}
            hidden={crafting}
            data-stash={stashOpen ? 'true' : undefined}
            onKeyDown={onBoardKeyDown}
            role="application"
            aria-roledescription="inventory"
            aria-label={stashOpen ? 'Pack and camp stash' : 'Equipment and pack'}
          >
            {!stashOpen && (
              <div className={styles.dollColumn}>
                <h3 className={styles.sectionLabel}>Equipped</h3>
                <div className={styles.doll} data-testid="paper-doll">
                  <Silhouette />
                  {DOLL_COLUMNS.map((column, c) => (
                    <div key={c} className={c === 0 ? styles.dollLeft : styles.dollRight}>
                      {column.map((slot) => {
                        const stack = equipment?.[slot] ?? null;
                        const blocked = slot === 'OFF_HAND' && !stack && twoHanded;
                        return (
                          <SlotCell
                            key={slot}
                            testId={`equip-${slot}`}
                            label={SLOT_LABEL[slot]}
                            stack={stack}
                            def={stack ? items()(stack.itemId) : undefined}
                            emptyIcon={SLOT_ICON[slot]}
                            blocked={blocked}
                            props={cellProps({ kind: 'EQUIPMENT', slot })}
                          />
                        );
                      })}
                    </div>
                  ))}
                </div>
                <dl className={styles.stats} data-testid="inventory-stats">
                  {statSummary(stats)
                    .filter((s) => stats?.[s.stat] !== 0 || s.stat === 'ARMOR')
                    .map((s) => (
                      <div key={s.stat} className={styles.statRow} data-testid={`stat-${s.stat}`}>
                        <dt>{s.label}</dt>
                        <dd>{s.value}</dd>
                      </div>
                    ))}
                </dl>
              </div>
            )}

            <div className={styles.packColumn}>
              <h3 className={styles.sectionLabel}>Pack</h3>
              {inventory ? (
                <div className={styles.grid} data-testid="inventory-grid">
                  {slots.map((stack, index) => (
                    <SlotCell
                      key={index}
                      testId={`inv-${index}`}
                      label={
                        stack
                          ? itemName(items()(stack.itemId), stack.itemId)
                          : `Empty slot ${index + 1}`
                      }
                      stack={stack}
                      def={stack ? items()(stack.itemId) : undefined}
                      showName
                      props={cellProps({ kind: 'INVENTORY', index })}
                    />
                  ))}
                </div>
              ) : (
                <p className={styles.empty}>Waiting for your pack…</p>
              )}
              {!stashOpen && (
                <div
                  className={styles.ground}
                  data-drop="GROUND"
                  data-testid="drop-ground"
                  data-active={moving?.kind === 'INVENTORY' ? 'true' : undefined}
                  data-over={drag?.active && drag.over?.kind === 'GROUND' ? 'true' : undefined}
                  aria-hidden="true"
                >
                  Drop here to leave it on the ground
                </div>
              )}
            </div>

            {stash && (
              <div className={styles.stashColumn} data-testid="stash">
                <h3 className={styles.sectionLabel}>
                  Camp stash
                  <span className={styles.sectionMeta}>
                    {' '}
                    · shared · {stashSlots.filter(Boolean).length} / {stash.capacity}
                  </span>
                </h3>
                <div
                  className={`${styles.grid} ${styles.stashGrid}`}
                  data-testid="stash-grid"
                  style={{ ['--grid-columns' as string]: STASH_COLUMNS }}
                >
                  {stashSlots.map((stack, index) => (
                    <SlotCell
                      key={index}
                      testId={`stash-${index}`}
                      label={
                        stack
                          ? itemName(items()(stack.itemId), stack.itemId)
                          : `Empty stash slot ${index + 1}`
                      }
                      stack={stack}
                      def={stack ? items()(stack.itemId) : undefined}
                      showName
                      props={cellProps({ kind: 'STASH', index })}
                    />
                  ))}
                </div>
              </div>
            )}
          </div>

          <footer className={styles.footer} id="inventory-help" hidden={crafting}>
            <ul className={styles.shortcuts} aria-label="Keyboard shortcuts">
              {SHORTCUTS.map((s) => (
                <li key={s.keys}>
                  <kbd>{s.keys}</kbd> {s.action}
                </li>
              ))}
            </ul>
            <p className={styles.touchHelp}>
              {stashOpen
                ? known !== null
                  ? 'Tap an item to store or take it · drag between inventory and stash'
                  : 'Tap an item to store or take it · drag between pack and stash'
                : 'Tap an item for actions · drag to move or equip'}
            </p>
          </footer>
        </section>

        <div className={styles.live} aria-live="polite" role="status" data-testid="inventory-hint">
          {hint && <span className={styles.hint}>{hint}</span>}
          {held && !hint && (
            <span className={styles.hint}>
              Moving {itemName(items()(held.stack.itemId), held.stack.itemId)} · Enter to put down,
              Esc to cancel
            </span>
          )}
        </div>

        {tooltipSource && tooltipCell && !moving && (
          <Tooltip anchor={cells.current.get(cellKey(tooltipCell)) ?? null}>
            <ItemCard source={tooltipSource} equipment={equipment} />
          </Tooltip>
        )}

        {drag?.active && <DragGhost source={drag.source} x={drag.x} y={drag.y} />}

        {menu && (
          <ContextMenu
            x={menu.x}
            y={menu.y}
            actions={actionsFor(menu.source)}
            onRun={run}
            onClose={() => {
              setMenu(null);
              focusCell(menu.cell);
            }}
          />
        )}

        {selected && selectedSource && (
          <div
            className={styles.sheet}
            role="dialog"
            aria-label="Item actions"
            data-testid="item-sheet"
          >
            <ItemCard source={selectedSource} equipment={equipment} />
            <div className={styles.sheetActions}>
              {actionsFor(selectedSource).map((a) => (
                <button
                  key={a.id}
                  type="button"
                  className={`btn ${styles.sheetButton}`}
                  onClick={() => run(a)}
                >
                  {a.label}
                </button>
              ))}
              <button
                type="button"
                className={`btn ${styles.sheetButton} ${styles.sheetClose}`}
                onClick={() => setSelected(null)}
              >
                Close
              </button>
            </div>
          </div>
        )}
      </div>
    </InventoryStyles.Provider>
  );
}

type CellProps = Record<string, unknown> & { ref: (el: HTMLElement | null) => void };

function rarityStyle(def: ItemDef | undefined): CSSProperties | undefined {
  return def
    ? ({ '--rarity': `var(--rarity-${def.rarity.toLowerCase()})` } as CSSProperties)
    : undefined;
}

function SlotCell({
  testId,
  label,
  stack,
  def,
  emptyIcon,
  blocked = false,
  showName = false,
  props,
}: {
  testId: string;
  label: string;
  stack: ItemStackState | null;
  def: ItemDef | undefined;
  emptyIcon?: Parameters<typeof Icon>[0]['name'];
  blocked?: boolean;
  showName?: boolean;
  props: CellProps;
}) {
  const styles = useStyles();
  const craftingLook = useCraftingLook();
  const name = stack ? itemName(def, stack.itemId) : null;
  return (
    <button
      type="button"
      className={styles.cell}
      data-testid={testId}
      data-filled={stack ? 'true' : 'false'}
      data-rarity={def?.rarity}
      data-blocked={blocked ? 'true' : undefined}
      data-item={stack?.itemId}
      aria-label={
        stack
          ? `${label}${emptyIcon ? `: ${name}` : ''}${stack.count > 1 ? `, ${stack.count}` : ''}`
          : blocked
            ? `${label}: blocked by a two-handed item`
            : label
      }
      style={rarityStyle(def)}
      {...props}
    >
      {stack ? (
        <>
          <ItemIcon
            def={def}
            size={34}
            className={showName ? `${styles.itemIcon} ${styles.itemIconLabelled}` : styles.itemIcon}
            fluid
          />
          {showName && name && (
            <span className={styles.itemName} data-part="name">
              {craftingLook ? softHyphenate(name) : name}
            </span>
          )}
          {stack.count > 1 && (
            <span className={styles.count} data-part="count">
              {stack.count}
            </span>
          )}
        </>
      ) : emptyIcon ? (
        <>
          <Icon name={emptyIcon} size={28} className={styles.emptyIcon} />
          <span className={styles.slotLabel}>{blocked ? 'Two-handed' : label}</span>
        </>
      ) : null}
    </button>
  );
}

/** A floating card next to the hovered or focused cell, kept inside the viewport. */
function Tooltip({ anchor, children }: { anchor: HTMLElement | null; children: ReactNode }) {
  const styles = useStyles();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el || !anchor) return;
    const a = anchor.getBoundingClientRect();
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const gap = 12;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = a.right + gap;
    if (left + w > vw - 8) left = a.left - gap - w;
    if (left < 8) left = Math.max(8, Math.min(vw - w - 8, a.left));
    let top = a.top;
    if (top + h > vh - 8) top = vh - h - 8;
    setPos({ left, top: Math.max(8, top) });
  }, [anchor, children]);
  return (
    <div
      ref={ref}
      className={styles.tooltip}
      role="tooltip"
      data-testid="item-tooltip"
      style={pos ? { left: pos.left, top: pos.top } : { visibility: 'hidden', left: 0, top: 0 }}
    >
      {children}
    </div>
  );
}

/** Everything about an item: rarity, kind, stats, effects, who can use it, and a comparison. */
function ItemCard({ source, equipment }: { source: ItemSource; equipment: EquipmentState | null }) {
  const styles = useStyles();
  const lookupFn = items();
  const { stack } = source;
  const def = lookupFn(stack.itemId);
  const name = itemName(def, stack.itemId);
  if (!def) {
    return (
      <div className={styles.card}>
        <div className={styles.cardName}>{name}</div>
        <p className={styles.cardDesc}>Unknown item.</p>
      </div>
    );
  }
  const plan = source.kind === 'INVENTORY' ? comparisonPlan(def, equipment, lookupFn) : null;
  const current = plan?.current ? lookupFn(plan.current.itemId) : undefined;
  const rows = plan ? compareItems(def, current) : [];
  const effects = effectLines(def);
  const kind = [def.tier && TIER_LABEL[def.tier], CATEGORY_LABEL[def.category]]
    .filter(Boolean)
    .join(' ');
  return (
    <div className={styles.card} style={rarityStyle(def)} data-testid="item-card">
      <div className={styles.cardHead}>
        <ItemIcon def={def} size={48} className={styles.cardIcon} />
        <div>
          <div className={styles.cardName}>{name}</div>
          <div className={styles.cardKind}>
            <span className={styles.rarity}>{RARITY_LABEL[def.rarity]}</span> {kind}
            {source.kind === 'EQUIPMENT' && <span className={styles.equipped}> · Equipped</span>}
          </div>
        </div>
      </div>
      <p className={styles.cardDesc}>{resolveText(def.description)}</p>
      {ITEM_STATS.some((s) => def.stats[s] !== undefined) && !plan && (
        <dl className={styles.cardStats}>
          {ITEM_STATS.filter((s) => def.stats[s] !== undefined).map((s) => (
            <div key={s} className={styles.statRow}>
              <dt>{STAT_FORMAT[s].label}</dt>
              <dd>{formatStat(s, def.stats[s] ?? 0)}</dd>
            </div>
          ))}
        </dl>
      )}
      {effects.length > 0 && (
        <ul className={styles.effects}>
          {effects.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      )}
      {plan && (
        <div className={styles.compare} data-testid="stat-comparison">
          <div className={styles.compareHead}>
            {current
              ? `Compared with ${itemName(current, plan.current!.itemId)}`
              : `${SLOT_LABEL[plan.slot]} slot is empty`}
          </div>
          {rows.length > 0 ? (
            <table className={styles.compareTable}>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key} data-better={r.better === null ? 'same' : String(r.better)}>
                    <th scope="row">{r.label}</th>
                    <td>{r.from}</td>
                    <td aria-hidden="true">→</td>
                    <td>{r.to}</td>
                    <td className={styles.delta}>
                      {r.better === null ? '' : r.better ? '▲' : '▼'}
                      <span className={styles.srOnly}>
                        {r.better === null ? 'no change' : r.better ? 'better' : 'worse'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <div className={styles.compareNone}>No stat changes</div>
          )}
          {plan.alsoRemoved && (
            <div className={styles.compareNote}>
              Also takes off {itemName(lookupFn(plan.alsoRemoved.itemId), plan.alsoRemoved.itemId)}
            </div>
          )}
        </div>
      )}
      <div className={styles.cardFoot}>
        <span>Usable by: {USABLE_BY_LABEL[def.usableBy]}</span>
        <span>
          {formatWeight(def.weight * stack.count)}
          {def.stackSize > 1 && ` · ${stack.count}/${def.stackSize}`}
        </span>
      </div>
    </div>
  );
}

function DragGhost({ source, x, y }: { source: ItemSource; x: number; y: number }) {
  const styles = useStyles();
  const def = items()(source.stack.itemId);
  return (
    <div
      className={styles.ghost}
      style={{ ...rarityStyle(def), transform: `translate(${x}px, ${y}px)` }}
      aria-hidden="true"
      data-testid="drag-ghost"
    >
      <ItemIcon def={def} size={48} />
      {source.stack.count > 1 && <span className={styles.count}>{source.stack.count}</span>}
    </div>
  );
}

function ContextMenu({
  x,
  y,
  actions,
  onRun,
  onClose,
}: {
  x: number;
  y: number;
  actions: readonly QuickAction[];
  onRun: (a: QuickAction) => void;
  onClose: () => void;
}) {
  const styles = useStyles();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ left: x, top: y });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const left = Math.min(x, window.innerWidth - el.offsetWidth - 8);
    const top = Math.min(y, window.innerHeight - el.offsetHeight - 8);
    setPos({ left: Math.max(8, left), top: Math.max(8, top) });
    el.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
  }, [x, y]);
  useEffect(() => {
    const away = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    window.addEventListener('pointerdown', away, true);
    return () => window.removeEventListener('pointerdown', away, true);
  }, [onClose]);
  const onKeyDown = (e: ReactKeyboardEvent) => {
    const list = [...(ref.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    const i = list.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const n = list.length;
      list[(i + (e.key === 'ArrowDown' ? 1 : n - 1)) % n]?.focus();
    } else if (e.key === 'Escape' || e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
    }
  };
  return (
    <div
      ref={ref}
      className={styles.menu}
      role="menu"
      aria-label="Item actions"
      data-testid="item-menu"
      style={pos}
      onKeyDown={onKeyDown}
    >
      {actions.map((a) => (
        <button
          key={a.id}
          type="button"
          role="menuitem"
          className={styles.menuItem}
          data-action={a.id}
          onClick={() => onRun(a)}
        >
          <span>{a.label}</span>
          <kbd>{a.key}</kbd>
        </button>
      ))}
    </div>
  );
}

/** A faint figure behind the equipment slots. */
function Silhouette() {
  const styles = useStyles();
  const fill = 'url(#inv-sil)';
  return (
    <svg className={styles.silhouette} viewBox="0 0 120 260" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="inv-sil" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--color-moon)" stopOpacity="0.16" />
          <stop offset="1" stopColor="var(--color-moon)" stopOpacity="0.03" />
        </linearGradient>
      </defs>
      <g fill={fill} stroke="var(--color-moon)" strokeOpacity="0.22" strokeWidth="1">
        <ellipse cx="60" cy="28" rx="16" ry="19" />
        <path d="M51 46h18l1 9c15 2 25 8 28 17l7 44c1 6-2 9-6 9-3 0-5-2-6-6l-6-36-1 30 3 64-2 52c0 5-3 8-8 8s-8-3-8-8l-3-60h-2l-3 60c0 5-3 8-8 8s-8-3-8-8l-2-52 3-64-1-30-6 36c-1 4-3 6-6 6-4 0-7-3-6-9l7-44c3-9 13-15 28-17Z" />
      </g>
    </svg>
  );
}
