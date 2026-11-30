import { creditorOf, inPaymentOrder, remainingOf, type CrossingAllocation } from '@/shared'
import type { HouseholdReport, PlanPayment } from './report'

/**
 * Caminos: the ways the household's debts can be settled from where things stand, so a person only has to pick one,
 * see how the accounts would be left, and confirm. After it is done the paths are worked out again from the new state,
 * so it repeats: options → choice → preview → confirm.
 *
 * Every path is built from the household report (the engine's figures), never from its own arithmetic: what the preview
 * says is what the screens will say once it is done.
 */

/** One "X owes Y" line, as the screens show it. */
export interface Line { from: string; fromName: string; to: string; toName: string; amount: number }

export type PathKind =
  /** Two people who owe each other both ways cross: the smaller is set off, only the difference is left. */
  | 'cross-pair'
  /** Pay what one owes another (the user's own debt, or a guest's, which anyone registers). */
  | 'pay'
  /** Cross the accounts of the whole household: everything set against everything, the fewest payments (by the plan). */
  | 'cross-household'
  /** A household that pays by the plan: pay one's part of it. */
  | 'plan-pay'

export interface Path {
  id: string
  kind: PathKind
  title: string
  /** One sentence: what happens if this is chosen. */
  description: string
  /** Who pays and who is paid (pay / plan-pay), or the two people (cross-pair). */
  from?: string
  to?: string
  amount: number
  /** The lines that change, before and after (the preview). */
  before: Line[]
  after: Line[]
  /** It concerns the viewer (theirs to do, or about them); the others are the household's other options. */
  mine: boolean
}

const key = (l: { from: string; to: string }) => `${l.from}>${l.to}`

/** The report's lines with some taken out and others put in: how the accounts would be left. */
function replace(plan: PlanPayment[], drop: string[], add: Line[]): Line[] {
  return [...plan.filter((p) => !drop.includes(key(p))), ...add].filter((l) => l.amount > 0)
}

export function householdPaths(input: {
  report: HouseholdReport
  /** The same household worked out netted (crossing everything): the plan a household-wide crossing would leave. */
  netReport?: HouseholdReport | null
  me: string
  isGuest: (uid: string) => boolean
  nameOf: (uid: string) => string
  members: string[]
}): Path[] {
  const { report, netReport, me, isGuest, nameOf, members } = input
  const paths: Path[] = []
  const plan = report.plan

  // A household that crossed its accounts only pays by its plan
  if (report.netted) {
    const mine = plan.filter((p) => p.from === me)
    if (mine.length > 0) {
      const total = mine.reduce((t, p) => t + p.amount, 0)
      paths.push({
        id: 'plan-pay', kind: 'plan-pay', mine: true, from: me, amount: total,
        title: mine.length === 1 ? `Pagar tu parte del plan a ${mine[0].toName}` : 'Pagar tu parte del plan',
        description: 'Este hogar cruzó sus cuentas: cada quien paga lo que dice el plan y queda a mano.',
        before: mine, after: [],
      })
    }
    return paths
  }

  // two people who owe each other both ways
  for (const c of report.crossable) {
    const left: Line[] = c.left ? [{ ...c.left }] : []
    const involvesMe = c.a === me || c.b === me
    const other = c.a === me ? c.bName : c.aName
    paths.push({
      id: `cross:${c.a}:${c.b}`, kind: 'cross-pair', mine: involvesMe, from: c.a, to: c.b, amount: c.amount,
      title: involvesMe ? `Cruzar con ${other}` : `Cruzar a ${c.aName} y ${c.bName}`,
      description: `Se compensan ${fmt(c.amount)} entre lo que se deben${c.left ? ` y solo queda que ${c.left.fromName} le pague ${fmt(c.left.amount)} a ${c.left.toName}` : ' y quedan a mano'}. No se mueve dinero.`,
      before: plan.filter((p) => (p.from === c.a && p.to === c.b) || (p.from === c.b && p.to === c.a)),
      after: left,
    })
  }

  // paying what one owes: the user's own debts, and guests' (they have no account, so anyone registers their payment)
  for (const p of plan) {
    const mineToPay = p.from === me
    const guestPays = isGuest(p.from)
    if (!mineToPay && !guestPays) continue
    paths.push({
      id: `pay:${p.from}:${p.to}`, kind: 'pay', mine: mineToPay || p.to === me, from: p.from, to: p.to, amount: p.amount,
      title: mineToPay ? `Pagarle a ${p.toName}` : `Registrar que ${p.fromName} le pagó a ${p.to === me ? 'ti' : p.toName}`,
      description: `${mineToPay ? 'Registras tu pago' : `Registras el pago de ${p.fromName} (invitado)`} de ${fmt(p.amount)}: quedan saldadas sus deudas, de la más antigua a la más nueva.`,
      before: [p], after: [],
    })
  }

  // the whole household netted: only worth offering when it leaves fewer payments than paying each debt apart
  if (netReport && members.length > 2 && plan.length > 0 && netReport.plan.length < plan.length) {
    paths.push({
      id: 'cross-household', kind: 'cross-household', mine: true, amount: netReport.toMove,
      title: 'Cruzar las cuentas de todo el hogar',
      description: `Todo se compensa entre todos y quedan ${netReport.plan.length} ${netReport.plan.length === 1 ? 'pago' : 'pagos'} por ${fmt(netReport.toMove)} en vez de ${plan.length}. Desde ahí se paga solo lo que diga el plan.`,
      before: plan, after: netReport.plan,
    })
  }

  // the user's own paths first, the cheapest to do (crossing moves no money) first among them
  const rank: Record<PathKind, number> = { 'cross-pair': 0, 'pay': 1, 'cross-household': 2, 'plan-pay': 1 }
  return paths.sort((a, b) => Number(b.mine) - Number(a.mine) || rank[a.kind] - rank[b.kind] || b.amount - a.amount)
    .map((p) => ({ ...p, title: p.title, before: p.before.map(named(nameOf)), after: p.after.map(named(nameOf)) }))
}

/** How all the household's lines would be left after a path (for the "así quedan las cuentas" preview). */
export function linesAfter(report: HouseholdReport, path: Path): Line[] {
  if (path.kind === 'cross-household') return path.after
  return replace(report.plan, path.before.map(key), path.after)
}

const named = (nameOf: (uid: string) => string) => (l: Line): Line => ({ ...l, fromName: l.fromName || nameOf(l.from), toName: l.toName || nameOf(l.to) })
const fmt = (n: number) => `$${Math.round(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`

/** One crossing to register: a debt of one person set against debts of the other. */
export interface CrossStep { debt1Id: string; debt2PersonId: string; allocations: CrossingAllocation[] }

/**
 * How crossing \`amount\` between two people is laid on their debts: \`a\`'s open debts to \`b\`, oldest first, each set
 * against \`b\`'s open debts to \`a\`, oldest first. Several crossings when it takes more than one debt on a side.
 */
export function planPairCrossing(debts: Record<string, any>[], members: string[], a: string, b: string, amount: number): CrossStep[] {
  const open = (from: string, to: string) => inPaymentOrder(debts.filter((d) => d.tipo === 'Deuda' && d.debtor === from && creditorOf(d as any, members) === to && remainingOf(d as any) > 0))
    .map((d) => ({ id: d.id as string, left: Math.max(0, remainingOf(d as any)) }))
  const mineSide = open(a, b)
  const theirs = open(b, a)
  let toCross = Math.min(amount, mineSide.reduce((t, d) => t + d.left, 0), theirs.reduce((t, d) => t + d.left, 0))
  const steps: CrossStep[] = []
  let j = 0
  for (const d1 of mineSide) {
    if (toCross <= 0) break
    const allocations: CrossingAllocation[] = []
    let room = Math.min(d1.left, toCross)
    while (room > 0 && j < theirs.length) {
      const take = Math.min(room, theirs[j].left)
      if (take > 0) allocations.push({ debtId: theirs[j].id, amount: take })
      theirs[j].left -= take
      room -= take
      toCross -= take
      if (theirs[j].left <= 0) j++
    }
    if (allocations.length > 0) steps.push({ debt1Id: d1.id, debt2PersonId: b, allocations })
  }
  return steps
}
