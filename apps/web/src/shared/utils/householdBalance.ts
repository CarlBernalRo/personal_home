import { creditorOf } from './householdCreditors';
import { inPaymentOrder } from './householdSettlement';

/**
 * THE household engine. Every figure about who owes whom comes from here, whatever the screen, the bot or the alert.
 *
 * Facts, as stored in `householdDebts`:
 * - a `Deuda` says "debtor owes creditor `amount`" — born from a shared expense (one row per settled edge), a loan
 *   installment, or anything else registered;
 * - an `Abono` says "debtor handed creditor `amount`" — real money that moved, whatever debt it was tied to (or none).
 * Crossings move no money: they only say two debts compensate each other, so they never change anyone's balance.
 *
 * Each person's position is `owed to them − what they owe + what they paid − what they received`: below zero they would
 * still have to pay that much if everything were set against everything, above zero they would be owed that much.
 * Positions always add up to zero.
 *
 * Two ways of reading what is still open, as the household chose:
 *
 * - SEPARATE (the default): every debt stays open until it is paid or crossed on purpose. Between two people, what one
 *   owes the other and what the other owes back are two different things: nothing is set off by itself. A debt is
 *   covered by its crossings, then by the abonos tied to it, then by the payments its debtor made to that same creditor
 *   without tying them (oldest debt first). Paying a creditor more than was owed leaves that creditor owing it back.
 *   `pairs` says, for each two people and direction, what is still owed.
 *
 * - NETTED (a household that crossed its accounts and pays by the plan): each debt's coverage follows from its debtor's
 *   position, so it never depends on HOW people paid (debt by debt, by the plan, more than owed, to someone else): if the
 *   debtor is even or owed, all their debts are covered (compensated by what is owed to them); if they still owe X, X stays
 *   open on their debts — crossings and abonos tied to a debt cover that debt first, the rest oldest-first.
 */

type Rec = Record<string, any>;

export interface PersonBalance {
  uid: string;
  /** Every registered debt where this person is the creditor (their share of expenses others owe them, loans they gave…). */
  owedToThem: number;
  /** Every registered debt where this person is the debtor. */
  owes: number;
  /** Money this person handed to others. */
  paid: number;
  /** Money others handed to this person. */
  received: number;
  /** owedToThem − owes + paid − received. < 0: still has to pay that much · > 0: is owed that much. */
  position: number;
  /** Received more than they were owed: money to give back on top of every debt of theirs. */
  owesBack: number;
}

export interface DebtCoverage {
  /** Covered by a crossing against a debt of the other person. */
  crossed: number;
  /** Covered by abonos tied to this debt. */
  abonado: number;
  /** Separate mode: covered by payments its debtor made to the same creditor without tying them to a debt. */
  general: number;
  /** Netted mode only: covered because the debtor's overall position already pays it (what others owe them). */
  netted: number;
  remaining: number;
}

/** What one person still owes another (separate mode), and of it, what is money paid to them beyond their debts. */
export interface PairBalance {
  from: string;
  to: string;
  amount: number;
  /** The part that is money `to` received from `from` beyond what `from` owed them (to be given back). */
  overpaid: number;
}

export interface BalanceOptions {
  /** The household crossed its accounts and pays by the plan: debts are set off against each other (netted mode). */
  netted?: boolean;
}

export interface Inconsistency {
  kind: 'unknown-counterpart';
  id: string;
  amount: number;
}

/** A debt row as the screens read it once the engine ran: `remaining` is what is still open on it. */
export type CoveredDebt<T> = T & {
  remaining: number;
  coverage: DebtCoverage;
  /** What was paid on it: tied abonos + untied payments to the same creditor + (netted mode) compensation. */
  paidAbono: number;
  /** Netted mode: the part of `paidAbono` that comes from compensation, not from payments. */
  creditApplied: number;
};

export interface HouseholdBalances<T extends Rec> {
  people: Map<string, PersonBalance>;
  /** Every row given, with the debts annotated. Abonos are returned untouched. */
  rows: (T | CoveredDebt<T>)[];
  /** Sum of every debt ever registered. */
  total: number;
  /** What of it is still open (= what still has to be paid, debt by debt). */
  remaining: number;
  /** Records whose counterpart cannot be told (old rows without creditor in a household of more than two). */
  unmatched: Inconsistency[];
  /** Separate mode: who still owes whom, per direction (both directions of a pair can be open at once). Empty when netted. */
  pairs: PairBalance[];
  netted: boolean;
}

/**
 * A record closed by the old period close (every row marked `cruzado` with no crossing behind it): it was declared
 * settled as a whole, so it no longer counts on either side. A debt crossed by a real crossing carries `crossedAmount`.
 */
export const isLegacyClosed = (r: Rec): boolean =>
  r.cruzado === true && (r.tipo === 'Abono' || ((r.crossedAmount as number) || 0) < (r.amount as number));

const blank = (uid: string): PersonBalance => ({ uid, owedToThem: 0, owes: 0, paid: 0, received: 0, position: 0, owesBack: 0 });

export function householdBalances<T extends Rec>(rows: T[], members: string[], opts: BalanceOptions = {}): HouseholdBalances<T> {
  const netted = !!opts.netted
  const people = new Map<string, PersonBalance>(members.map((m) => [m, blank(m)]));
  const person = (uid: string) => {
    let p = people.get(uid);
    if (!p) { p = blank(uid); people.set(uid, p); }
    return p;
  };
  const unmatched: Inconsistency[] = [];
  const tied = new Map<string, number>();
  const debtsOf = new Map<string, T[]>();
  // separate mode: per direction `debtor>creditor`, its debts and the money paid
  const pairKey = (a: string, b: string) => `${a}>${b}`;
  const pairDebts = new Map<string, T[]>();
  const pairPaid = new Map<string, number>();

  for (const r of rows) {
    const amount = Number(r.amount) || 0;
    if (amount <= 0 || isLegacyClosed(r) || !r.debtor) continue;
    const other = creditorOf(r as any, members);
    if (r.tipo === 'Abono') {
      if (other === r.debtor) continue;
      person(r.debtor).paid += amount;
      if (other) {
        person(other).received += amount;
        pairPaid.set(pairKey(r.debtor, other), (pairPaid.get(pairKey(r.debtor, other)) ?? 0) + amount);
      } else unmatched.push({ kind: 'unknown-counterpart', id: r.id, amount });
      if (r.saldaId) tied.set(r.saldaId, (tied.get(r.saldaId) ?? 0) + amount);
    } else if (r.tipo === 'Deuda') {
      if (other === r.debtor) continue;
      person(r.debtor).owes += amount;
      if (other) {
        person(other).owedToThem += amount;
        pairDebts.set(pairKey(r.debtor, other), [...(pairDebts.get(pairKey(r.debtor, other)) ?? []), r]);
      } else unmatched.push({ kind: 'unknown-counterpart', id: r.id, amount });
      debtsOf.set(r.debtor, [...(debtsOf.get(r.debtor) ?? []), r]);
    }
  }

  for (const p of people.values()) {
    p.position = Math.round(p.owedToThem - p.owes + p.paid - p.received);
    p.owesBack = Math.max(0, -p.position - p.owes);
  }

  const coverage = new Map<string, DebtCoverage>();
  const pairs: PairBalance[] = [];
  if (!netted) {
    // each direction on its own: the debts of A to B are only ever covered by what was crossed, or what A paid B
    const owed = new Map<string, { open: number; overpaid: number }>();
    const slot = (key: string) => { let o = owed.get(key); if (!o) { o = { open: 0, overpaid: 0 }; owed.set(key, o); } return o; };
    for (const key of new Set([...pairDebts.keys(), ...pairPaid.keys()])) {
      const list = inPaymentOrder(pairDebts.get(key) ?? []);
      let pool = pairPaid.get(key) ?? 0;
      const cov = list.map((d) => {
        const amount = Number(d.amount) || 0;
        const crossed = Math.min(Number(d.crossedAmount) || 0, amount);
        const abonado = Math.max(0, Math.min(tied.get(d.id) ?? 0, amount - crossed, pool));
        pool -= abonado;
        return { d, c: { crossed, abonado, general: 0, netted: 0, remaining: amount - crossed - abonado } as DebtCoverage };
      });
      // what was paid without (or beyond) a debt of its own goes to the oldest open ones of the same direction
      for (const x of cov) { const g = Math.min(x.c.remaining, pool); x.c.general = g; x.c.remaining -= g; pool -= g; }
      for (const x of cov) { coverage.set(x.d.id, x.c); slot(key).open += x.c.remaining; }
      // paid more than owed: whoever received it owes it back
      if (pool > 0) { const [from, to] = key.split('>'); slot(pairKey(to, from)).overpaid += pool; }
    }
    for (const [key, o] of owed) {
      const amount = Math.round(o.open + o.overpaid);
      if (amount <= 0) continue;
      const [from, to] = key.split('>');
      pairs.push({ from, to, amount, overpaid: Math.round(o.overpaid) });
    }
  }
  for (const [uid, list] of netted ? debtsOf : new Map<string, T[]>()) {
    const p = people.get(uid)!;
    const outstanding = Math.max(0, -p.position);
    let left = Math.max(0, p.owes - outstanding);
    const ordered = inPaymentOrder(list);
    const cov = new Map<string, DebtCoverage>(ordered.map((d) => [d.id, { crossed: 0, abonado: 0, general: 0, netted: 0, remaining: 0 }]));
    const take = (want: number) => { const t = Math.max(0, Math.min(want, left)); left -= t; return t; };
    for (const d of ordered) cov.get(d.id)!.crossed = take(Math.min(Number(d.crossedAmount) || 0, Number(d.amount)));
    for (const d of ordered) { const c = cov.get(d.id)!; c.abonado = take(Math.min(tied.get(d.id) ?? 0, Number(d.amount) - c.crossed)); }
    for (const d of ordered) { const c = cov.get(d.id)!; c.netted = take(Number(d.amount) - c.crossed - c.abonado); }
    for (const d of ordered) { const c = cov.get(d.id)!; c.remaining = Number(d.amount) - c.crossed - c.abonado - c.netted; coverage.set(d.id, c); }
  }

  let total = 0;
  let remaining = 0;
  const out = rows.map((r) => {
    if (r.tipo !== 'Deuda') return r;
    const amount = Number(r.amount) || 0;
    total += amount;
    // closed by the old period close, owed to oneself or with no amount: nothing is open on it
    const c = coverage.get(r.id) ?? { crossed: amount, abonado: 0, general: 0, netted: 0, remaining: 0 };
    remaining += c.remaining;
    return { ...r, remaining: c.remaining, coverage: c, paidAbono: c.abonado + c.general + c.netted, creditApplied: c.netted } as CoveredDebt<T>;
  });

  return { people, rows: out, total, remaining, unmatched, pairs, netted };
}
