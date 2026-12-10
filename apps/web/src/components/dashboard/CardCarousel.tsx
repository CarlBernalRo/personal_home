import { useEffect, useRef, useState, type ReactNode } from 'react'
import { clsx } from 'clsx'
import { ChevronLeft, ChevronRight } from 'lucide-react'

/**
 * One row of cards that slides sideways: arrows on the sides when there is more to see, snapping card by card, and it
 * opens with the current card (`data-current`) in view. Every card has the same width, whatever the screen.
 */
export function CardCarousel({ children, label, className }: { children: ReactNode; label: string; className?: string }) {
  const rail = useRef<HTMLUListElement>(null)
  const [edges, setEdges] = useState({ start: true, end: true })

  const measure = () => {
    const el = rail.current
    if (!el) return
    setEdges({ start: el.scrollLeft <= 2, end: el.scrollLeft + el.clientWidth >= el.scrollWidth - 2 })
  }

  // opens on the current card (once: scrolling by hand is never undone)
  useEffect(() => {
    const el = rail.current
    if (!el) return
    const now = el.querySelector('[data-current]')?.closest('li')
    if (now) {
      const a = now.getBoundingClientRect(), b = el.getBoundingClientRect()
      el.scrollLeft += a.left - b.left - (b.width - a.width) / 2
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const slide = (dir: 1 | -1) => {
    const el = rail.current
    const card = el?.querySelector('li')
    if (!el || !card) return
    el.scrollBy({ left: dir * (card.getBoundingClientRect().width + 12), behavior: 'smooth' })
  }

  const arrow = (dir: 1 | -1, hidden: boolean) => (
    <button
      type="button"
      onClick={() => slide(dir)}
      aria-label={dir < 0 ? 'Ver los anteriores' : 'Ver los siguientes'}
      tabIndex={hidden ? -1 : 0}
      className={clsx(
        'absolute top-1/2 z-10 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-white/15 bg-[#1f2445]/95 text-slate-200 shadow-lg transition hover:bg-sky-500/30 hover:text-white sm:flex',
        dir < 0 ? '-left-3' : '-right-3',
        hidden && 'pointer-events-none opacity-0',
      )}
    >
      {dir < 0 ? <ChevronLeft size={18} /> : <ChevronRight size={18} />}
    </button>
  )

  return (
    <div className={clsx('relative', className)}>
      {arrow(-1, edges.start)}
      <ul
        ref={rail}
        aria-label={label}
        onScroll={measure}
        className="stagger flex snap-x snap-mandatory gap-3 overflow-x-auto scroll-smooth pb-1 scrollbar-none [&>li]:w-[240px] [&>li]:flex-shrink-0 [&>li]:snap-center max-sm:[&>li]:w-[82%]"
      >
        {children}
      </ul>
      {arrow(1, edges.end)}
      {/* a soft fade where more cards hide */}
      <span aria-hidden="true" className={clsx('pointer-events-none absolute inset-y-0 left-0 w-8 bg-gradient-to-r from-[#181c36] to-transparent transition-opacity', edges.start && 'opacity-0')} />
      <span aria-hidden="true" className={clsx('pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-[#181c36] to-transparent transition-opacity', edges.end && 'opacity-0')} />
    </div>
  )
}
