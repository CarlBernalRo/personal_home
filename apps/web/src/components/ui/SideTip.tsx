import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { TIP_SURFACE, TipArrow, TipDot } from './tooltipStyle'

/**
 * Tooltip for the icon-only sidebar: names the section on hover or keyboard focus-visible,
 * to the right of the sidebar. Dismisses immediately on click/tap, scroll, or Escape so it
 * never stays stuck after navigating or toggling controls.
 */
export function SideTip({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)

  const hide = useCallback(() => setPos(null), [])

  const show = useCallback(() => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return
    const edge = ref.current?.closest('aside')?.getBoundingClientRect().right ?? r.right
    setPos({ top: r.top + r.height / 2, left: edge + 10 })
  }, [])

  useEffect(() => {
    if (!pos) return
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') hide() }
    window.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
      window.removeEventListener('keydown', onKey)
    }
  }, [pos, hide])

  return (
    <div
      ref={ref}
      onMouseEnter={show}
      onMouseLeave={hide}
      onPointerDown={hide}
      onClick={hide}
      onFocus={(e) => { if (e.target instanceof HTMLElement && e.target.matches(':focus-visible')) show() }}
      onBlur={hide}
    >
      {children}
      {pos && label && createPortal(
        <span
          role="tooltip"
          className={`fixed z-[1000] -translate-y-1/2 whitespace-nowrap px-3.5 py-2 text-xs font-semibold pointer-events-none flex items-center gap-2 ${TIP_SURFACE}`}
          style={{ top: pos.top, left: pos.left }}
        >
          <TipArrow edge="left" />
          <TipDot />
          <span className="relative z-10">{label}</span>
        </span>,
        document.body,
      )}
    </div>
  )
}
