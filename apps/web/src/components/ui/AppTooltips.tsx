import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { TIP_SURFACE, TipArrow, TipDot } from './tooltipStyle'

const MARGIN = 10
const GAP = 10

interface Shown {
  el: Element
  text: string
}

/**
 * Draws every `title` of the app as the app's own tooltip instead of the browser's grey box. While something is
 * hovered (or focused with the keyboard) its `title` is taken away and put back on leaving, so components keep
 * writing plain `title="…"`. Touch screens are left alone, as the browser never showed titles there.
 */
export function AppTooltips() {
  const [shown, setShown] = useState<Shown | null>(null)
  const [pos, setPos] = useState<{ top: number; left: number; arrow: number; below: boolean } | null>(null)
  const bubble = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    let current: { el: Element; text: string; labelled: boolean; watch: MutationObserver } | null = null

    const take = () => {
      if (!current) return
      const text = current.el.getAttribute('title')
      if (text === null) return
      current.text = text
      current.el.removeAttribute('title')
      // an icon button is named by its title: keep it named while the title is away
      if (current.labelled) current.el.setAttribute('aria-label', text)
    }

    const release = () => {
      if (!current) return
      const { el, text, labelled, watch } = current
      watch.disconnect()
      current = null
      if (!el.hasAttribute('title')) el.setAttribute('title', text)
      if (labelled) el.removeAttribute('aria-label')
      setShown(null)
    }

    const open = (el: Element) => {
      release()
      if (!el.getAttribute('title')?.trim()) return
      const labelled = !el.hasAttribute('aria-label') && !el.hasAttribute('aria-labelledby') && !el.textContent?.trim()
      // a re-render may write a new title while it is still hovered
      const watch = new MutationObserver(() => {
        if (!current?.el.hasAttribute('title')) return
        take()
        setShown({ el: current.el, text: current.text })
      })
      current = { el, text: '', labelled, watch }
      take()
      watch.observe(el, { attributes: true, attributeFilter: ['title'] })
      setShown({ el, text: current.text })
    }

    const find = (target: EventTarget | null) => (target instanceof Element ? target.closest('[title]') : null)

    const onOver = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return
      const el = find(e.target)
      // still inside what is already open, with nothing of its own in between
      if (current && e.target instanceof Node && current.el.contains(e.target) && (!el || !current.el.contains(el))) return
      if (el) open(el)
      else release()
    }
    const onOut = (e: PointerEvent) => {
      if (current && !(e.relatedTarget instanceof Node && current.el.contains(e.relatedTarget))) release()
    }
    const onFocus = (e: FocusEvent) => {
      const el = find(e.target)
      if (el && e.target instanceof Element && e.target.matches(':focus-visible')) open(el)
    }
    // a click, a scroll or Escape closes the bubble; the title comes back only on leaving
    const dismiss = () => setShown(null)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') dismiss() }

    document.addEventListener('pointerover', onOver)
    document.addEventListener('pointerout', onOut)
    document.addEventListener('focusin', onFocus)
    document.addEventListener('focusout', release)
    document.addEventListener('pointerdown', dismiss, true)
    window.addEventListener('scroll', dismiss, true)
    window.addEventListener('resize', dismiss)
    window.addEventListener('keydown', onKey)
    return () => {
      release()
      document.removeEventListener('pointerover', onOver)
      document.removeEventListener('pointerout', onOut)
      document.removeEventListener('focusin', onFocus)
      document.removeEventListener('focusout', release)
      document.removeEventListener('pointerdown', dismiss, true)
      window.removeEventListener('scroll', dismiss, true)
      window.removeEventListener('resize', dismiss)
      window.removeEventListener('keydown', onKey)
    }
  }, [])

  // placed once its own size is known: above what it describes, or below near the top of the screen
  useLayoutEffect(() => {
    if (!shown || !bubble.current) { setPos(null); return }
    const r = shown.el.getBoundingClientRect()
    const { offsetWidth: w, offsetHeight: h } = bubble.current
    const center = r.left + r.width / 2
    const left = Math.max(MARGIN, Math.min(center - w / 2, window.innerWidth - MARGIN - w))
    const below = r.top - h - GAP < MARGIN
    setPos({ left, top: below ? r.bottom + GAP : r.top - GAP - h, arrow: Math.max(14, Math.min(w - 14, center - left)), below })
  }, [shown])

  if (!shown) return null
  return createPortal(
    <span
      ref={bubble}
      role="tooltip"
      className={`fixed z-[1000] pointer-events-none flex w-max max-w-[260px] items-start gap-2 px-3.5 py-2 text-xs font-semibold leading-relaxed ${TIP_SURFACE}`}
      style={pos ? { top: pos.top, left: pos.left } : { top: 0, left: 0, visibility: 'hidden' }}
    >
      {pos && <TipArrow edge={pos.below ? 'top' : 'bottom'} offset={pos.arrow} />}
      <span className="mt-[7px] flex"><TipDot /></span>
      <span className="relative z-10 whitespace-pre-line break-words">{shown.text}</span>
    </span>,
    document.body,
  )
}
