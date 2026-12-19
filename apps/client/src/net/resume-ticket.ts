/**
 * The reconnection token of the multiplayer game this tab is in, kept in `sessionStorage` so a
 * reload (or a crash and reopen of the tab) can take the player's seat back while the server
 * still holds it (`RECONNECT_WINDOW_MS`). Per tab, so two tabs never fight over one seat.
 */
export interface ResumeTicket {
  /** Colyseus reconnection token (`roomId:token`). */
  token: string;
  /** The game code, for display while resuming. */
  code: string;
}

export const RESUME_STORAGE_KEY = 'fch.resume';

type TicketStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** `sessionStorage`, or null where it is unavailable (privacy modes, workers, Node). */
function defaultStorage(): TicketStorage | null {
  try {
    return globalThis.sessionStorage ?? null;
  } catch {
    return null;
  }
}

export function loadResumeTicket(storage = defaultStorage()): ResumeTicket | null {
  try {
    const raw = storage?.getItem(RESUME_STORAGE_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<ResumeTicket> | null;
    if (typeof value?.token === 'string' && typeof value.code === 'string') {
      return { token: value.token, code: value.code };
    }
  } catch {
    // Corrupt or blocked: treat as no ticket.
  }
  return null;
}

export function saveResumeTicket(ticket: ResumeTicket, storage = defaultStorage()): void {
  try {
    storage?.setItem(RESUME_STORAGE_KEY, JSON.stringify(ticket));
  } catch {
    // Storage full or blocked: reloading will not resume, everything else still works.
  }
}

export function clearResumeTicket(storage = defaultStorage()): void {
  try {
    storage?.removeItem(RESUME_STORAGE_KEY);
  } catch {
    // Nothing to do.
  }
}
