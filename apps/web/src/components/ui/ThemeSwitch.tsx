import { Monitor, Moon, Sun, type LucideIcon } from 'lucide-react'
import { clsx } from 'clsx'
import { useTheme, type ThemePref } from '@/hooks/useTheme'

const OPTIONS: { id: ThemePref; label: string; icon: LucideIcon }[] = [
  { id: 'system', label: 'Como el equipo', icon: Monitor },
  { id: 'light', label: 'Claro', icon: Sun },
  { id: 'dark', label: 'Oscuro', icon: Moon },
]

/** Light, dark, or whatever the device uses. `compact` shows only the icons (menus). */
export function ThemeSwitch({ compact = false }: { compact?: boolean }) {
  const { pref, setPref } = useTheme()
  return (
    <div role="radiogroup" aria-label="Tema" className="inline-flex rounded-full border border-line bg-s2 p-1">
      {OPTIONS.map(({ id, label, icon: Icon }) => {
        const on = pref === id
        return (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={on}
            aria-label={label}
            title={label}
            onClick={() => setPref(id)}
            className={clsx(
              'flex items-center gap-1.5 rounded-full text-xs font-semibold transition',
              compact ? 'h-8 w-9 justify-center' : 'px-3 py-1.5',
              on ? 'bg-acc text-on' : 'text-t2 hover:text-t1',
            )}
          >
            <Icon size={15} aria-hidden="true" />
            {!compact && label}
          </button>
        )
      })}
    </div>
  )
}
