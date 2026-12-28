import { useEffect, useRef, type ReactNode } from 'react';
import { clocksTestSearch, speedTestSearch } from '../../engine/perf/bench-url';
import { test5Search } from '../../engine/perf/test5';
import { startWith } from '../../page-search';
import styles from './MainMenu.module.css';

/**
 * The menu's Speed tests entry (#412, #421): one button beside Settings that opens a panel with
 * the three speed tests, so the menu keeps to five rows on a phone held sideways. The panel lies
 * over the menu, its own buttons tall enough for a thumb, with Back (or Escape) to close it. In a
 * test-kit build the look trial's button (#315) sits in it too (`extra`): the row has no room for it.
 */
export function SpeedTestsMenu({
  open,
  onToggle,
  extra,
}: {
  open: boolean;
  onToggle: () => void;
  /** More buttons for the panel, from the menu (spelled out there, so a build drops them). */
  extra?: ReactNode;
}) {
  const opener = useRef<HTMLButtonElement>(null);
  return (
    <>
      <button
        ref={opener}
        // One line held sideways (`compact`): on two it pushes Settings off the smallest phone.
        className={`btn ${styles.pair} ${styles.compact}`}
        data-testid="menu-speed-tests"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={onToggle}
      >
        Speed tests
      </button>
      {open && (
        <SpeedTestsPanel
          extra={extra}
          onClose={() => {
            onToggle();
            opener.current?.focus();
          }}
        />
      )}
    </>
  );
}

function SpeedTestsPanel({ extra, onClose }: { extra?: ReactNode; onClose: () => void }) {
  const first = useRef<HTMLButtonElement>(null);
  // The latest `onClose`, so the key listener and the focus are set once, when the panel opens.
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    first.current?.focus();
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current();
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, []);
  return (
    <div className={styles.overlay} data-testid="speed-tests-panel">
      <div className={styles.sheet} role="dialog" aria-modal="true" aria-label="Speed tests">
        <button
          ref={first}
          className={`btn ${styles.sheetButton}`}
          data-testid="menu-speed-test"
          onClick={() => startWith(speedTestSearch())}
        >
          Speed test
        </button>
        <button
          className={`btn ${styles.sheetButton}`}
          data-testid="menu-speed-test-5"
          onClick={() => startWith(test5Search())}
        >
          Speed test 5
        </button>
        <button
          className={`btn ${styles.sheetButton}`}
          data-testid="menu-clock-test"
          onClick={() => startWith(clocksTestSearch())}
        >
          Clock test
        </button>
        {extra}
        <button
          className={`btn ${styles.sheetButton} ${styles.back}`}
          data-testid="speed-tests-back"
          onClick={onClose}
        >
          Back
        </button>
      </div>
    </div>
  );
}
