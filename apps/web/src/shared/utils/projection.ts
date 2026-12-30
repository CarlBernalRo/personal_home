import type { PaySchedule } from '../types/paySchedule';
import { isAutoDebit, monthEntries, monthKey, monthRange } from './fixedExpenses';
import { nextPayDate, type PayDate } from './paySchedule';

const DAY_MS = 86_400_000;
const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

/** One amount still to leave the account before the next salary. */
export interface Outflow {
  /** `${expenseId}|${occurrenceMonth}`, unique per owed occurrence. */
  id: string;
  concept: string;
  /** Day it leaves the account: its due date, or today when it is already overdue. */
  date: Date;
  amount: number;
  /** The bank debits it by itself (no action needed, but the money has to be there). */
  auto: boolean;
  overdue: boolean;
  /** Of `amount`, what the others of a shared fixed expense pay back through the group (0 when it isn't shared). */
  othersShare: number;
}

/** Money expected back before the next salary, besides the salary itself. */
export interface Inflow {
  id: string;
  concept: string;
  amount: number;
  /** `return`: the others' part of a shared fixed payment still to be made; `receivable`: what a group owes already. */
  kind: 'return' | 'receivable';
}

export interface PayProjection {
  nextPay: PayDate;
  outflows: Outflow[];
  /** Everything still to pay before the next salary. */
  pendingTotal: number;
  autoTotal: number;
  manualTotal: number;
  /** Held back for occasional expenses (gasoline, card, household debts). */
  reserved: number;
  /** Expected back: the others' part of the shared fixed payments ahead, and what the groups already owe. */
  inflows: Inflow[];
  returnsTotal: number;
  receivablesTotal: number;
  /** What the user owes in groups and is not held back in `reserved`: it comes out before the salary too. */
  debts: { id: string; concept: string; amount: number }[];
  debtsTotal: number;
  /** What the account would hold the day the next salary arrives, counting what is expected back. */
  endBalance: number;
  /** The same without counting anything that is expected back (the worst case). */
  endBalanceAlone: number;
  /** First day the account would run short because of fixed payments; null if it never does. */
  shortfallOn: Date | null;
}

/**
 * Where the account stands when the next salary arrives: the money on hand minus every fixed
 * payment still owed before then (overdue ones count today) and what is reserved for occasional
 * expenses. Null when there is no pay date ahead.
 */
export function projectToNextPay<E extends Parameters<typeof monthEntries>[0][number]>(
  cash: number,
  schedule: PaySchedule,
  expenses: E[],
  payments: Map<string, { paidAmount: number }>,
  today: Date,
  reserved = 0,
  /** Pay dates already paid ahead of time: the projection runs to the pay day after them. */
  covered: Date[] = [],
  /** What the groups owe the user today. */
  receivables: { id: string; concept: string; amount: number }[] = [],
  /** What the user owes in groups that no reserve already holds back (a reserved debt is in `reserved`). */
  debts: { id: string; concept: string; amount: number }[] = [],
): PayProjection | null {
  const nextPay = nextPayDate(schedule, today, covered);
  if (!nextPay) return null;

  const day = startOfDay(today);
  const end = nextPay.date.getTime();
  const months = monthRange(monthKey(today), monthKey(new Date(end - DAY_MS)));

  const seen = new Set<string>();
  const outflows: Outflow[] = [];
  for (const m of months) {
    for (const e of monthEntries(expenses, m, payments, today)) {
      if (!e.due) continue;
      for (const line of e.owed) {
        const id = `${e.fe.id}|${line.occMonth}`;
        if (seen.has(id)) continue;
        const isArrear = e.arrears.some((a) => a.occMonth === line.occMonth);
        const late = isArrear || e.due.getTime() < day.getTime();
        const date = late ? day : e.due;
        if (date.getTime() >= end) continue;
        seen.add(id);
        outflows.push({
          id,
          concept: (e.fe as any).concept ?? '',
          date,
          amount: line.amount,
          auto: !late && isAutoDebit(e.fe, line.occMonth),
          overdue: late,
          othersShare: othersShareOf(e.fe as any, line.occMonth, line.amount),
        });
      }
    }
  }
  outflows.sort((a, b) => a.date.getTime() - b.date.getTime() || b.amount - a.amount);

  const sum = (list: Outflow[]) => list.reduce((t, o) => t + o.amount, 0);
  let running = cash;
  let shortfallOn: Date | null = null;
  for (const o of outflows) {
    running -= o.amount;
    if (running < 0 && !shortfallOn) shortfallOn = o.date;
  }
  const pendingTotal = sum(outflows);

  const inflows: Inflow[] = [
    ...outflows.filter((o) => o.othersShare > 0).map((o) => ({ id: `ret|${o.id}`, concept: o.concept, amount: o.othersShare, kind: 'return' as const })),
    ...receivables.filter((r) => r.amount > 0).map((r) => ({ id: `rec|${r.id}`, concept: r.concept, amount: r.amount, kind: 'receivable' as const })),
  ];
  const returnsTotal = inflows.filter((i) => i.kind === 'return').reduce((t, i) => t + i.amount, 0);
  const receivablesTotal = inflows.filter((i) => i.kind === 'receivable').reduce((t, i) => t + i.amount, 0);
  const owedList = debts.filter((d) => d.amount > 0);
  const debtsTotal = owedList.reduce((t, d) => t + d.amount, 0);
  const endBalanceAlone = cash - pendingTotal - reserved - debtsTotal;

  return {
    nextPay,
    outflows,
    pendingTotal,
    autoTotal: sum(outflows.filter((o) => o.auto)),
    manualTotal: sum(outflows.filter((o) => !o.auto)),
    reserved,
    inflows,
    debts: owedList,
    debtsTotal,
    returnsTotal,
    receivablesTotal,
    endBalance: endBalanceAlone + returnsTotal + receivablesTotal,
    endBalanceAlone,
    // when nothing comes back in time: the day the money really runs out
    shortfallOn,
  };
}

/**
 * The part of one month of a fixed expense that the others of its group pay back: the owner pays the whole
 * amount and the group records the rest as owed to them. Zero when the expense isn't shared that month.
 */
export function othersShareOf(
  fe: { userId?: string; household?: { from: string; splitMode: 'equal' | 'percentage'; shares: { memberId: string; percentage?: number }[] } | null },
  occMonth: string,
  amount: number,
): number {
  const link = fe.household;
  if (!link || !link.shares?.length || occMonth < link.from) return 0;
  const owner = fe.userId;
  const mine = link.splitMode === 'percentage'
    ? (link.shares.find((x) => x.memberId === owner)?.percentage ?? 0) / 100
    : link.shares.some((x) => x.memberId === owner) ? 1 / link.shares.length : 0;
  return Math.round(amount * Math.max(0, Math.min(1, 1 - mine)));
}

/**
 * Group debts that no active household-debt budget holds back this month: those budgets reserve what is owed in
 * the groups they follow (all of them when they name none), so only the rest still has to come out on its own.
 */
export function unreservedDebts<L extends { householdId: string; remaining: number }>(
  lines: L[],
  budgets: { active: boolean; source?: string; householdIds?: string[] | null }[],
  isFollowing: (b: any) => boolean,
): L[] {
  const following = budgets.filter((b) => b.active && b.source === 'household-debt' && isFollowing(b));
  return lines.filter((l) => !following.some((b) => !b.householdIds?.length || b.householdIds.includes(l.householdId)));
}
