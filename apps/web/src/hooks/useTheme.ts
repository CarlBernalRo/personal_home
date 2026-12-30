import { useEffect, useSyncExternalStore } from 'react'
import { useAuth } from '@/hooks/useAuth'
import { updateUserProfile } from '@/lib/firestore'

/** What the person picked: follow the device, or always one theme. */
export type ThemePref = 'system' | 'light' | 'dark'
export type Theme = 'light' | 'dark'

const KEY = 'theme'
const THEME_COLOR: Record<Theme, string> = { dark: '#140b24', light: '#f7f3ff' }
const media = typeof window !== 'undefined' ? window.matchMedia('(prefers-color-scheme: light)') : null

function readPref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY)
    return v === 'light' || v === 'dark' ? v : 'system'
  } catch {
    return 'system'
  }
}

let pref: ThemePref = readPref()
const listeners = new Set<() => void>()

function resolve(p: ThemePref): Theme {
  if (p === 'system') return media?.matches ? 'light' : 'dark'
  return p
}

/** Puts the theme on <html> (index.html does the same before the first paint). */
function apply() {
  const theme = resolve(pref)
  document.documentElement.dataset.theme = theme
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme])
  listeners.forEach((l) => l())
}

media?.addEventListener('change', () => { if (pref === 'system') apply() })

function setPrefLocal(next: ThemePref) {
  pref = next
  try {
    if (next === 'system') localStorage.removeItem(KEY)
    else localStorage.setItem(KEY, next)
  } catch { /* private mode: it still applies for this visit */ }
  apply()
}

const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l) } }
const getSnapshot = () => `${pref}|${resolve(pref)}`

/**
 * The theme of the app. The choice lives in this browser (so the page opens with it, without a flash) and in the
 * profile (`users/{uid}.theme`), so it follows the person to another device.
 */
export function useTheme() {
  const snap = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)
  const [current, theme] = snap.split('|') as [ThemePref, Theme]
  const { user } = useAuth()
  const setPref = (next: ThemePref) => {
    setPrefLocal(next)
    if (user) updateUserProfile(user.uid, { theme: next }).catch(() => { /* the local choice still holds */ })
  }
  return { pref: current, theme, setPref }
}

/** Once the profile is read, a choice saved on another device wins over this browser's default. */
export function useThemeSync() {
  const { profile } = useAuth()
  const saved = (profile as { theme?: unknown } | null)?.theme
  useEffect(() => {
    if ((saved === 'system' || saved === 'light' || saved === 'dark') && saved !== pref) setPrefLocal(saved)
  }, [saved])
}
