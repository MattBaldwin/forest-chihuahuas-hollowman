import { describe, expect, it } from 'vitest';
import {
  checkBudgets,
  debtFor,
  failed,
  markdownReport,
  type Measurement,
} from '../src/budget-check';
import { issueFor } from '../src/debt-issues';

const m = (id: string, value: number, budget: number): Measurement => ({
  id,
  label: id,
  value,
  budget,
  unit: 'count',
});

describe('budget check', () => {
  it('passes within budget and fails over it', () => {
    const results = checkBudgets([m('a', 10, 10), m('b', 11, 10)], []);
    expect(results.map((r) => r.status)).toEqual(['ok', 'over']);
    expect(failed(results).map((r) => r.id)).toEqual(['b']);
  });

  it('lets recorded debt pass while it does not grow past its cap', () => {
    const debt = [debtFor(m('a', 700, 600), '#160', 'shadows')];
    expect(debt[0]).toMatchObject({ measured: 700, cap: 770, issue: '#160' });
    expect(checkBudgets([m('a', 720, 600)], debt)[0]!.status).toBe('debt');
    expect(checkBudgets([m('a', 771, 600)], debt)[0]!.status).toBe('debt-grew');
    expect(failed(checkBudgets([m('a', 771, 600)], debt))).toHaveLength(1);
  });

  it('flags debt that is paid off, without failing', () => {
    const debt = [debtFor(m('a', 700, 600), '#160', 'shadows')];
    const results = checkBudgets([m('a', 500, 600)], debt);
    expect(results[0]!.status).toBe('debt-paid');
    expect(failed(results)).toHaveLength(0);
  });

  it('prints a table with the owning issue', () => {
    const debt = [debtFor(m('a', 700, 600), '#160', 'shadows')];
    const table = markdownReport(checkBudgets([m('a', 700, 600), m('b', 1, 2)], debt));
    expect(table).toContain('| a | 700 | 600 | ⚠️ known debt (#160, cap 770) |');
    expect(table).toContain('| b | 1 | 2 | ✅ ok |');
  });

  it('routes debt to the audit lane that owns it', () => {
    expect(issueFor('net.snapshotBytesPerSecond').issue).toBe('#159');
    expect(issueFor('load.firstPlayableBytes').issue).toBe('#161');
    expect(issueFor('MEDIUM.camp.drawCalls').issue).toBe('#160');
    expect(issueFor('path.uploads.bytesWorst').issue).toBe('#412');
    expect(issueFor('path.uploadsAtCamp.bytesWorst').issue).toBe('#444');
  });
});
