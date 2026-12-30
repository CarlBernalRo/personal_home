import { formatCOP } from '@/shared'
import { usePrivacyStore } from '@/store/privacy'


/**
 * Formats a COP amount normally, or returns a fixed mask instead when the privacy switch is on.
 * Use for sensitive money figures: account balances, sueldo, ingresos, lo que queda.
 */
export function useMoneyMask() {
  // formatCOP masks by itself while the switch is on; reading the store keeps the caller drawn again when it flips
  usePrivacyStore((s) => s.hideBalances)
  return (amount: number) => formatCOP(amount)
}
