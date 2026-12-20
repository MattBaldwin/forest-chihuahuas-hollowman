/**
 * Compares measurements with their budgets and the recorded known debt (pure; unit tested).
 *
 * - Within budget: `ok`.
 * - Over budget with no debt entry: `over` (fails the build).
 * - Over budget with a debt entry, at or below the entry's cap: `debt` (passes, printed in the
 *   report with the issue that will fix it). Above the cap: `debt-grew` (fails): debt may shrink,
 *   never grow.
 * - Within budget while a debt entry still exists: `debt-paid` (passes; a reminder to delete the
 *   entry so the cap cannot hide a later regression).
 */

export type Unit = 'count' | 'bytes' | 'ms' | 'bytes/s';

export interface Measurement {
  /** Stable id, e.g. `MEDIUM.camp.drawCalls`, `firstPlayableBytes`. */
  id: string;
  label: string;
  value: number;
  budget: number;
  unit: Unit;
}

export interface DebtEntry {
  id: string;
  /** What was measured when the debt was recorded. */
  measured: number;
  /** The most it may reach before the gate fails (the measurement plus a small margin). */
  cap: number;
  /** The issue that will bring it under budget, e.g. `#160`. */
  issue: string;
  note: string;
}

export type CheckStatus = 'ok' | 'over' | 'debt' | 'debt-grew' | 'debt-paid';

export interface CheckResult extends Measurement {
  status: CheckStatus;
  debt?: DebtEntry;
}

/** Margin a debt entry's cap gets over the measured value (render counters wobble a little as
 *  the bots move in and out of view). */
export const DEBT_MARGIN = 1.1;

export function checkBudgets(
  measurements: readonly Measurement[],
  debt: readonly DebtEntry[],
): CheckResult[] {
  const byId = new Map(debt.map((d) => [d.id, d]));
  return measurements.map((m) => {
    const d = byId.get(m.id);
    let status: CheckStatus;
    if (m.value <= m.budget) status = d ? 'debt-paid' : 'ok';
    else if (!d) status = 'over';
    else status = m.value <= d.cap ? 'debt' : 'debt-grew';
    return d ? { ...m, status, debt: d } : { ...m, status };
  });
}

export function failed(results: readonly CheckResult[]): CheckResult[] {
  return results.filter((r) => r.status === 'over' || r.status === 'debt-grew');
}

/** A debt entry for a measurement that is over budget today. */
export function debtFor(m: Measurement, issue: string, note: string): DebtEntry {
  // Rounded first, so 700 × 1.1 is 770 and not 771 (floating point).
  const scaled = round(m.value * DEBT_MARGIN);
  const cap = m.unit === 'count' ? Math.ceil(scaled) : scaled;
  return { id: m.id, measured: m.value, cap: round(cap), issue, note };
}

function round(v: number): number {
  return Math.round(v * 1000) / 1000;
}

const MB = 1024 * 1024;

export function formatValue(value: number, unit: Unit): string {
  switch (unit) {
    case 'bytes':
      return value >= MB ? `${(value / MB).toFixed(1)} MB` : `${(value / 1024).toFixed(1)} KB`;
    case 'bytes/s':
      return `${(value / 1024).toFixed(1)} KB/s`;
    case 'ms':
      return `${value.toFixed(3)} ms`;
    default:
      return value.toLocaleString('en-US');
  }
}

const ICON: Record<CheckStatus, string> = {
  ok: '✅ ok',
  over: '❌ over budget',
  debt: '⚠️ known debt',
  'debt-grew': '❌ debt grew',
  'debt-paid': '🎉 under budget: delete the debt entry',
};

/** The report as a Markdown table (CI step summary and the PR). */
export function markdownReport(results: readonly CheckResult[]): string {
  const rows = results.map(
    (r) =>
      `| ${r.label} | ${formatValue(r.value, r.unit)} | ${formatValue(r.budget, r.unit)} | ${ICON[r.status]}${
        r.debt ? ` (${r.debt.issue}, cap ${formatValue(r.debt.cap, r.unit)})` : ''
      } |`,
  );
  return ['| Metric | Measured | Budget | Status |', '| --- | ---: | ---: | --- |', ...rows].join(
    '\n',
  );
}
