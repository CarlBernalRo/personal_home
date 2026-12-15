/**
 * Which bank or wallet a receipt comes from, and which of the person's accounts that is. The vision model reads the
 * receipt's issuer as free text ("DAVIVIENDA", "Nequi", "app Bancolombia"…); here it is turned into one known name, and
 * matched against the person's account names. Only an unmistakable match is used: anything else is left for the person
 * to choose, because a wrong account silently moves the wrong balance.
 */

/** Known issuers in Colombia, each with the words that name it (accents and case are ignored). Order matters: more specific first. */
const BANKS: { name: string; words: string[] }[] = [
  { name: 'Daviplata', words: ['daviplata'] },
  { name: 'Davivienda', words: ['davivienda'] },
  { name: 'Nequi', words: ['nequi'] },
  { name: 'Bancolombia', words: ['bancolombia'] },
  { name: 'BBVA', words: ['bbva'] },
  { name: 'Banco de Bogotá', words: ['banco de bogota', 'bancodebogota'] },
  { name: 'Banco de Occidente', words: ['occidente'] },
  { name: 'Banco Popular', words: ['banco popular'] },
  { name: 'AV Villas', words: ['av villas', 'avvillas'] },
  { name: 'Banco Caja Social', words: ['caja social'] },
  { name: 'Scotiabank Colpatria', words: ['colpatria', 'scotiabank'] },
  { name: 'Itaú', words: ['itau'] },
  { name: 'Nu', words: ['nubank', 'nu colombia', 'nu financiera', 'cuenta nu', 'tarjeta nu'] },
  { name: 'Lulo Bank', words: ['lulo'] },
  { name: 'RappiPay', words: ['rappipay', 'rappi pay', 'rappicuenta'] },
  { name: 'Dale!', words: ['dale!', 'app dale'] },
  { name: 'Movii', words: ['movii'] },
  { name: 'Banco Falabella', words: ['falabella'] },
  { name: 'Pibank', words: ['pibank'] },
  { name: 'Banco Agrario', words: ['agrario'] },
]

const norm = (s: string) => ` ${s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9!]+/g, ' ').trim()} `

/** The known bank a text names, or null. "Nu" alone counts only when it is the whole text. */
export function bankOf(text: string | null | undefined): string | null {
  if (!text) return null
  const t = norm(text)
  if (t.trim() === 'nu') return 'Nu'
  for (const b of BANKS) if (b.words.some((w) => t.includes(` ${norm(w).trim()} `) || t.replace(/ /g, '').includes(norm(w).replace(/ /g, '')))) return b.name
  return null
}

export interface AccountLike { id: string; name: string; parentId?: string | null }

/**
 * The person's account for a receipt: the one whose name names the same bank — and, when several do (savings and a
 * card at the same bank), the one whose name carries the last digits printed on the receipt. A pocket ("cuenta hija")
 * is never picked on its own: money leaves the bank account. Null when nothing matches or it is not clear which.
 */
export function accountForReceipt(bank: string | null, last4: string | null, accounts: AccountLike[]): AccountLike | null {
  if (!bank) return null
  const own = accounts.filter((a) => !a.parentId && bankOf(a.name) === bank)
  if (own.length === 1) return own[0]
  if (own.length > 1 && last4) {
    const byDigits = own.filter((a) => a.name.replace(/\D/g, '').endsWith(last4))
    if (byDigits.length === 1) return byDigits[0]
  }
  return null
}
