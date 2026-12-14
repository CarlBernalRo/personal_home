/**
 * What a person SAYS about a movement (a voice note, or a typed sentence) → the fields of the registration.
 * Both steps run in the person's own Cloudflare account (Workers AI): the audio is written down, then a model picks
 * from the person's OWN lists (accounts, budgets, households…). It never invents an option: it answers with the short
 * keys it was given, and anything else is dropped here. Nothing is sent without the person confirming the summary.
 */
import { b64, parseJson, textOf, DEFAULT_VISION_MODEL, type AiRunner } from './vision'

export const DEFAULT_SPEECH_MODEL = '@cf/openai/whisper-large-v3-turbo'

/** The audio as text. `words` are names it is likely to hear (accounts, people…), to spell them right. */
export async function transcribe(env: { AI: AiRunner; SPEECH_MODEL?: string }, audio: Uint8Array, words: string[] = []): Promise<string> {
  const out = await env.AI.run(env.SPEECH_MODEL || DEFAULT_SPEECH_MODEL, {
    audio: b64(audio),
    language: 'es',
    ...(words.length ? { initial_prompt: `Registro de un gasto en Colombia. Nombres: ${[...new Set(words)].join(', ').slice(0, 600)}.` } : {}),
  })
  return String(out?.text ?? out?.result?.text ?? '').trim()
}

export interface Choice { key: string; name: string }
export interface SpokenOptions {
  accounts: Choice[]
  budgets: Choice[]
  fixed: Choice[]
  categories: Choice[]
  groupCategories: Choice[]
  tags: Choice[]
  family: Choice[]
  groups: (Choice & { members: Choice[] })[]
}

export interface Spoken {
  kind?: 'income' | 'fixed' | 'occasional' | 'received' | 'shared'
  amount?: string
  date?: string
  account?: string
  budget?: string
  fixed?: string
  concept?: string
  category?: string
  tags?: string[]
  family?: string
  group?: string
  payer?: string
  receiver?: string
  split?: 'equal' | 'percentage' | 'fixed'
  participants?: string[]
  shares?: number[]
  payers?: { who: string; amount?: number }[]
  due?: string
  comment?: string
}

const list = (title: string, items: Choice[]) => (items.length ? `${title}:\n${items.map((i) => `  ${i.key} = ${i.name}`).join('\n')}` : '')

export function spokenPrompt(said: string, o: SpokenOptions, today: string, known: string): string {
  return [
    'Una persona está registrando un movimiento de dinero en Colombia y dijo lo siguiente (transcripción de un audio o texto):',
    `"""${said.slice(0, 800)}"""`,
    `Hoy es ${today}.`,
    known ? `Lo que ya se sabe del movimiento (no lo repitas salvo que la persona lo cambie):\n${known}` : '',
    'Estas son las ÚNICAS opciones de la persona. Usa exactamente la clave (lo que está antes del "="), nunca el nombre:',
    list('Cuentas', o.accounts),
    list('Gastos ocasionales (presupuestos)', o.budgets),
    list('Gastos fijos pendientes', o.fixed),
    list('Categorías de un gasto o ingreso propio', o.categories),
    list('Etiquetas', o.tags),
    list('Familia', o.family),
    ...o.groups.map((g) => `Grupo ${g.key} = ${g.name}. Personas (yo = quien habla):\n${g.members.map((m) => `  ${m.key} = ${m.name}`).join('\n')}`),
    list('Categorías de un gasto de grupo', o.groupCategories),
    '',
    'Responde SOLO un objeto JSON, sin texto antes ni después. Incluye únicamente lo que la persona dijo o se deduce con claridad; omite todo lo demás. Claves posibles:',
    ' "kind": "income" (recibió dinero) | "fixed" (pagó un gasto fijo de la lista) | "occasional" (cualquier otro gasto suyo, de un presupuesto o adicional) | "received" (un pago de una deuda entre personas de un grupo, incluido un abono suyo) | "shared" (un gasto que se divide en un grupo)',
    ' "amount": el valor como número sin separadores, solo si lo dijo ("20 mil" = 20000)',
    ' "date": "YYYY-MM-DD", solo si dijo una fecha',
    ' "account": clave de la cuenta, o "none" si dijo que fue en efectivo o sin cuenta',
    ' "budget": clave del gasto ocasional, o "other" si es un gasto que no está en la lista',
    ' "fixed": clave del gasto fijo',
    ' "concept": en pocas palabras, para qué fue (máximo 60 caracteres)',
    ' "category": clave de la categoría que mejor corresponde al concepto',
    ' "tags": lista de claves de etiquetas',
    ' "family": clave del familiar, si fue una transferencia a él o de él',
    ' "group": clave del grupo',
    ' "payer": quién pagó la deuda, "receiver": quién recibió (clave de persona o "yo")',
    ' "split": "equal" | "percentage" | "fixed"; "participants": lista de claves entre quienes se divide; "shares": valor de cada participante en el mismo orden',
    ' "payers": quién puso el dinero en un gasto de grupo: [{"who": clave, "amount": número}]',
    ' "due": "YYYY-MM-DD", fecha acordada para pagar las partes',
    ' "comment": una observación que la persona quiera dejar escrita',
  ].filter(Boolean).join('\n')
}

const KINDS = ['income', 'fixed', 'occasional', 'received', 'shared']
const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined)
const iso = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v)) ? v : undefined)
const num = (v: unknown) => { const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN; return Number.isFinite(n) && n >= 0 ? n : undefined }

/** Whatever the model answered → only fields of the right shape whose keys are among the person's options. */
export function cleanSpoken(raw: unknown, o: SpokenOptions): Spoken {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, any>
  const has = (items: Choice[], v: unknown) => (typeof v === 'string' && items.some((i) => i.key === v) ? v : undefined)
  const group = o.groups.find((g) => g.key === r.group) ?? (o.groups.length === 1 ? o.groups[0] : undefined)
  const person = (v: unknown) => (v === 'yo' ? 'yo' : has(group?.members ?? [], v))
  const people = (v: unknown) => (Array.isArray(v) ? v.map(person).filter((x): x is string => !!x) : [])

  const out: Spoken = {}
  if (KINDS.includes(r.kind)) out.kind = r.kind
  const amount = num(r.amount)
  if (amount) out.amount = String(Math.round(amount))
  out.date = iso(r.date)
  out.account = r.account === 'none' ? 'none' : has(o.accounts, r.account)
  out.budget = r.budget === 'other' ? 'other' : has(o.budgets, r.budget)
  out.fixed = has(o.fixed, r.fixed)
  out.concept = text(r.concept, 60)
  out.category = has([...o.categories, ...o.groupCategories], r.category)
  if (Array.isArray(r.tags)) { const tags = r.tags.filter((t: unknown) => has(o.tags, t)); if (tags.length) out.tags = tags }
  out.family = has(o.family, r.family)
  // a group only matters for a movement of a group: with a single one it would otherwise be filled in on every expense
  if (out.kind === 'shared' || out.kind === 'received' || r.group) out.group = group?.key
  out.payer = person(r.payer)
  out.receiver = person(r.receiver)
  if (r.split === 'equal' || r.split === 'percentage' || r.split === 'fixed') out.split = r.split
  const participants = people(r.participants)
  if (participants.length) out.participants = participants
  if (Array.isArray(r.shares)) { const shares = r.shares.map(num); if (shares.length && shares.every((s: unknown) => s !== undefined)) out.shares = shares as number[] }
  if (Array.isArray(r.payers)) {
    const payers = r.payers.flatMap((p: any) => { const who = person(p?.who); return who ? [{ who, amount: num(p?.amount) }] : [] })
    if (payers.length) out.payers = payers
  }
  out.due = iso(r.due)
  out.comment = text(r.comment, 300)
  for (const k of Object.keys(out) as (keyof Spoken)[]) if (out[k] === undefined) delete out[k]
  return out
}

/** Asks the model which fields the sentence fills. */
export async function understand(env: { AI: AiRunner; TEXT_MODEL?: string }, prompt: string): Promise<unknown> {
  const out = await env.AI.run(env.TEXT_MODEL || DEFAULT_VISION_MODEL, { messages: [{ role: 'user', content: prompt }], max_tokens: 600, temperature: 0 })
  const answer = textOf(out)
  if (!answer) throw new Error('El modelo no devolvió texto')
  return parseJson(answer)
}
