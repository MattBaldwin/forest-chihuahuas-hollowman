import { resolveText } from '@fch/content';
import { useEffect, useRef, type CSSProperties } from 'react';
import { commsStore, setPicker, useComms } from '../../../comms/comms-store';
import { pingTypes, placePing } from '../../../comms/ping-bridge';
import { viewStore } from '../../../state/view-store';
import { isTyping } from '../inventory/open';
import { PingGlyph } from './comms-icons';
import styles from './comms.module.css';
import { CommsNotice } from './CommsNotice';

/** A touch screen (no hover, coarse pointer): pings are placed by tapping the world. */
function isTouch(): boolean {
  return globalThis.matchMedia?.('(hover: none), (pointer: coarse)').matches ?? false;
}

/** The ping button for the HUD's comms dock: opens and closes the picker. */
export function PingButton() {
  const picker = useComms((s) => s.picker);
  return (
    <button
      type="button"
      className={`ui-interactive ${styles.iconButton}`}
      onClick={() => setPicker(picker.mode === 'CLOSED' ? { mode: 'PICKING' } : { mode: 'CLOSED' })}
      aria-label="Ping"
      aria-keyshortcuts="G"
      aria-expanded={picker.mode !== 'CLOSED'}
      data-testid="open-ping"
    >
      <PingGlyph icon="WAYPOINT" size={20} />
      <span className={styles.buttonLabel}>Ping</span>
      <kbd className={styles.key}>G</kbd>
    </button>
  );
}

/**
 * Pings (#87), multiplayer only: the picker, touch placement and refusal hints. Desktop: aim
 * with the crosshair, press G, then the type's number (or click it). Touch: the ping button, a
 * type, then tap the ground where it goes. The marker appears for everyone once the authority
 * accepts it.
 */
export function PingOverlays() {
  const picker = useComms((s) => s.picker);
  usePingKeys();
  const types = pingTypes();
  const choose = (pingType: string) => {
    if (isTouch()) setPicker({ mode: 'PLACING', pingType });
    else {
      placePing(pingType);
      setPicker({ mode: 'CLOSED' });
    }
  };
  const placing = picker.mode === 'PLACING' ? types.find((t) => t.id === picker.pingType) : null;
  return (
    <>
      {picker.mode === 'PICKING' && (
        <div className={`ui-interactive ${styles.picker}`} role="menu" data-testid="ping-picker">
          {types.map((t, i) => (
            <button
              key={t.id}
              type="button"
              role="menuitem"
              className={styles.pickerItem}
              style={{ '--ping-color': t.color } as CSSProperties}
              onClick={() => choose(t.id)}
              data-testid={`ping-type-${t.id}`}
            >
              <PingGlyph icon={t.icon} size={26} />
              <span className={styles.pickerName}>{resolveText(t.name)}</span>
              {i < 9 && <kbd className={styles.key}>{i + 1}</kbd>}
            </button>
          ))}
        </div>
      )}
      {placing && (
        <>
          {/* Catches the tap that places the ping; the HUD stays above it. */}
          <TapCatcher
            onTap={(x, y) => {
              placePing(placing.id, x, y);
              setPicker({ mode: 'CLOSED' });
            }}
          />
          <div className={`ui-interactive ${styles.placingBar}`} role="status">
            <span style={{ color: placing.color }}>
              <PingGlyph icon={placing.icon} size={18} />
            </span>
            Tap the ground to mark {resolveText(placing.name).toLowerCase()}
            <button
              type="button"
              className={styles.placingCancel}
              onClick={() => setPicker({ mode: 'CLOSED' })}
            >
              Cancel
            </button>
          </div>
        </>
      )}
      <CommsNotice placement="hud" />
    </>
  );
}

/** G opens and closes the picker; with it open, 1–9 place that type and Escape closes it. */
function usePingKeys(): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || isTyping(e.target)) return;
      if (viewStore.getState().inventoryOpen || commsStore.getState().chatOpen) return;
      const picker = commsStore.getState().picker;
      if (e.code === 'KeyG') {
        e.preventDefault();
        setPicker(picker.mode === 'CLOSED' ? { mode: 'PICKING' } : { mode: 'CLOSED' });
        return;
      }
      if (picker.mode === 'CLOSED') return;
      if (e.code === 'Escape') {
        setPicker({ mode: 'CLOSED' });
        return;
      }
      const digit = /^(?:Digit|Numpad)([1-9])$/.exec(e.code)?.[1];
      const type = digit ? pingTypes()[Number(digit) - 1] : undefined;
      if (!type) return;
      e.preventDefault();
      placePing(type.id);
      setPicker({ mode: 'CLOSED' });
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      setPicker({ mode: 'CLOSED' });
    };
  }, []);
}

/**
 * A full-screen layer that reports one tap, in normalized device coordinates. Only a press that
 * started on it counts: the end of the touch that chose the type (or the mouse events a touch
 * browser sends after it) lands here as the layer appears, and must not place a ping. It places
 * on the click, not the pointer-up, so the layer is still there to take that click: let through,
 * it would reach the game canvas, which takes a click as a request for pointer lock.
 */
function TapCatcher({ onTap }: { onTap: (ndcX: number, ndcY: number) => void }) {
  const pressed = useRef(false);
  return (
    <div
      className={`ui-interactive ${styles.tapCatcher}`}
      data-testid="ping-tap-catcher"
      onPointerDown={() => {
        pressed.current = true;
      }}
      onPointerCancel={() => {
        pressed.current = false;
      }}
      onClick={(e) => {
        if (!pressed.current) return;
        pressed.current = false;
        onTap((e.clientX / window.innerWidth) * 2 - 1, 1 - (e.clientY / window.innerHeight) * 2);
      }}
    />
  );
}
