import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { User, Mail, AtSign, LogOut, BadgeCheck, Wallet, Landmark, CalendarRange, CreditCard, Send, Settings } from 'lucide-react'
import { clsx } from 'clsx'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { FormActions } from '@/components/ui/FormActions'
import { Input } from '@/components/ui/Input'
import { useToast } from '@/components/ui/Toast'
import { useAuth } from '@/hooks/useAuth'
import { useAuthStore } from '@/store/auth'
import { useDisplayName } from '@/hooks/useDisplayName'
import { useSalary } from '@/hooks/useSalary'
import { updateUserProfile } from '@/lib/firestore'
import { logout } from '@/lib/auth'
import { formatCOP } from '@/shared'
import { PayScheduleForm } from '@/components/profile/PayScheduleForm'
import { PayAccountForm } from '@/components/profile/PayAccountForm'
import { UserPhoto } from '@/components/ui/UserPhoto'
import { TelegramForm } from '@/components/profile/TelegramForm'
import { ThemeSwitch } from '@/components/ui/ThemeSwitch'
import { FamilyForm } from '@/components/profile/FamilyForm'
import { TagsForm } from '@/components/profile/TagsForm'
import { CurvedScrollContainer } from '@/components/ui/CurvedScrollContainer'
import { MobileSectionBar, useMobileSections } from '@/components/ui/MobileSections'
import { useLayoutStore } from '@/store/layout'

const schema = z.object({
  firstName: z.string().max(40).optional(),
  lastName:  z.string().max(40).optional(),
  apodo:     z.string().max(30, 'Máx. 30 caracteres').optional(),
})
type FormData = z.infer<typeof schema>

type Tab = 'datos' | 'sueldo' | 'pagos' | 'etiquetas' | 'familia' | 'avisos'

const TABS: { id: Tab; label: string }[] = [
  { id: 'datos',  label: 'Datos personales' },
  { id: 'sueldo', label: 'Sueldo y períodos' },
  { id: 'pagos',  label: 'Cuenta para pagos' },
  { id: 'etiquetas', label: 'Etiquetas' },
  { id: 'familia', label: 'Familia' },
  { id: 'avisos', label: 'Avisos' },
]

export default function ProfilePage() {
  const leftCollapsed      = useLayoutStore((s) => s.leftCollapsed)
  const { user, profile }  = useAuth()
  const setProfile         = useAuthStore((s) => s.setProfile)
  const displayName        = useDisplayName()
  const { showToast }      = useToast()
  const navigate           = useNavigate()
  const salary             = useSalary()
  const [params]           = useSearchParams()
  const [saving, setSaving] = useState(false)
  const [tab, setTab]      = useState<Tab>((['datos', 'sueldo', 'pagos', 'etiquetas', 'familia', 'avisos'] as const).find((t) => t === params.get('tab')) ?? 'datos')
  // on phones one section at a time; a link to a given tab (e.g. Avisos) opens the settings straight away
  const sections           = useMobileSections<'perfil' | 'ajustes'>(params.get('tab') ? 'ajustes' : 'perfil')

  const householdId = (profile as any)?.householdId as string | undefined

  const { register, handleSubmit, reset, formState: { errors, isDirty } } = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: {
      firstName: (profile as any)?.firstName ?? '',
      lastName:  (profile as any)?.lastName  ?? '',
      apodo:     (profile as any)?.apodo     ?? '',
    },
  })

  async function onSave(data: FormData) {
    if (!user) return
    setSaving(true)
    try {
      const patch = {
        firstName: data.firstName?.trim() ?? '',
        lastName:  data.lastName?.trim()  ?? '',
        apodo:     data.apodo?.trim()     ?? '',
      }
      await updateUserProfile(user.uid, patch, householdId)
      setProfile({ ...profile, ...patch } as any)
      showToast('Perfil actualizado', 'edit')
    } catch { showToast('Error al guardar', 'error') }
    finally { setSaving(false) }
  }

  async function handleLogout() {
    await logout()
    navigate('/login')
  }

  const initials = displayName.slice(0, 2).toUpperCase()

  // What the user has configured, one line each: the left pane summarises it and a tap opens that tab
  const rules = salary.schedule?.rules ?? []
  const accountName = (id?: string) => (id ? (salary.accounts.find((a: any) => a.id === id)?.name as string | undefined) : undefined)
  const salaryText = rules.length === 0
    ? 'Sin configurar'
    : rules.length === 1
      ? `${formatCOP(rules[0].amount)} · ${rules[0].kind === 'day' ? `día ${rules[0].day}` : 'último día hábil'}`
      : `${rules.length} pagos al mes · ${formatCOP(rules.reduce((sum, r) => sum + r.amount, 0))}`
  const summary: { icon: typeof Wallet; label: string; value: string; to: Tab }[] = [
    { icon: Wallet, label: 'Sueldo', value: salaryText, to: 'sueldo' },
    { icon: CalendarRange, label: 'Períodos', value: salary.periodMode === 'calendar' ? 'Por mes calendario' : 'Por fecha de pago', to: 'sueldo' },
    { icon: Landmark, label: 'Cuenta del sueldo', value: accountName(salary.depositAccountId) ?? 'Ninguna', to: 'sueldo' },
    { icon: CreditCard, label: 'Cuenta para pagos', value: accountName((profile as any)?.payAccountId) ?? 'La del último pago', to: 'pagos' },
    { icon: Send, label: 'Avisos por Telegram', value: (profile as any)?.telegramChatId ? 'Vinculado' : 'Sin vincular', to: 'avisos' },
  ]

  const TILE: Record<Tab, { icon: typeof Wallet; value: string }> = {
    datos: { icon: User, value: displayName },
    sueldo: { icon: Wallet, value: salaryText },
    pagos: { icon: CreditCard, value: accountName((profile as any)?.payAccountId) ?? 'La del último pago' },
    etiquetas: { icon: Settings, value: 'Para clasificar gastos' },
    familia: { icon: User, value: 'Quién comparte contigo' },
    avisos: { icon: Send, value: (profile as any)?.telegramChatId ? 'Telegram vinculado' : 'Sin vincular' },
  }

  return (
    <div className="flex flex-col gap-5 fade-in text-t1 lg:h-full lg:min-h-0 lg:overflow-y-auto lg:pr-1">
      {/* Who you are, and the two things that are about the device: how it looks and the session */}
      <section aria-label="Tu identidad" className="relative overflow-hidden rounded-3xl p-5 text-on shadow-card sm:p-6" style={{ background: 'var(--grad-hero)' }}>
        <span className="pointer-events-none absolute -right-16 -top-20 h-56 w-56 rounded-full bg-on/10" aria-hidden="true" />
        <div className="relative flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
          <div className="flex items-center gap-4 min-w-0">
            <UserPhoto name={displayName} photoURL={user?.photoURL} sizeClass="w-20 h-20" textClass="text-2xl" className="!ring-4 !ring-on/40" />
            <div className="min-w-0">
              <h1 className="truncate text-3xl text-on">{displayName}</h1>
              {((profile as any)?.firstName || (profile as any)?.lastName) && (
                <p className="truncate text-sm text-on/85">{[(profile as any)?.firstName, (profile as any)?.lastName].filter(Boolean).join(' ')}</p>
              )}
              <p className="truncate text-sm text-on/80">{user?.email}</p>
            </div>
          </div>
          <div className="flex flex-col items-start gap-3 md:items-end">
            <div className="rounded-full bg-s1 p-0.5 text-t1"><ThemeSwitch /></div>
            <button onClick={handleLogout} className="inline-flex items-center gap-2 rounded-full bg-on/15 px-4 py-2 text-xs font-bold text-on transition hover:bg-on/25">
              <LogOut size={14} /> Cerrar sesión en este dispositivo
            </button>
          </div>
        </div>
      </section>

      {/* Every setting as a tile with what it is set to now; the chosen one opens below */}
      <section aria-labelledby="perfil-ajustes">
        <h2 id="perfil-ajustes" className="mb-3 text-base font-display text-t1">Tu configuración</h2>
        <div role="tablist" aria-label="Ajustes del perfil" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          {TABS.map((t) => {
            const { icon: Icon, value } = TILE[t.id]
            const on = tab === t.id
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setTab(t.id)}
                className={clsx('flex flex-col items-start gap-3 rounded-2xl border p-4 text-left shadow-card transition', on ? 'border-transparent bg-acc text-on' : 'border-line bg-s1 hover:border-acc/50')}
              >
                <span className={clsx('flex h-9 w-9 items-center justify-center rounded-xl', on ? 'bg-on/20' : 'bg-acc/15 text-acc-fg')}><Icon size={17} aria-hidden="true" /></span>
                <span className="min-w-0 w-full">
                  <span className="block text-sm font-bold">{t.label}</span>
                  <span className={clsx('block truncate text-[11px]', on ? 'text-on/85' : 'text-t2')}>{value}</span>
                </span>
              </button>
            )
          })}
        </div>
      </section>

      <section aria-label={TABS.find((t) => t.id === tab)?.label} className="rounded-3xl border border-line bg-s1/60 p-4 sm:p-5">
          <div key={tab} className="fade-in space-y-5">
          {tab === 'datos' && (
            <div className="space-y-4">
              <h2 className="text-base font-display text-t1">Tus datos</h2>

              <form onSubmit={handleSubmit(onSave)} className="space-y-4">
                {/* Read-only fields */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-t2 flex items-center gap-1.5">
                      <User size={12} /> Nombre de Google
                    </label>
                    <div className="border border-white/10 rounded-xl px-3 py-2 text-sm text-t2 bg-s2 select-none font-mono truncate">
                      {user?.displayName ?? '—'}
                    </div>
                    <p className="text-[10px] text-t2">Proveniente de tu cuenta autenticada</p>
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-t2 flex items-center gap-1.5">
                      <Mail size={12} /> Correo electrónico
                    </label>
                    <div className="border border-white/10 rounded-xl px-3 py-2 text-sm text-t2 bg-s2 select-none font-mono truncate">
                      {user?.email ?? '—'}
                    </div>
                  </div>
                </div>

                {/* Editable */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-t3 flex items-center gap-1.5">
                      <BadgeCheck size={12} /> Primer nombre
                    </label>
                    <Input placeholder={user?.displayName?.split(' ')[0] ?? ''} {...register('firstName')} error={errors.firstName?.message} />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-semibold text-t3 flex items-center gap-1.5">
                      <BadgeCheck size={12} /> Primer apellido
                    </label>
                    <Input placeholder={user?.displayName?.split(' ')[1] ?? ''} {...register('lastName')} error={errors.lastName?.message} />
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-t3 flex items-center gap-1.5">
                    <AtSign size={12} /> Apodo preferido
                  </label>
                  <Input
                    placeholder={(profile as any)?.firstName || user?.displayName?.split(' ')[0] || 'Tu apodo'}
                    {...register('apodo')}
                    error={errors.apodo?.message}
                  />
                  <p className="text-[10px] text-t2">Se muestra en todos los balances y tarjetas del grupo.</p>
                </div>

                <FormActions
                  submit
                  saving={saving}
                  disabled={!isDirty}
                  saveLabel="Guardar datos personales"
                  onCancel={() => reset({
                    firstName: (profile as any)?.firstName ?? '',
                    lastName:  (profile as any)?.lastName  ?? '',
                    apodo:     (profile as any)?.apodo     ?? '',
                  })}
                />
              </form>
            </div>
          )}

          {tab === 'sueldo' && <PayScheduleForm />}
          {tab === 'pagos' && <PayAccountForm />}
          {tab === 'etiquetas' && <TagsForm />}
          {tab === 'familia' && <FamilyForm />}
          {tab === 'avisos' && <TelegramForm />}
          </div>
      </section>
    </div>
  )
}
