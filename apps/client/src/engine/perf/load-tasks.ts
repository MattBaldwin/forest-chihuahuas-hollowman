import { GAME_LOAD_PHASES, type GameLoadPhase } from './load-marks';

/**
 * The game load as the player feels it (#161): when each `fch:game:*` phase was reached, and the
 * longest main-thread task between the start of the load (Play) and the first frame. Bible NN 11
 * and #161 ask for none over 100 ms. The benchmark reports it, so a run on a real device checks
 * what headless CI (a software GPU) cannot.
 */
export interface LoadTasks {
  /** ms from `load-start` to each phase reached. */
  phases: Partial<Record<GameLoadPhase, number>>;
  /** The longest task overlapping load-start → first-frame, or null without the Long Tasks API. */
  longestTaskMs: number | null;
  /** Tasks over 100 ms in that window (null without the Long Tasks API). */
  tasksOver100: number | null;
}

/** The long-task budget between Play and the first frame. */
export const LOAD_TASK_BUDGET_MS = 100;

interface Task {
  startTime: number;
  duration: number;
}

/** Summarise the marks and the observed tasks (pure; unit tested). */
export function summariseLoad(
  marks: Partial<Record<GameLoadPhase, number>>,
  tasks: readonly Task[] | null,
): LoadTasks | null {
  const start = marks['load-start'];
  if (start === undefined) return null;
  const phases: LoadTasks['phases'] = {};
  for (const p of GAME_LOAD_PHASES) {
    const t = marks[p];
    if (t !== undefined) phases[p] = Math.round(t - start);
  }
  if (!tasks) return { phases, longestTaskMs: null, tasksOver100: null };
  const end = marks['first-frame'] ?? Infinity;
  const inWindow = tasks.filter((t) => t.startTime + t.duration > start && t.startTime < end);
  return {
    phases,
    longestTaskMs: Math.round(inWindow.reduce((m, t) => Math.max(m, t.duration), 0)),
    tasksOver100: inWindow.filter((t) => t.duration > LOAD_TASK_BUDGET_MS).length,
  };
}

/**
 * Start recording long tasks (call before Play). `read()` returns the latest load's summary, or
 * null before a load has started.
 */
export function watchLoadTasks(): { read(): LoadTasks | null; stop(): void } {
  let tasks: Task[] | null = null;
  let observer: PerformanceObserver | null = null;
  const supported =
    typeof PerformanceObserver !== 'undefined' &&
    (PerformanceObserver.supportedEntryTypes ?? []).includes('longtask');
  if (supported) {
    tasks = [];
    const list = tasks;
    observer = new PerformanceObserver((entries) => {
      for (const e of entries.getEntries())
        list.push({ startTime: e.startTime, duration: e.duration });
    });
    observer.observe({ type: 'longtask', buffered: true });
  }
  return {
    read() {
      const marks: Partial<Record<GameLoadPhase, number>> = {};
      for (const p of GAME_LOAD_PHASES) {
        const entry = performance.getEntriesByName(`fch:game:${p}`, 'mark').at(-1);
        if (entry) marks[p] = entry.startTime;
      }
      return summariseLoad(marks, tasks);
    },
    stop() {
      observer?.disconnect();
    },
  };
}
