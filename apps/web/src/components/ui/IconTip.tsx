import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { TIP_SURFACE, TipArrow, TipDot } from './tooltipStyle'

const WIDTH = 232
const MARGIN = 10

/**
 * Wraps an icon (or any small element) with an explanatory floating glass-pill tooltip:
 * shown on hover and keyboard focus-visible, and toggled by tap on touch devices.
 * Automatically dismisses on outside tap, scroll, resize, or Escape so it never gets stuck.
 */
export function IconTip({ text, children, className, placement = 'top' }: { text: string; children: ReactNode; className?: string; placement?: 'top' | 'right' }) {
  const id = useId()
  const ref = useRef<HTMLSpanElement>(null)
  const [pos, setPos] = useState<{ top: number; left: number; arrowLeft: number; below: boolean; side?: boolean } | null>(null)

  const hide = useCallback(() => setPos(null), [])

  const show = useCallback(() => {
    const r = ref.current?.getBoundingClientRect()
    if (!r) return
    if (placement === 'right') {
      const edge = ref.current?.closest('aside')?.getBoundingClientRect().right ?? r.right
      setPos({ top: r.top + r.height / 2, left: edge + 10, arrowLeft: 0, below: false, side: true })
      return
    }
    const center = r.left + r.width / 2
    const left = Math.max(MARGIN + WIDTH / 2, Math.min(center, window.innerWidth - MARGIN - WIDTH / 2))
    const arrowLeft = Math.max(14, Math.min(WIDTH - 14, WIDTH / 2 + (center - left)))
    const below = r.top < 96
    setPos({ top: below ? r.bottom + 10 : r.top - 10, left, arrowLeft, below })
  }, [placement])

  useEffect(() => {
    if (!pos) return
    const onPointerDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) hide()
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') hide() }
    window.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    document.addEventListener('pointerdown', onPointerDown, true)
    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
      document.removeEventListener('pointerdown', onPointerDown, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [pos, hide])

  return (
    <span
      ref={ref}
      tabIndex={0}
      role="button"
      aria-label={text}
      aria-describedby={pos ? id : undefined}
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={(e) => { if (e.currentTarget.matches(':focus-visible')) show() }}
      onBlur={hide}
      onClick={(e) => {
        e.stopPropagation()
        if (window.matchMedia?.('(hover: hover)').matches) {
          hide()
        } else {
          pos ? hide() : show()
        }
      }}
      className={className ?? 'inline-flex cursor-help rounded focus-visible:outline focus-visible:outline-2 focus-visible:outline-brand-400 focus-visible:outline-offset-2'}
    >
      {children}
      {pos && createPortal(
        <span
          id={id}
          role="tooltip"
          className={`fixed z-[1000] pointer-events-none px-3.5 py-2.5 text-xs font-semibold normal-case tracking-normal leading-relaxed ${TIP_SURFACE}`}
          style={{
            top: pos.top,
            left: pos.left,
            width: pos.side ? undefined : WIDTH,
            whiteSpace: pos.side ? 'nowrap' : 'normal',
            transform: pos.side ? 'translateY(-50%)' : `translate(-50%, ${pos.below ? '0' : '-100%'})`,
          }}
        >
          {pos.side ? <TipArrow edge="left" /> : <TipArrow edge={pos.below ? 'top' : 'bottom'} offset={pos.arrowLeft} />}
          <span className="relative z-10 flex items-start gap-2 text-left">
            <span className="mt-[7px] flex"><TipDot /></span>
            <span>{text}</span>
          </span>
        </span>,
        document.body,
      )}
    </span>
  )
}
