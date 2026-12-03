import { useCallback, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useTipLife } from '@/hooks/useTipLife'

/**
 * Tooltip for the icon-only sidebar: names the section on hover or keyboard focus, to the right of the item. It goes away
 * as soon as the item is pressed (a click, or the start of a drag) and only comes back when the pointer returns; the focus
 * a click leaves behind does not bring it back. Drawn in a portal so the sidebar's own overflow never clips it.
 */
export function SideTip({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null)

  function show() {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return
    // to the right of the sidebar itself, not of the (narrower) item inside it
    const edge = ref.current?.closest('aside')?.getBoundingClientRect().right ?? r.right
    setPos({ top: r.top + r.height / 2, left: edge + 8 })
  }
  const hide = useCallback(() => setPos(null), [])
  useTipLife(!!pos, ref, hide)

  return (
    <div
      ref={ref}
      onPointerEnter={(e) => { if (e.pointerType !== 'touch') show() }}
      onPointerLeave={hide}
      onPointerDown={hide}
      onFocus={(e) => { if ((e.target as HTMLElement).matches?.(':focus-visible')) show() }}
      onBlur={hide}
    >
      {children}
      {pos && label && createPortal(
        <span
          role="tooltip"
          className="fixed z-[1000] -translate-y-1/2 whitespace-nowrap notch-sm bg-[#1f252c] border border-brand-500/40 border-l-2 border-l-brand-400 px-3.5 py-2 text-xs font-semibold text-[#f3f5f6] glow-brand-sm pointer-events-none"
          style={{ top: pos.top, left: pos.left }}
        >
          {label}
        </span>,
        document.body,
      )}
    </div>
  )
}
