import { useEffect, type RefObject } from 'react'

/**
 * Keeps a tooltip honest while it is open: it goes away when the page scrolls or resizes, and when the mouse is no longer
 * over the thing it describes (something opened under a still pointer, the element moved or was replaced) unless the
 * element has keyboard focus. Without it a tooltip could stay on screen long after the click that made things change.
 */
export function useTipLife(open: boolean, anchor: RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    if (!open) return
    const onMove = (e: PointerEvent) => {
      const el = anchor.current
      if (e.pointerType === 'touch' || !el) return
      if (!el.isConnected || (!el.contains(e.target as Node) && !el.matches(':focus-within:has(:focus-visible), :focus-visible'))) close()
    }
    window.addEventListener('pointermove', onMove, { passive: true })
    window.addEventListener('scroll', close, true)
    window.addEventListener('resize', close)
    window.addEventListener('blur', close)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('scroll', close, true)
      window.removeEventListener('resize', close)
      window.removeEventListener('blur', close)
    }
  }, [open, anchor, close])
}
