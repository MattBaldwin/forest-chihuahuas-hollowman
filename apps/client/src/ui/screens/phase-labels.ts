import { PHASES, TICK_MS, type Phase } from '@fch/protocol';
import type { ClientGameState, PhaseClockView } from '../../state/game-store';

const NAMES: Readonly<Record<Phase, string>> = {
  DAY: 'Day',
  DUSK: 'Dusk',
  NIGHT: 'Night',
  DAWN: 'Dawn',
};

/** `m:ss` for a non-negative number of ms, rounded up (it reads 0:00 only when time is up). */
export function formatCountdown(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export interface PhaseLabel {
  /** "Night 3" (art direction → HUD). */
  title: string;
  /** "2:41 until dawn", or null when the clock is not known yet. */
  detail: string | null;
}

/**
 * The HUD's day/night line, from the snapshot's phase and the clock the authority last sent.
 * Until the clock matches the snapshot's phase (an event and a snapshot can arrive a frame
 * apart), only the phase is shown.
 */
export function phaseLabel(phase: Phase, clock: PhaseClockView | null, tick: number): PhaseLabel {
  if (!clock || clock.phase !== phase) return { title: NAMES[phase], detail: null };
  const next = PHASES[(PHASES.indexOf(phase) + 1) % PHASES.length] as Phase;
  const left = clock.endsAtMs - tick * TICK_MS;
  return {
    title: `${NAMES[phase]} ${clock.day}`,
    detail: `${formatCountdown(left)} until ${NAMES[next].toLowerCase()}`,
  };
}

/**
 * The clock card's two lines, each a string selected from the store (#393): its text changes
 * once a second, so the HUD re-renders once a second, not on every snapshot (React #185).
 */
export const selectPhaseTitle = (s: ClientGameState): string =>
  phaseLabel(s.phase, s.phaseClock, s.tick).title;
export const selectPhaseDetail = (s: ClientGameState): string | null =>
  phaseLabel(s.phase, s.phaseClock, s.tick).detail;
