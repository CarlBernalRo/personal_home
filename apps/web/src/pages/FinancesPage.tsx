import { useEffect, useState } from 'react'
import { AnimatedNumber } from '@/components/ui/AnimatedNumber'
import { TransferModal } from '@/components/fixed/TransferModal'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { Plus, Edit2, Trash2, PiggyBank, Sparkles, ArrowLeftRight, Landmark } from 'lucide-react'
import { MobileSectionBar, useMobileSections } from '@/components/ui/MobileSections'
import { clsx } from 'clsx'
import { Button } from '@/components/ui/Button'
import { Modal } from '@/components/ui/Modal'
import { Input } from '@/components/ui/Input'
import { Select } from '@/components/ui/Select'
import { Skeleton, SkeletonList } from '@/components/ui/Skeleton'
import { ProgressBar } from '@/components/ui/ProgressBar'
import { useToast } from '@/components/ui/Toast'
import { useConfirm } from '@/components/ui/ConfirmDialog'
import { useAuth } from '@/hooks/useAuth'
import { useMoneyMask } from '@/hooks/useMoneyMask'
import {
  addAccount, getAccounts, updateAccount, deleteAccount,
  addSavingsGoal, getSavingsGoals, updateSavingsGoal, deleteSavingsGoal,
} from '@/lib/firestore'
import { formatCOP, topAccounts } from '@/shared'
import type { AccountType } from '@/shared'
import { AppIcon, EmptyMark, GOAL_ICON_KEYS } from '@/components/ui/AppIcon'
import { CurvedScrollContainer } from '@/components/ui/CurvedScrollContainer'
import { BalanceHistory } from '@/components/finance/BalanceHistory'
import { useNavigate } from 'react-router-dom'

// ── Account types ────────────────────────────────────────────────────────────
const ACCOUNT_TYPES: { value: AccountType; label: string; icon: string }[] = [
  { value: 'checking',   label: 'Cuenta corriente', icon: 'bank' },
  { value: 'savings',    label: 'Cuenta de ahorros', icon: 'savings' },
  { value: 'cash',       label: 'Efectivo',           icon: 'cash' },
  { value: 'investment', label: 'Inversión',           icon: 'invest' },
]
const COLORS = ['#52b69a', '#34a0a4', '#168aad', '#76c893', '#d9ed92', '#1a759f', '#1e6091']
const ICONS  = [...GOAL_ICON_KEYS]
const GOAL_COLORS = ['#52b69a', '#34a0a4', '#168aad', '#76c893', '#d9ed92', '#1a759f']

// ── Schemas ──────────────────────────────────────────────────────────────────
const accountSchema = z.object({
  name:    z.string().min(1, 'Nombre requerido'),
  type:    z.enum(['checking', 'savings', 'cash', 'investment']),
  color:   z.string(),
})

const goalSchema = z.object({
  name:          z.string().min(1, 'Nombre requerido'),
  targetAmount:  z.coerce.number().positive('La meta debe ser mayor a 0'),
  currentAmount: z.coerce.number().min(0, 'El monto no puede ser negativo'),
  deadline:      z.string().optional(),
})

const addMoneySchema = z.object({ amount: z.coerce.number().positive('El monto a abonar debe ser mayor a 0') })

type AccountForm  = z.infer<typeof accountSchema>
type GoalForm     = z.infer<typeof goalSchema>
type AddMoneyForm = z.infer<typeof addMoneySchema>

// the movements moved to Mi dinero: what is left here is the accounts and the savings
type Tab = 'ahorros' | 'historial'

export default function FinancesPage() {
  const { user, profile } = useAuth()
  const { showToast }  = useToast()
  const ask = useConfirm()
  const cop = useMoneyMask()
  const sections = useMobileSections<'cuentas' | 'ahorros'>('cuentas')
  const [activeTab, setActiveTab] = useState<Tab>('ahorros')
  const navigate = useNavigate()

  const [accounts, setAccounts]   = useState<any[]>([])
  const [moving, setMoving]       = useState(false)
  const [goals, setGoals]         = useState<any[]>([])
  const [loadingAcc, setLoadingAcc] = useState(true)
  const [loadingGls, setLoadingGls] = useState(true)

  // Account modal
  const [openAcc, setOpenAcc]   = useState(false)
  const [editAcc, setEditAcc]   = useState<any>(null)
  const [savingAcc, setSavingAcc] = useState(false)
  const [selectedColor, setSelectedColor] = useState(COLORS[0])
  // The account this one lives inside (a cuenta hija); empty = it holds money on its own
  const [parentId, setParentId] = useState('')

  // Goal modals
  const [openGoal, setOpenGoal]   = useState(false)
  const [savingGoal, setSavingGoal] = useState(false)
  const [selectedIcon, setSelectedIcon]   = useState(ICONS[0])
  const [selectedGoalColor, setSelectedGoalColor] = useState(GOAL_COLORS[0])
  const [addMoneyGoal, setAddMoneyGoal] = useState<any>(null)

  const accForm  = useForm<AccountForm>({
    resolver: zodResolver(accountSchema),
    defaultValues: { type: 'checking', color: COLORS[0] },
  })
  const goalForm = useForm<GoalForm>({
    resolver: zodResolver(goalSchema),
    defaultValues: { currentAmount: 0 },
  })
  const addMoneyForm = useForm<AddMoneyForm>({ resolver: zodResolver(addMoneySchema) })

  function switchTab(tab: Tab) {
    const anyDoc = document as any
    if (typeof anyDoc.startViewTransition === 'function') {
      anyDoc.startViewTransition(() => setActiveTab(tab))
    } else {
      setActiveTab(tab)
    }
  }

  async function loadAccounts() {
    if (!user) return
    const data = await getAccounts(user.uid)
    setAccounts(data as any[])
    setLoadingAcc(false)
  }
  async function loadGoals() {
    if (!user) return
    const data = await getSavingsGoals(user.uid)
    setGoals(data as any[])
    setLoadingGls(false)
  }

  useEffect(() => {
    loadAccounts()
    loadGoals()
  }, [user])

  // ── Accounts ────────────────────────────────────────────────────────────────
  function openCreateAcc() {
    setEditAcc(null)
    setSelectedColor(COLORS[0])
    setParentId('')
    accForm.reset({ type: 'checking', color: COLORS[0] })
    setOpenAcc(true)
  }
  function openEditAcc(acc: any) {
    setEditAcc(acc)
    setSelectedColor(acc.color)
    setParentId((acc.parentId as string | undefined) ?? '')
    accForm.reset({ name: acc.name, type: acc.type, color: acc.color })
    setOpenAcc(true)
  }
  async function onSubmitAcc(data: AccountForm) {
    if (!user) return
    setSavingAcc(true)
    try {
      const payload = { ...data, color: selectedColor, parentId }
      if (editAcc) {
        // the balance is never typed: it comes from the incomes, payments and moves of the account
        await updateAccount(editAcc.id, payload)
      } else {
        await addAccount({ ...payload, parentId: parentId || undefined, balance: 0, userId: user.uid, currency: 'COP' })
      }
      accForm.reset()
      setOpenAcc(false)
      loadAccounts()
      showToast(editAcc ? 'Cuenta actualizada' : 'Cuenta agregada', editAcc ? 'edit' : 'success')
    } catch {
      showToast('Error al guardar', 'error')
    } finally {
      setSavingAcc(false)
    }
  }
  async function handleDeleteAcc(id: string) {
    if (!(await ask('¿Eliminar esta cuenta?', { title: 'Eliminar cuenta' }))) return
    await deleteAccount(id)
    setAccounts((prev) => prev.filter((a) => a.id !== id))
    showToast('Cuenta eliminada', 'delete')
  }

  // ── Savings goals ──────────────────────────────────────────────────────────
  async function onSubmitGoal(data: GoalForm) {
    if (!user) return
    setSavingGoal(true)
    try {
      await addSavingsGoal({
        userId:        user.uid,
        name:          data.name,
        targetAmount:  data.targetAmount,
        currentAmount: data.currentAmount,
        icon:          selectedIcon,
        color:         selectedGoalColor,
        deadline:      data.deadline ? new Date(data.deadline) : undefined,
      })
      goalForm.reset({ currentAmount: 0 })
      setOpenGoal(false)
      loadGoals()
      showToast('Meta creada', 'success')
    } catch {
      showToast('Error al guardar', 'error')
    } finally {
      setSavingGoal(false)
    }
  }
  async function handleAddMoney(data: AddMoneyForm) {
    if (!addMoneyGoal) return
    setSavingGoal(true)
    const newAmount = (addMoneyGoal.currentAmount as number) + data.amount
    await updateSavingsGoal(addMoneyGoal.id as string, {
      currentAmount: Math.min(newAmount, addMoneyGoal.targetAmount as number),
    })
    addMoneyForm.reset()
    setAddMoneyGoal(null)
    loadGoals()
    showToast('Abono registrado', 'success')
    setSavingGoal(false)
  }
  async function handleDeleteGoal(id: string) {
    if (!(await ask('¿Eliminar esta meta?', { title: 'Eliminar meta' }))) return
    await deleteSavingsGoal(id)
    setGoals((prev) => prev.filter((g) => g.id !== id))
    showToast('Meta eliminada', 'delete')
  }

  // ── Derived ────────────────────────────────────────────────────────────────
  // pockets are already inside their parent's balance: the total counts only accounts that hold money on their own
  const mainAccounts   = topAccounts(accounts as any[])
  const totalBalance   = mainAccounts.reduce((s: number, a: any) => s + (a.balance as number), 0)
  // the accounts a pocket can live inside: any account that is not itself a pocket (nor the one being edited)
  const parentOptions  = mainAccounts.filter((a: any) => a.id !== editAcc?.id)
  const editHasPockets  = !!editAcc && accounts.some((a: any) => a.parentId === editAcc.id)
  // main accounts first, each followed by the pockets inside it
  const ordered         = mainAccounts.flatMap((a: any) => [a, ...accounts.filter((k: any) => k.parentId === a.id)])
  const now            = new Date()
  const totalSaved     = goals.reduce((s: number, g: any) => s + (g.currentAmount as number), 0)
  const totalTarget    = goals.reduce((s: number, g: any) => s + (g.targetAmount as number), 0)

  const TABS: { key: Tab; label: string; icon: string }[] = [
    { key: 'ahorros',     label: 'Metas de ahorro', icon: 'savings' },
    { key: 'historial',   label: 'Traslados y descuadres', icon: 'bank' },
  ]
  const paneProps = {
    contentClassName: 'max-lg:!overflow-visible space-y-5 py-3 !pl-3 !pr-3 max-lg:!px-0 max-lg:!py-1 lg:py-4 lg:!pl-4 lg:!pr-6',
    borderRadius: 24,
    offset: 7,
    variant: 'plain' as const,
    themeColor: 'brand' as const,
  }

  const mains = ordered.filter((a: any) => !a.parentId)
  const positive = mains.reduce((t: number, a: any) => t + Math.max(0, a.balance as number), 0)

  return (
    <div className="flex flex-col [&>*]:shrink-0 gap-5 fade-in text-t1 lg:h-full lg:min-h-0 lg:overflow-y-auto lg:pr-1">
      <MobileSectionBar
        label="Secciones de Finanzas"
        anchor={sections.anchor}
        active={sections.active}
        onOpen={sections.open}
        sections={[
          { id: 'cuentas', label: 'Cuentas', Icon: Landmark, badge: accounts.length },
          { id: 'ahorros', label: 'Metas y traslados', Icon: PiggyBank },
        ]}
      />

      {/* Where the money is: one band with the total, split by account in the same colours as the cards below */}
      <div className={clsx('space-y-5', sections.only('cuentas'))}>
        <header className="flex flex-wrap items-end justify-between gap-3">
          <div className="max-lg:hidden">
            <h1 className="font-display text-xl font-bold text-t1">Finanzas</h1>
            <p className="mt-1 text-sm text-t2">Dónde está tu dinero: cuentas, traslados entre ellas y metas.</p>
          </div>
          <div className="flex items-center gap-2">
            <Button onClick={openCreateAcc} size="sm"><Plus size={15} /> Nueva cuenta</Button>
            {accounts.length > 1 && <Button onClick={() => setMoving(true)} size="sm" variant="secondary"><ArrowLeftRight size={15} /> Mover saldo</Button>}
          </div>
        </header>

        <section aria-label="Dinero en tus cuentas" className="relative overflow-hidden rounded-3xl p-5 text-on shadow-card sm:p-6" style={{ background: 'var(--grad-hero)' }}>
          <span className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-on/10" aria-hidden="true" />
          <p className="relative text-sm font-semibold text-on/85">Dinero en tus cuentas</p>
          {loadingAcc ? <Skeleton className="relative mt-2 h-10 w-56" /> : (
            <p className="relative font-display text-3xl font-bold tabular-nums sm:text-4xl">
              <AnimatedNumber value={totalBalance} format={cop} sensitive={false} fromZero duration={900} />
            </p>
          )}
          <p className="relative mt-1 text-xs text-on/80">Repartido en {mainAccounts.length} {mainAccounts.length === 1 ? 'cuenta' : 'cuentas'}</p>
          {!loadingAcc && positive > 0 && (
            <>
              <div className="relative mt-4 flex h-3 overflow-hidden rounded-full bg-on/20" aria-hidden="true">
                {mains.filter((a: any) => a.balance > 0).map((a: any) => (
                  <span key={a.id} className="h-full border-r-2 border-[#00000033] last:border-r-0" style={{ width: `${(a.balance / positive) * 100}%`, backgroundColor: a.color ?? '#ffb020' }} />
                ))}
              </div>
              <ul className="relative mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-on/90">
                {mains.map((a: any) => (
                  <li key={a.id} className="flex items-center gap-1.5">
                    <span className="h-2.5 w-2.5 rounded-full ring-1 ring-on/50" style={{ backgroundColor: a.color ?? '#ffb020' }} aria-hidden="true" />
                    {a.name} · {sharePct(positive > 0 ? (Math.max(0, a.balance) / positive) * 100 : 0)}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        {/* The wallet: each account as a card; tapping one opens its movements in Mi dinero */}
        <section aria-labelledby="fin-cuentas">
          <h2 id="fin-cuentas" className="mb-3 text-sm font-display text-t1">Tus cuentas</h2>
          {loadingAcc ? (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-[136px] rounded-2xl" />)}</div>
          ) : accounts.length === 0 ? (
            <div className="rounded-3xl border border-line bg-s1 text-center py-10 px-6">
              <EmptyMark name="debt" />
              <p className="text-sm font-bold text-t1">Sin cuentas registradas</p>
              <p className="text-xs text-t2 mt-1">Agrega tus cuentas para llevar el control de tus saldos.</p>
            </div>
          ) : (
            <ul className="stagger grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {ordered.map((acc: any) => {
                const typeInfo = ACCOUNT_TYPES.find((t) => t.value === acc.type)
                const pocket = !!acc.parentId
                const parentName = pocket ? (accounts.find((a: any) => a.id === acc.parentId)?.name as string | undefined) : undefined
                const kids = accounts.filter((k: any) => k.parentId === acc.id)
                const base = (acc.color as string) ?? '#7c3aed'
                return (
                  <li key={acc.id as string} className="relative">
                    <button
                      type="button"
                      onClick={() => navigate(`/dinero?cuenta=${acc.id}`)}
                      title={`Ver los movimientos de ${acc.name} en Mi dinero`}
                      className={clsx('lift relative flex h-[136px] w-full flex-col justify-between overflow-hidden rounded-2xl p-4 text-left',
                        pocket ? 'border-2 border-dashed bg-s1 text-t1' : 'text-on shadow-card [text-shadow:0_1px_2px_rgb(0_0_0/0.45)]')}
                      style={pocket ? { borderColor: base } : { background: `linear-gradient(135deg, color-mix(in srgb, ${base} 50%, #140b24), color-mix(in srgb, ${base} 30%, #140b24))` }}
                    >
                      {!pocket && <span className="absolute -right-8 -top-10 h-28 w-28 rounded-full bg-on/15" aria-hidden="true" />}
                      <span className="relative flex items-center gap-2 pr-16">
                        <AppIcon name={typeInfo?.icon ?? 'debt'} size={16} />
                        <span className="truncate text-sm font-bold">{acc.name as string}</span>
                      </span>
                      <span className="relative">
                        <span className={clsx('block text-[11px] font-semibold', pocket ? 'text-t2' : 'text-on/80')}>
                          {pocket ? `Cuenta hija${parentName ? ` de ${parentName}` : ''}` : (typeInfo?.label ?? acc.type)}{acc.isDefault ? ' · por defecto' : ''}
                        </span>
                        <span className="block font-sans text-lg font-bold tabular-nums">
                          {pocket ? (acc.balance < 0 ? `Te deben ${cop(-(acc.balance as number))}` : acc.balance > 0 ? cop(acc.balance as number) : 'En cero') : cop(acc.balance as number)}
                        </span>
                        {kids.length > 0 && <span className="block text-[11px] text-on/80">Incluye {kids.length === 1 ? 'su cuenta hija' : `sus ${kids.length} cuentas hijas`}</span>}
                      </span>
                    </button>
                    <div className="absolute right-2 top-2 flex gap-1">
                      <button onClick={() => openEditAcc(acc)} className={clsx('rounded-full p-2 transition', pocket ? 'text-t2 hover:bg-s2' : 'bg-on/15 text-on hover:bg-on/25')} title="Editar cuenta" aria-label={`Editar ${acc.name}`}>
                        <Edit2 size={13} />
                      </button>
                      <button onClick={() => handleDeleteAcc(acc.id as string)} className={clsx('rounded-full p-2 transition', pocket ? 'text-t2 hover:bg-s2' : 'bg-on/15 text-on hover:bg-on/25')} title="Eliminar cuenta" aria-label={`Eliminar ${acc.name}`}>
                        <Trash2 size={13} />
                      </button>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      </div>

      {/* Goals, and the moves between accounts with every descuadre and its cause */}
      <section className={clsx('space-y-4', sections.only('ahorros'))}>
        {/* a single tab: on phones the section bar already names it */}
        <div className={clsx('flex justify-center sm:justify-start flex-shrink-0', false)}>
          <div role="tablist" aria-label="Qué ver en Finanzas" className="flex gap-1 p-1 bg-s1 border border-line rounded-full text-xs overflow-x-auto scrollbar-none max-w-full">
            {TABS.map(({ key, label }) => (
              <button
                key={key}
                role="tab"
                aria-selected={activeTab === key}
                onClick={() => switchTab(key)}
                className={clsx(
                  'whitespace-nowrap px-4 py-2 rounded-full font-semibold transition',
                  activeTab === key ? 'bg-acc text-on' : 'text-t2 hover:text-t1 hover:bg-s2',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="rounded-3xl border border-line bg-s1/60 p-4 sm:p-5">
      {activeTab === 'historial' && user && (
        <div className="slide-up"><BalanceHistory userId={user.uid} accounts={accounts} reloadKey={accounts} /></div>
      )}

      {/* ── AHORROS tab ────────────────────────────────────────────────────── */}
      {activeTab === 'ahorros' && (
        <div className="space-y-4 slide-up">
          <div className="flex items-center justify-between">
            <div>
              {loadingGls ? <Skeleton className="h-4 w-52" /> : <p className="text-xs text-t2">
                Ahorrado:{' '}
                <span className="font-bold text-brand-400 font-mono text-sm ml-1">
                  {formatCOP(totalSaved)}
                </span>{' '}
                <span className="text-[10px] text-t2">de {formatCOP(totalTarget)}</span>
              </p>}
            </div>
            <Button onClick={() => setOpenGoal(true)} size="sm" notched={true}>
              <Plus size={15} /> Nueva meta
            </Button>
          </div>

          {/* Global progress */}
          {goals.length > 0 && (
            <div className="notch bg-s1 border border-white/10 p-5 sm:p-6 space-y-3.5 shadow-xl">
              <div className="flex justify-between items-center text-xs font-mono">
                <span className="text-t3 font-semibold">Progreso general de ahorro</span>
                <span className="font-bold text-brand-400 bg-brand-500/10 px-2.5 py-1 rounded-lg border border-brand-500/30">
                  {totalTarget > 0 ? Math.round((totalSaved / totalTarget) * 100) : 0}%
                </span>
              </div>
              <ProgressBar value={totalTarget > 0 ? (totalSaved / totalTarget) * 100 : 0} color="#52b69a" size="md" />
            </div>
          )}

          {loadingGls ? (
            <SkeletonList count={3} />
          ) : goals.length === 0 ? (
            <div className="notch bg-s1 border border-white/10 text-center py-12 p-6 shadow-sm">
              <EmptyMark name="savings" />
              <p className="text-sm font-bold text-t1">Sin metas de ahorro</p>
              <p className="text-xs text-t2 mt-1">Crea tu primera meta de ahorro personal o compartida.</p>
            </div>
          ) : (
            <div className="stagger grid grid-cols-1 md:grid-cols-2 gap-3.5">
              {goals.map((g: any) => {
                const pct = (g.targetAmount as number) > 0
                  ? Math.min(Math.round(((g.currentAmount as number) / (g.targetAmount as number)) * 100), 100)
                  : 0
                return (
                  <div
                    key={g.id as string}
                    className="notch-sm p-4 sm:p-5 bg-s1 border border-white/10 hover:border-white/30 hover:bg-s3 transition-all space-y-3.5 group shadow-sm"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div
                          className="w-11 h-11 notch-sm flex items-center justify-center text-xl flex-shrink-0"
                          style={{ backgroundColor: (g.color as string) + '25', border: `1px solid ${(g.color as string)}40` }}
                        >
                          <AppIcon name={g.icon as string} size={20} />
                        </div>
                        <div className="min-w-0">
                          <p className="font-bold text-sm text-t1 group-hover:text-white transition-colors truncate">{g.name as string}</p>
                          <p className="text-xs text-t2 font-mono mt-0.5">
                            {formatCOP(g.currentAmount as number)} / {formatCOP(g.targetAmount as number)}
                          </p>
                        </div>
                      </div>
                      <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-md bg-white/10 text-white border border-white/15" style={{ color: g.color }}>
                        {pct}%
                      </span>
                    </div>

                    <ProgressBar value={pct} color={g.color} size="md" />

                    <div className="flex items-center justify-between pt-2 border-t border-white/[0.06]">
                      <button
                        onClick={() => setAddMoneyGoal(g)}
                        className="rounded-lg px-3 py-1.5 bg-brand-500/15 hover:bg-brand-500/30 border border-brand-500/40 text-brand-300 hover:text-white font-semibold text-xs glow-brand-sm transition interactive-press"
                      >
                        + Abonar saldo
                      </button>
                      <button
                        onClick={() => handleDeleteGoal(g.id as string)}
                        className="p-1.5 rounded-lg text-t2 hover:text-red-400 hover:bg-red-500/10 transition"
                        title="Eliminar meta"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

        </div>
      </section>

      {/* ── MODALS ── */}

      <TransferModal open={moving} onClose={() => setMoving(false)} userId={user?.uid ?? ''} accounts={accounts} onDone={loadAccounts} />

      {/* Account Modal */}
      <Modal open={openAcc} onClose={() => setOpenAcc(false)} title={editAcc ? 'Editar Cuenta' : 'Nueva Cuenta'}>
        <form onSubmit={accForm.handleSubmit(onSubmitAcc)} className="space-y-4">
          <Input label="Nombre de la cuenta" placeholder="ej. Bancolombia, Nequi, Billetera…" {...accForm.register('name')} error={accForm.formState.errors.name?.message} />
          <Select label="Tipo" options={ACCOUNT_TYPES.map((t) => ({ value: t.value, label: t.label }))} {...accForm.register('type')} />
          {!editHasPockets && parentOptions.length > 0 && (
            <div className="space-y-1">
              <Select
                label="¿Es una cuenta hija?"
                value={parentId}
                onChange={(e) => setParentId(e.target.value)}
                options={[{ value: '', label: 'No, guarda dinero por su cuenta' }, ...parentOptions.map((a: any) => ({ value: a.id as string, label: `Sí, está dentro de ${a.name}` }))]}
              />
              <p className="text-[11px] leading-snug text-t2">
                {parentId
                  ? 'El dinero sigue en la cuenta madre: cada movimiento que registres aquí resta o suma allá, y aquí queda por aparte (por ejemplo, lo que alguien te debe).'
                  : 'Úsalo cuando el dinero esté físicamente en otra cuenta pero quieras llevar esos movimientos separados.'}
              </p>
            </div>
          )}
          <div className="rounded-xl border border-white/10 bg-s2 p-3 space-y-1">
            <p className="text-xs font-semibold text-t3">
              Saldo{editAcc ? `: ${cop(editAcc.balance as number)}` : ' inicial: $ 0'}
            </p>
            <p className="text-[11px] text-t2">
              El saldo no se escribe: lo forman los ingresos que registres en esta cuenta, menos los pagos que salgan de ella, y lo que muevas entre cuentas.
            </p>
          </div>
          <div>
            <p className="text-xs font-semibold text-t2 mb-2">Color temático</p>
            <div className="flex gap-2 flex-wrap">
              {COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setSelectedColor(c)}
                  className={clsx(
                    'w-7 h-7 rounded-full transition-transform hover:scale-110',
                    selectedColor === c && 'ring-2 ring-offset-2 ring-offset-s1 ring-white scale-110',
                  )}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>
          <div className="modal-actions flex gap-2 pt-2">
            <Button type="button" variant="secondary" className="flex-1" onClick={() => setOpenAcc(false)}>Cancelar</Button>
            <Button type="submit" className="flex-1" disabled={savingAcc} notched={true}>{savingAcc ? 'Guardando…' : 'Guardar Cuenta'}</Button>
          </div>
        </form>
      </Modal>

      {/* Goal Modal */}
      <Modal open={openGoal} onClose={() => setOpenGoal(false)} title="Nueva Meta de Ahorro">
        <form onSubmit={goalForm.handleSubmit(onSubmitGoal)} className="space-y-4">
          <Input label="Nombre de la meta" placeholder="ej. Vacaciones, Entrada casa, Carro…" {...goalForm.register('name')} error={goalForm.formState.errors.name?.message} />
          <Input label="Monto objetivo (COP)" money placeholder="0" {...goalForm.register('targetAmount')} error={goalForm.formState.errors.targetAmount?.message} />
          <Input label="Monto inicial ahorrado (COP)" money placeholder="0" {...goalForm.register('currentAmount')} />
          <Input label="Fecha límite (opcional)" type="date" {...goalForm.register('deadline')} />
          <div>
            <p className="text-xs font-semibold text-t2 mb-2">Ícono representativo</p>
            <div className="flex gap-2 flex-wrap">
              {ICONS.map((ic) => (
                <button
                  key={ic}
                  type="button"
                  onClick={() => setSelectedIcon(ic)}
                  className={clsx(
                    'text-xl p-2 notch-sm transition border',
                    selectedIcon === ic ? 'bg-brand-500/20 border-brand-500/50 glow-brand-sm scale-110' : 'bg-s2 border-white/10 hover:border-white/20',
                  )}
                >
                  <AppIcon name={ic} size={18} />
                </button>
              ))}
            </div>
          </div>
          <div>
            <p className="text-xs font-semibold text-t2 mb-2">Color</p>
            <div className="flex gap-2">
              {GOAL_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setSelectedGoalColor(c)}
                  className={clsx(
                    'w-7 h-7 rounded-full transition-transform hover:scale-110',
                    selectedGoalColor === c && 'ring-2 ring-offset-2 ring-offset-s1 ring-white scale-110',
                  )}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
          </div>
          <div className="modal-actions flex gap-2 pt-2">
            <Button type="button" variant="secondary" className="flex-1" onClick={() => setOpenGoal(false)}>Cancelar</Button>
            <Button type="submit" className="flex-1" disabled={savingGoal} notched={true}>{savingGoal ? 'Guardando…' : 'Crear Meta'}</Button>
          </div>
        </form>
      </Modal>

      {/* Add Money Modal */}
      <Modal open={!!addMoneyGoal} onClose={() => setAddMoneyGoal(null)} title={`Abonar a "${addMoneyGoal?.name ?? ''}"`}>
        <form onSubmit={addMoneyForm.handleSubmit(handleAddMoney)} className="space-y-4">
          <p className="text-xs text-t2">
            Ahorrado actual: <strong className="text-brand-400 font-mono">{formatCOP(addMoneyGoal?.currentAmount ?? 0)}</strong> de <strong className="text-t1 font-mono">{formatCOP(addMoneyGoal?.targetAmount ?? 0)}</strong>
          </p>
          <Input label="Monto a abonar (COP)" money placeholder="0" {...addMoneyForm.register('amount')} error={addMoneyForm.formState.errors.amount?.message} />
          <div className="modal-actions flex gap-2 pt-2">
            <Button type="button" variant="secondary" className="flex-1" onClick={() => setAddMoneyGoal(null)}>Cancelar</Button>
            <Button type="submit" className="flex-1" disabled={savingGoal} notched={true}>{savingGoal ? 'Guardando…' : 'Confirmar Abono'}</Button>
          </div>
        </form>
      </Modal>
    </div>
  )
}

/**
 * A share of the total for the legend. Whole numbers when that is honest; one decimal when rounding would lie
 * (99,5 % shown as 100 % beside another account, or 0,5 % shown as 0 %), so the shares never read as more than 100 %.
 */
function sharePct(v: number): string {
  if (v <= 0) return '0 %'
  const r = Math.round(v)
  const exact = Math.abs(v - r) < 0.05
  const tight = v < 10 || v > 90
  const t = !exact && (tight || r === 0 || r === 100) ? (Math.round(v * 10) / 10).toLocaleString('es-CO', { maximumFractionDigits: 1 }) : String(r)
  return `${t === '0' ? '<0,1' : t} %`
}
