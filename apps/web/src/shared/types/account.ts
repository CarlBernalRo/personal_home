export type AccountType = 'checking' | 'savings' | 'cash' | 'investment';

export interface Account {
  id: string;
  userId: string;
  name: string;
  type: AccountType;
  balance: number;
  currency: string;
  color: string;
  /** The account created for people who had payments set up before accounts existed. */
  isDefault?: boolean;
  /**
   * Set on a "cuenta hija" (bolsillo): money that lives inside this parent account but is tracked apart (e.g. what someone
   * else owes you). Its movements are its own; the parent's balance shown is what the bank really holds: its own + its pockets'.
   */
  parentId?: string;
  /** Last time the balance was typed by hand (matched to the bank): debits due before it are already inside it. */
  balanceSetAt?: Date;
  createdAt: Date;
}

export type NewAccount = Omit<Account, 'id' | 'createdAt'>;

/** Money moved from one of the user's accounts to another. */
export interface AccountTransfer {
  id: string;
  userId: string;
  fromId: string;
  toId: string;
  amount: number;
  date: Date;
  note: string;
  createdAt: Date;
}

export type NewAccountTransfer = Omit<AccountTransfer, 'id' | 'createdAt'>;

/** Why an account's balance in the app didn't match the bank: the typology kept to study descuadres later. */
export type AdjustmentCause = 'unrecorded' | 'bank_fee' | 'amount_diff' | 'cash_mixup' | 'unknown';

export const ADJUSTMENT_CAUSES: { id: AdjustmentCause; label: string; hint: string }[] = [
  { id: 'unrecorded',  label: 'Movimiento sin registrar', hint: 'Algo salió o entró en el banco y no se anotó en la app' },
  { id: 'bank_fee',    label: 'Cobro o abono del banco',  hint: '4x1000, cuota de manejo, intereses, comisiones' },
  { id: 'amount_diff', label: 'Valor distinto',           hint: 'Se anotó con otro valor (redondeo, propina, cambio)' },
  { id: 'cash_mixup',  label: 'Cuenta o efectivo cruzado', hint: 'Se anotó en otra cuenta o como efectivo' },
  { id: 'unknown',     label: 'No sé por qué',            hint: 'Se cuadra ahora y se revisa después' },
];

/**
 * A descuadre: the user matched one account to what the bank says. `difference` (bank − app) is what moved the
 * balance, in the same write; deleting the record moves it back.
 */
export interface AccountAdjustment {
  id: string;
  userId: string;
  accountId: string;
  /** What the app showed for the account right before. */
  appBalance: number;
  /** What the bank said. */
  bankBalance: number;
  /** bankBalance − appBalance: negative when the app had more money than the bank. */
  difference: number;
  date: Date;
  cause: AdjustmentCause;
  note: string;
  createdAt: Date;
}

export type NewAccountAdjustment = Omit<AccountAdjustment, 'id' | 'createdAt' | 'difference'>;
