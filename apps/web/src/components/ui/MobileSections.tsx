import { type RefObject, useEffect, useRef, useState } from 'react'
import { clsx } from 'clsx'
import type { LucideIcon } from 'lucide-react'

export interface MobileSection<T extends string> {
  id: T
  label: string
  Icon: LucideIcon
  /** A small count next to the icon (null/undefined: none). */
  badge?: number | null
}

/**
 * One section at a time on phones, so a page made of several panes is not one endless scroll. From `lg` up nothing
 * changes: every block shows as before. `only(...)` gives the class that hides a block on phones unless one of its
 * sections is open; `open(id)` switches section (and, if the page was scrolled past the bar, starts the new one under it).
 */
export function useMobileSections<T extends string>(initial: T) {
  const [active, setActive] = useState<T>(initial)
  const anchor = useRef<HTMLDivElement>(null)
  const open = (id: T) => {
    setActive(id)
    const a = anchor.current
    if (a && a.getBoundingClientRect().top < 0) a.scrollIntoView({ block: 'start' })
  }
  const only = (...ids: T[]) => (ids.includes(active) ? '' : 'max-lg:hidden')
  return { active, open, only, anchor }
}

/** A sideways swipe that starts on something that already moves sideways (or is typed in) is not a change of section. */
function ownsHorizontal(el: Element | null) {
  for (; el && el.tagName !== 'MAIN'; el = el.parentElement) {
    if (el.matches('input, textarea, select, [type="range"], .recharts-wrapper, [data-no-swipe]')) return true
    const x = getComputedStyle(el).overflowX
    if ((x === 'auto' || x === 'scroll') && el.scrollWidth > el.clientWidth + 4) return true
  }
  return false
}

/** On phones, swiping the page left or right goes to the next or previous section. */
function useSwipeSections<T extends string>(ids: T[], active: T | null, onOpen: (id: T) => void) {
  const state = useRef({ ids, active, onOpen })
  state.current = { ids, active, onOpen }
  useEffect(() => {
    const main = document.querySelector('main')
    if (!main) return
    let start: { x: number; y: number; t: number } | null = null
    const down = (e: TouchEvent) => {
      const t = e.touches[0]
      start = e.touches.length === 1 && window.innerWidth < 1024 && !ownsHorizontal(e.target as Element) ? { x: t.clientX, y: t.clientY, t: Date.now() } : null
    }
    const up = (e: TouchEvent) => {
      const { ids, active, onOpen } = state.current
      const from = start
      start = null
      if (!from || active === null) return
      const dx = e.changedTouches[0].clientX - from.x
      const dy = e.changedTouches[0].clientY - from.y
      // clearly sideways and quick: scrolling the page must never jump to another section
      if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 2 || Date.now() - from.t > 600) return
      const next = ids[ids.indexOf(active) + (dx < 0 ? 1 : -1)]
      if (next) onOpen(next)
    }
    main.addEventListener('touchstart', down, { passive: true })
    main.addEventListener('touchend', up, { passive: true })
    return () => { main.removeEventListener('touchstart', down); main.removeEventListener('touchend', up) }
  }, [])
}

/** The sticky bar that switches sections on phones. `active` null: none highlighted (e.g. a detail is open). */
export function MobileSectionBar<T extends string>({ sections, active, onOpen, anchor, label }: {
  sections: MobileSection<T>[]
  active: T | null
  onOpen: (id: T) => void
  anchor: RefObject<HTMLDivElement>
  label: string
}) {
  useSwipeSections(sections.map((s) => s.id), active, onOpen)
  return (
    <>
      <div ref={anchor} className="lg:hidden h-0 scroll-mt-2" aria-hidden="true" />
      <div className="lg:hidden sticky top-0 z-20 -mx-3 -my-2 px-3 py-2 bg-[#101325]/90 backdrop-blur-md">
        <div role="tablist" aria-label={label} className="relative flex gap-1 overflow-x-auto no-scrollbar rounded-full border border-white/10 bg-[#181c36] p-1">
          {sections.map(({ id, label: name, Icon, badge }) => {
            const on = active === id
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => onOpen(id)}
                ref={(el) => {
                  // keeps the open tab in view by moving only the bar, never the page
                  const bar = el?.parentElement
                  if (!on || !el || !bar) return
                  if (el.offsetLeft < bar.scrollLeft || el.offsetLeft + el.offsetWidth > bar.scrollLeft + bar.clientWidth) bar.scrollLeft = el.offsetLeft - 8
                }}
                className={clsx('flex min-h-[36px] flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-full px-3 text-xs font-semibold transition-colors', on ? 'bg-sky-500 text-white shadow' : 'text-[#d3dde3] active:bg-white/10')}
              >
                {sections.length < 4 && <Icon size={14} aria-hidden="true" />}
                <span>{name}</span>
                {badge != null && badge > 0 && <span className="font-mono text-[10px] opacity-75">{badge}</span>}
              </button>
            )
          })}
        </div>
      </div>
    </>
  )
}

/** A block's title shown only on phones (on wide screens the block speaks for itself or has its own header). */
export function MobileBlockTitle({ children }: { children: string }) {
  return <p className="lg:hidden font-pixel text-[9px] uppercase tracking-widest text-brand-400">{children}</p>
}
