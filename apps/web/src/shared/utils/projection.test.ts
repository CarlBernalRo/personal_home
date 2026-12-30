import { describe, it, expect } from 'vitest';
import { othersShareOf, projectToNextPay, unreservedDebts } from './projection';
import type { PaySchedule } from '../types/paySchedule';

const d = (y: number, m: number, day: number) => new Date(y, m - 1, day);
const schedule: PaySchedule = { rules: [{ kind: 'last-business-day', amount: 5_000_000 }], weekendAdjust: 'before' };

const fe = (id: string, concept: string, paymentDay: number, estimatedAmount: number, extra: object = {}) => ({
  id, concept, paymentDay, estimatedAmount, frequency: 'fijo' as const, startMonth: '2026-11', ...extra,
});

describe('projectToNextPay', () => {
  const today = d(2026, 11, 10);

  it('adds up what is still owed before the next salary and splits auto from manual', () => {
    const expenses = [
      fe('a', 'Arriendo', 15, 1_000_000),
      fe('b', 'Netflix', 20, 40_000, { autoDebit: [{ from: '2026-11' }] }),
      fe('c', 'Luz', 5, 90_000), // unpaid and past due: counts today
      fe('d', 'Internet', 3, 80_000), // paid
      fe('e', 'Seguro', 30, 200_000), // due on the pay day itself: belongs to the next period
    ];
    const payments = new Map([['d|2026-11', { paidAmount: 80_000 }]]);
    const p = projectToNextPay(2_000_000, schedule, expenses, payments, today, 300_000)!;
    expect(p.nextPay.date).toEqual(d(2026, 11, 30));
    expect(p.outflows.map((o) => o.concept)).toEqual(['Luz', 'Arriendo', 'Netflix']);
    expect(p.outflows[0]).toMatchObject({ overdue: true, auto: false });
    expect(p.autoTotal).toBe(40_000);
    expect(p.manualTotal).toBe(1_090_000);
    expect(p.endBalance).toBe(2_000_000 - 1_130_000 - 300_000);
    expect(p.shortfallOn).toBeNull();
  });

  it('reports the first day the account runs short', () => {
    const expenses = [fe('a', 'Arriendo', 15, 1_000_000), fe('b', 'Colegio', 25, 900_000)];
    const p = projectToNextPay(1_500_000, schedule, expenses, new Map(), today)!;
    expect(p.shortfallOn).toEqual(d(2026, 11, 25));
    expect(p.endBalance).toBe(-400_000);
  });

  it('does not count paused expenses', () => {
    const expenses = [fe('a', 'Arriendo', 15, 1_000_000, { pauses: [{ from: '2026-11' }] })];
    const p = projectToNextPay(500_000, schedule, expenses, new Map(), today)!;
    expect(p.outflows).toHaveLength(0);
  });
});

describe('what comes back before the next salary', () => {
  const today = d(2026, 11, 10);
  const shared = (extra: object = {}) => fe('ap', 'Apartamento', 15, 1_000_001, {
    userId: 'me', household: { householdId: 'h1', from: '2026-11', splitMode: 'equal', shares: [{ memberId: 'me' }, { memberId: 'ale' }] }, ...extra,
  });

  it('counts the others\' part of a shared fixed still to be paid, apart from the worst case', () => {
    const p = projectToNextPay(2_000_000, schedule, [shared()], new Map(), today)!;
    expect(p.pendingTotal).toBe(1_000_001); // the owner pays all of it
    expect(p.returnsTotal).toBe(500_001); // and half comes back (rounded)
    expect(p.endBalanceAlone).toBe(999_999);
    expect(p.endBalance).toBe(999_999 + 500_001);
    expect(p.inflows).toEqual([{ id: 'ret|ap|2026-11', concept: 'Apartamento', amount: 500_001, kind: 'return' }]);
  });

  it('adds what the groups owe and takes out unreserved group debts', () => {
    const p = projectToNextPay(1_000_000, schedule, [], new Map(), today, 0, [],
      [{ id: 'r', concept: 'Ale te debe', amount: 57_699 }], [{ id: 'x', concept: 'Mercado', amount: 20_000 }])!;
    expect(p.receivablesTotal).toBe(57_699);
    expect(p.debtsTotal).toBe(20_000);
    expect(p.endBalanceAlone).toBe(980_000);
    expect(p.endBalance).toBe(1_037_699);
  });

  it('nothing comes back once paid (it is already a group receivable) or before the link starts', () => {
    const paid = new Map([['ap|2026-11', { paidAmount: 1_000_001 }]]);
    expect(projectToNextPay(2_000_000, schedule, [shared()], paid, today)!.returnsTotal).toBe(0);
    expect(othersShareOf(shared() as any, '2026-10', 1_000)).toBe(0);
  });

  it('splits by percentage and gives nothing back when the owner is not in the split', () => {
    const pct = { userId: 'me', household: { from: '2026-01', splitMode: 'percentage' as const, shares: [{ memberId: 'me', percentage: 70 }, { memberId: 'ale', percentage: 30 }] } };
    expect(othersShareOf(pct, '2026-11', 1_000_000)).toBe(300_000);
    const notMine = { userId: 'me', household: { from: '2026-01', splitMode: 'equal' as const, shares: [{ memberId: 'ale' }, { memberId: 'eva' }] } };
    expect(othersShareOf(notMine, '2026-11', 1_000_000)).toBe(1_000_000);
  });

  it('a household-debt budget holds back the debts of the groups it follows', () => {
    const lines = [{ householdId: 'h1', remaining: 10 }, { householdId: 'h2', remaining: 20 }];
    expect(unreservedDebts(lines, [{ active: true, source: 'household-debt', householdIds: ['h1'] }], () => true)).toEqual([lines[1]]);
    expect(unreservedDebts(lines, [{ active: true, source: 'household-debt', householdIds: [] }], () => true)).toEqual([]);
    expect(unreservedDebts(lines, [{ active: true, source: 'household-debt' }], () => false)).toEqual(lines);
  });
});
