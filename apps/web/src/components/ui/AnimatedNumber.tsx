import { useEffect, useRef, useState } from 'react'
import { clsx } from 'clsx'
import { formatCOP } from '@/shared'
import { usePrivacyStore } from '@/store/privacy'

interface AnimatedNumberProps {
  value: number
  format?: (n: number) => string
  sensitive?: boolean
  duration?: number
  /** Counts up from zero when it appears, instead of showing the value at once. */
  fromZero?: boolean
  className?: string
  title?: string
}

const MASK = '••••••'

/**
 * Smoothly interpolates numeric values on mount and updates, while respecting
 * global balance privacy mode.
 */
export function AnimatedNumber({
  value,
  format = formatCOP,
  sensitive = true,
  duration = 380,
  fromZero = false,
  className,
  title,
}: AnimatedNumberProps) {
  const hidden = usePrivacyStore((s) => s.hideBalances)
  const isMasked = sensitive && hidden
  const [display, setDisplay] = useState(fromZero ? 0 : value)
  const fromRef = useRef(fromZero ? 0 : value)
  const rafRef = useRef<number | null>(null)

  useEffect(() => {
    const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduced || duration <= 0) {
      fromRef.current = value
      setDisplay(value)
      return
    }

    const startVal = fromRef.current
    const diff = value - startVal
    if (Math.abs(diff) < 0.5) {
      fromRef.current = value
      setDisplay(value)
      return
    }

    const startTime = performance.now()
    const tick = (now: number) => {
      const t = Math.min(1, (now - startTime) / duration)
      const eased = t === 1 ? 1 : 1 - Math.pow(2, -10 * t)
      const current = startVal + diff * eased
      fromRef.current = current
      setDisplay(current)
      if (t < 1) {
        rafRef.current = requestAnimationFrame(tick)
      } else {
        fromRef.current = value
        setDisplay(value)
      }
    }

    rafRef.current = requestAnimationFrame(tick)
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
    }
  }, [value, duration])

  const formatted = isMasked ? MASK : format(Math.round(display))

  return (
    <span
      className={clsx('inline-block tabular-nums', isMasked && 'tracking-widest opacity-85', className)}
      title={title ?? (isMasked ? 'Saldo oculto' : format(value))}
    >
      {formatted}
    </span>
  )
}
