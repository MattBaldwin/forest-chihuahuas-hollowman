import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { collectDebugFigures, formatDebugFigures } from '../../dev/debug-figures';
import { DevConsoleModel } from '../../dev/dev-console-model';
import { DEV_CONSOLE_KEY } from '../../dev/dev-flag';
import { netMeter } from '../../engine/perf/net-meter';
import { dispatchIntent, gameStore, onGameEvents } from '../../state/game-store';
import { isTyping } from '../screens/inventory/open';
import styles from './DevConsole.module.css';

/** How often the overlay's figures are read while it shows. */
const FIGURES_EVERY_MS = 250;

/**
 * The developer console and debug overlay (#30), mounted only in builds with `DEV_CONSOLE`. The
 * console key (`) opens and closes both. A typed line goes to the authority as a `DEV_COMMAND`
 * intent; the console prints what the authority answers and nothing of its own.
 */
export function DevConsole() {
  const [open, setOpen] = useState(false);
  const model = useMemo(() => new DevConsoleModel(), []);
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  const [line, setLine] = useState('');
  const [figures, setFigures] = useState<string[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const log = useRef<HTMLOListElement>(null);

  // The console key, wherever focus is; the pointer is let go so typing never moves the player.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== DEV_CONSOLE_KEY) return;
      // Typing in another field (chat) is that field's.
      if (isTyping(e.target) && e.target !== input.current) return;
      e.preventDefault();
      setOpen((was) => {
        if (!was && document.pointerLockElement) document.exitPointerLock();
        return !was;
      });
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, []);

  // Answers arrive whether or not the console shows, so none is missed.
  useEffect(() => {
    const offEvents = onGameEvents((events) => {
      const before = model.lines;
      model.receive(events);
      if (model.lines !== before) redraw();
    });
    const offResults = gameStore.subscribe((s, prev) => {
      if (s.lastRefusal && s.lastRefusal !== prev.lastRefusal) {
        const before = model.lines;
        model.result(s.lastRefusal);
        if (model.lines !== before) redraw();
      }
    });
    return () => {
      offEvents();
      offResults();
    };
  }, [model]);

  // The overlay's figures; the network meter counts while it shows.
  useEffect(() => {
    if (!open) return;
    const wasMetering = netMeter.enabled;
    netMeter.enabled = true;
    const read = () => {
      const s = gameStore.getState();
      setFigures(
        formatDebugFigures(
          collectDebugFigures({
            tick: s.tick,
            phase: s.phase,
            entities: s.entities,
            localEntityId: s.localEntityId,
            net: netMeter.read(),
          }),
        ),
      );
    };
    read();
    const timer = window.setInterval(read, FIGURES_EVERY_MS);
    input.current?.focus();
    return () => {
      window.clearInterval(timer);
      netMeter.enabled = wasMetering;
    };
  }, [open]);

  useEffect(() => {
    log.current?.lastElementChild?.scrollIntoView({ block: 'end' });
  }, [model.lines, open]);

  if (!open) return null;
  return (
    <div className={`${styles.root} ui-interactive`} data-testid="dev-console">
      <pre className={styles.figures} data-testid="debug-overlay">
        {figures.join('\n')}
      </pre>
      <ol className={styles.log} ref={log} data-testid="dev-console-log">
        {model.lines.map((l, i) => (
          <li key={i} className={styles[l.kind.toLowerCase()]} data-kind={l.kind}>
            {l.text}
          </li>
        ))}
      </ol>
      <form
        className={styles.form}
        onSubmit={(e) => {
          e.preventDefault();
          model.submit(line, dispatchIntent);
          setLine('');
          redraw();
        }}
      >
        <input
          ref={input}
          className={styles.input}
          data-testid="dev-console-input"
          aria-label="Developer console command"
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          value={line}
          onChange={(e) => setLine(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
              e.preventDefault();
              setLine(model.browse(e.key === 'ArrowUp' ? -1 : 1));
            } else if (e.key === 'Escape') {
              setOpen(false);
            }
            // Keys typed here are the console's, not the game's (inventory, chat).
            e.stopPropagation();
          }}
        />
      </form>
    </div>
  );
}
