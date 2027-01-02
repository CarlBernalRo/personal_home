export type ExpenseFrequency = 'fijo' | 'ocasional';

export interface FixedExpense {
  id: string;
  userId: string;
  concept: string;
  /** The user's tags it carries (its payments carry them too). */
  tagIds?: string[];
  estimatedAmount: number;
  paymentDay: number | null;
  category: string;
  /** The amount changes from month to month (e.g. utilities), so the estimate is only a guide. */
  isVariable: boolean;
  notes: string;
  /** 'fijo' is due every month; 'ocasional' is only tracked in months where it was actually paid. */
  frequency: ExpenseFrequency;
  active: boolean;
  /** First month (yyyy-MM) in which the expense is due. Older docs may lack it. */
  startMonth?: string;
  /**
   * The expense is due every this many months (1 = monthly, 2 = every other month, 12 = yearly…).
   * Missing means monthly. Months in between have no occurrence at all.
   */
  everyMonths?: number;
  /** Month (yyyy-MM) of one bill of the current cadence; the others fall every `everyMonths` from it. Missing: `startMonth`. */
  cycleStart?: string | null;
  /**
   * Per-occurrence date moves, keyed by the occurrence's own month (yyyy-MM, the same key
   * payments use). The occurrence is then due on `day` of `month`, which may be another month.
   */
  dueOverrides?: Record<string, DueOverride>;
  /**
   * Past values of the day/amount, so editing the configuration doesn't rewrite closed months:
   * months before `before` use that entry's values; the top-level fields apply from the latest edit on.
   */
  history?: SettingsRevision[];
  /**
   * Months in which the bank debits this expense by itself: on its due date the occurrence is
   * paid automatically. Ranges (not a flag) so switching it off doesn't rewrite what already happened.
   */
  autoDebit?: AutoDebitRange[];
  /**
   * Months in which the expense is switched off (it isn't due, e.g. the last installment was
   * paid). Ranges, so deactivating from a month leaves what already happened untouched and an
   * expense can be reactivated later.
   */
  pauses?: MonthRange[];
  /** A one-off payment the user scheduled for a date (not a recurring or an occasional expense): it exists for a single month. */
  oneTime?: boolean;
  /** Account this expense is paid from: automatic debits take the money from it and it is offered when paying. */
  accountId?: string;
  /**
   * Archived (instead of deleted): it stops generating pending payments, alerts and automatic debits, and leaves the
   * configuration, but its payments keep showing and counting everywhere. It can be reactivated.
   */
  archivedAt?: Date | null;
  /** Shared with a household: every payment of it (from `from` on) becomes a shared expense there, paid by its owner. */
  household?: FixedHouseholdLink | null;
  /** The other people of its household split: any of them may register a month's payment (the security rules check it). */
  payableBy?: string[];
  /** The payment is money sent to a family member (from `from` on): each payment reaches them as an income to confirm. */
  recipient?: FixedRecipient | null;
  createdAt: Date;
}

export interface FixedRecipient {
  uid: string;
  name: string;
  familyId: string;
  /** First month (yyyy-MM) whose payment reaches them: earlier payments stay as they were. */
  from: string;
  /** When it was set (ISO): a payment registered before it (of that same month, say) is not sent either. */
  since?: string;
}

/**
 * Part of a payment that was not money but a crossing: it cancelled what the recipient owed the owner in a household.
 * Only `paidAmount - amount` left the owner's account.
 */
export interface PaymentCross {
  amount: number;
  householdId: string;
  householdName: string;
  /** Who owed it (the expense's recipient). */
  with: string;
  withName: string;
  /** The abono in that household that carries the crossing. */
  abonoId: string;
}

/** The recipient's side of a payment: the pending income they got, for the amount that really left the owner's account. */
export interface PaymentToFamily {
  uid: string;
  name: string;
  pendingId: string;
  amount: number;
}

export interface FixedHouseholdLink {
  householdId: string;
  /** First month (yyyy-MM) whose payment is shared: earlier ones stay as they were. */
  from: string;
  splitMode: 'equal' | 'percentage';
  /** Who takes part (the owner included when they carry part of it); `percentage` when splitMode = 'percentage'. */
  shares: { memberId: string; percentage?: number }[];
}

/** A span of months: from `from` (inclusive) to `until` (exclusive); open-ended while `until` is undefined. */
export interface MonthRange {
  from: string;
  until?: string;
}

export interface AutoDebitRange {
  /** First month (yyyy-MM) paid automatically. */
  from: string;
  /** First month that is no longer automatic; open-ended while undefined. */
  until?: string;
}

export interface SettingsRevision {
  /** First month (yyyy-MM) that no longer uses these values. */
  before: string;
  paymentDay: number | null;
  estimatedAmount: number;
  /** Cadence that applied before that month (missing: monthly), with the month its bills were counted from. */
  everyMonths?: number;
  cycleStart?: string | null;
}

export interface DueOverride {
  month: string;
  day: number;
}

export interface FixedExpensePayment {
  id: string;
  fixedExpenseId: string;
  userId: string;
  concept: string;
  paidAmount: number;
  /** Account the money came out of; its balance went down by `paidAmount`. Older payments have none. */
  accountId?: string;
  /** Stored automatic debit (made on its due date by itself); it can't be undone from the payment screen. */
  auto?: boolean;
  month: string;
  paymentDate: Date;
  notes: string;
  /** Screenshot of the payment sent from Telegram (`attachments/{id}`). */
  attachmentId?: string;
  /** Family members who may see it (copied from its expense; the security rules check it). */
  sharedWith?: string[];
  /** Someone of the household split other than the owner paid it with their own money: nothing left the owner's
   *  accounts, and in the household the owner owes them their part. */
  paidBy?: string;
  paidByName?: string;
  /** Part of it was paid by crossing it with what the recipient owed in a household (see PaymentCross). */
  crossed?: PaymentCross;
  /** The recipient's pending income for it was sent (see PaymentToFamily). */
  toFamily?: PaymentToFamily;
  createdAt: Date;
}

export type NewFixedExpense = Omit<FixedExpense, 'id' | 'createdAt'>;
export type NewFixedExpensePayment = Omit<FixedExpensePayment, 'id' | 'createdAt'>;
