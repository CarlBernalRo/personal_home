// "Ocultar saldos" (web only): while it is on, every amount the app writes comes out masked. The bot never turns it on.
let masked = false;
export const MONEY_MASK = '$ ••••••';
export function setMoneyMasked(on: boolean): void { masked = on; }
export function isMoneyMasked(): boolean { return masked; }
/** Masks the amounts written inside a text (stored notifications carry them already formatted). */
export function maskMoneyText(text: string): string {
  return masked ? text.replace(/[-−]?\$\s?\d[\d.,]*(\s?(mil|M|K|k))?/g, MONEY_MASK) : text;
}

export function formatCOP(amount: number): string {
  if (masked) return MONEY_MASK;
  return new Intl.NumberFormat('es-CO', {
    style: 'currency',
    currency: 'COP',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatCurrency(amount: number, currency = 'COP', locale = 'es-CO'): string {
  if (masked) return MONEY_MASK;
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency,
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(amount);
}

export function parseCurrencyInput(value: string): number {
  const cleaned = value.replace(/[^\d,-]/g, '').replace(',', '.');
  return parseFloat(cleaned) || 0;
}
