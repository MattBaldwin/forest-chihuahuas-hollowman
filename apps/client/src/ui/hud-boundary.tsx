import { Component, type ErrorInfo, type ReactNode } from 'react';
import { DEBUG_HANDLES } from '../debug';
import { BreakProbe } from './hud-break';

/**
 * One broken HUD part must not take the rest away (#404). React unmounts the whole interface on
 * an uncaught render error, the touch controls with it, while the game runs on underneath. Each
 * independent part sits in its own boundary instead: a part that throws is logged, left out for a
 * moment, then mounted again. A part that keeps failing stays off after a few tries, so it never
 * loops; the touch controls (`always`) keep trying, more slowly. Presentation only.
 */

/** How long a failed part stays out before it is mounted again, ms. */
export const RETRY_MS = 1000;
/** Failures in a row after which an ordinary part stays off. */
export const MAX_FAILURES = 3;
/** Mounted this long without failing, a part's earlier failures are forgotten, ms. */
export const HEALTHY_MS = 10_000;
/** The longest wait between tries for a part that always tries again, ms. */
export const MAX_RETRY_MS = 8000;

/**
 * When to mount a failed part again: the wait in ms, or null to leave it off. `failures` counts
 * the failures in a row, this one included. `always` parts never stay off: their wait doubles up
 * to `MAX_RETRY_MS`.
 */
export function retryDelay(failures: number, always: boolean): number | null {
  if (failures <= 0) return 0;
  if (always) return Math.min(MAX_RETRY_MS, RETRY_MS * 2 ** (failures - 1));
  return failures >= MAX_FAILURES ? null : RETRY_MS;
}

/** What a failure log line says: the part, the error and where in the components it came from. */
export function failureReport(part: string, error: unknown, componentStack?: string | null) {
  const e = error instanceof Error ? error : new Error(String(error));
  return {
    part,
    message: e.message,
    stack: e.stack ?? '',
    componentStack: componentStack ?? '',
  };
}

interface Props {
  /** The part's name, for the log and for the debug switch that breaks it (`hud-break`). */
  name: string;
  /** Keep trying, however often it fails (the touch controls). */
  always?: boolean;
  /** Called on each failure, before the part is left out (release held touches, close a panel). */
  onFailure?: () => void;
  children: ReactNode;
}

interface State {
  failed: boolean;
  /** Bumped on each new try: a fresh mount, not the broken instance again. */
  attempt: number;
}

export class HudBoundary extends Component<Props, State> {
  override state: State = { failed: false, attempt: 0 };
  private failures = 0;
  private mountedAt = 0;
  private retry: ReturnType<typeof setTimeout> | null = null;

  static getDerivedStateFromError(): Partial<State> {
    return { failed: true };
  }

  override componentDidMount(): void {
    this.mountedAt = Date.now();
  }

  override componentDidCatch(error: unknown, info: ErrorInfo): void {
    // A part that ran fine for a while starts its count again.
    if (Date.now() - this.mountedAt > HEALTHY_MS) this.failures = 0;
    this.failures++;
    const report = failureReport(this.props.name, error, info.componentStack);
    console.error(
      `[hud] "${report.part}" failed (${this.failures} in a row): ${report.message}`,
      report.stack,
      report.componentStack,
    );
    try {
      this.props.onFailure?.();
    } catch (e) {
      console.error(`[hud] "${report.part}" cleanup failed`, e);
    }
    const wait = retryDelay(this.failures, this.props.always ?? false);
    if (wait === null) {
      console.error(`[hud] "${report.part}" stays off after ${this.failures} failures`);
      return;
    }
    if (this.retry !== null) clearTimeout(this.retry);
    this.retry = setTimeout(() => {
      this.retry = null;
      this.mountedAt = Date.now();
      this.setState((s) => ({ failed: false, attempt: s.attempt + 1 }));
    }, wait);
  }

  override componentWillUnmount(): void {
    if (this.retry !== null) clearTimeout(this.retry);
    this.retry = null;
  }

  override render(): ReactNode {
    if (this.state.failed) return null;
    return (
      <PartMount key={this.state.attempt}>
        {DEBUG_HANDLES && <BreakProbe part={this.props.name} />}
        {this.props.children}
      </PartMount>
    );
  }
}

/** A keyed wrapper, so each try mounts the part afresh. */
function PartMount({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
