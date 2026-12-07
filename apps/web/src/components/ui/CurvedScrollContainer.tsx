import { useEffect, useRef, useState, type ReactNode, type HTMLAttributes } from 'react'
import { clsx } from 'clsx'

/** Standard frosted glass framed pane class shared by desktop split-pane pages. */
export const FRAMED_PANE = 'app-pane rounded-3xl border border-white/[0.14] glass-panel'

/** Standard scroll pane configuration for split-pane layouts. */
export const PANE_SCROLL_PROPS = {
  contentClassName: 'max-lg:!overflow-visible space-y-5 py-3 !pl-3 !pr-3 max-lg:!px-0 max-lg:!py-1 lg:py-4 lg:!pl-4 lg:!pr-6',
  corners: 'both' as const,
  borderRadius: 24,
  offset: 7,
  variant: 'plain' as const,
  themeColor: 'brand' as const,
}

export interface CurvedScrollContainerProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode
  height?: string | number
  maxHeight?: string | number
  themeColor?: 'brand' | 'cyan' | 'lime' | 'purple' | 'amber' | 'blue' | string
  corners?: 'both' | 'bottom-right' | 'top-right'
  notched?: boolean
  borderRadius?: number
  contentClassName?: string
  offset?: number
  /**
   * 'neon' (default): glowing thumb and a faint track. 'plain': the original inspiration — a thin
   * 4px line with no glow and a transparent track, hugging the container's border radius.
   */
  variant?: 'neon' | 'plain'
}

const COLOR_MAP: Record<string, { thumb: string; activeThumb: string; glow: string; track: string }> = {
  brand: {
    thumb: '#52b69a',
    activeThumb: '#d9ed92',
    glow: 'rgba(82, 182, 154, 0.95)',
    track: 'rgba(52, 160, 164, 0.22)',
  },
  neonpink: {
    thumb: '#52b69a',
    activeThumb: '#d9ed92',
    glow: 'rgba(82, 182, 154, 0.95)',
    track: 'rgba(52, 160, 164, 0.22)',
  },
  lime: {
    thumb: '#d9ed92',
    activeThumb: '#c3e250',
    glow: 'rgba(217, 237, 146, 0.95)',
    track: 'rgba(162, 197, 32, 0.22)',
  },
  ocean: {
    thumb: '#52b69a',
    activeThumb: '#75c5ae',
    glow: 'rgba(82, 182, 154, 0.95)',
    track: 'rgba(52, 160, 164, 0.22)',
  },
  teal: {
    thumb: '#34a0a4',
    activeThumb: '#52b69a',
    glow: 'rgba(52, 160, 164, 0.95)',
    track: 'rgba(22, 138, 173, 0.25)',
  },
  cyan: {
    thumb: '#34a0a4',
    activeThumb: '#52b69a',
    glow: 'rgba(52, 160, 164, 0.95)',
    track: 'rgba(22, 138, 173, 0.25)',
  },
  purple: {
    thumb: '#1e6091',
    activeThumb: '#57a3dd',
    glow: 'rgba(30, 96, 145, 0.95)',
    track: 'rgba(24, 78, 119, 0.25)',
  },
  amber: {
    thumb: '#fbbf24',
    activeThumb: '#f59e0b',
    glow: 'rgba(251, 191, 36, 0.9)',
    track: 'rgba(251, 191, 36, 0.2)',
  },
  blue: {
    thumb: '#168aad',
    activeThumb: '#1fb4e2',
    glow: 'rgba(22, 138, 173, 0.95)',
    track: 'rgba(30, 96, 145, 0.25)',
  },
}

export function CurvedScrollContainer({
  children,
  className,
  contentClassName,
  height,
  maxHeight,
  themeColor = 'brand',
  corners = 'both',
  notched = false,
  borderRadius: explicitRadius,
  offset = 6,
  variant = 'neon',
  style,
  ...props
}: CurvedScrollContainerProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const trackPathRef = useRef<SVGPathElement>(null)
  const thumbPathRef = useRef<SVGPathElement>(null)

  const [hasScroll, setHasScroll] = useState(false)
  const [isHovered, setIsHovered] = useState(false)
  const [isDragging, setIsDragging] = useState(false)

  const isDraggingRef = useRef(false)
  const pointerIdRef = useRef<number | null>(null)
  const pathLengthRef = useRef(0)
  const thumbLengthRef = useRef(40)
  /** The track as points, measured once per size: scrolling only picks the stretch the thumb covers. */
  const pointsRef = useRef<string[]>([])
  const geometryRef = useRef('')

  const activeColors = COLOR_MAP[themeColor] || {
    thumb: themeColor,
    activeThumb: themeColor,
    glow: 'rgba(0, 188, 255, 0.8)',
    track: 'rgba(255, 255, 255, 0.12)',
  }

  const OFFSET = offset
  const EXTRA_INSET = 2
  const MIN_START_RATIO = 0.8
  const MIN_THUMB = 26
  // the track is sampled in short straight pieces: this long at most, so the corners stay round
  const SEGMENT_PX = 2

  useEffect(() => {
    const container = containerRef.current
    const content = contentRef.current
    const trackPath = trackPathRef.current
    const thumbPath = thumbPathRef.current
    if (!container || !content || !trackPath || !thumbPath) return

    geometryRef.current = ''

    function updateThumb() {
      if (!content || !trackPath || !thumbPath) return
      const scrollableHeight = content.scrollHeight - content.clientHeight
      if (scrollableHeight <= 1) {
        setHasScroll(false)
        thumbPath.setAttribute('d', '')
        return
      }

      const pathLength = pathLengthRef.current
      if (pathLength <= 0) return
      setHasScroll(true)

      const points = pointsRef.current
      if (points.length < 2) return
      const last = points.length - 1
      const thumbPoints = Math.max(1, Math.min(last, Math.round((thumbLengthRef.current / pathLength) * last)))
      const scrollRatio = Math.max(0, Math.min(1, content.scrollTop / scrollableHeight))
      const start = Math.round((last - thumbPoints) * scrollRatio)

      thumbPath.setAttribute('d', `M ${points.slice(start, start + thumbPoints + 1).join(' L ')}`)
    }

    function updatePath() {
      if (!container || !content || !trackPath || !thumbPath) return
      const w = container.clientWidth
      const h = container.clientHeight
      if (w === 0 || h === 0) return

      const scrollable = content.scrollHeight - content.clientHeight > 1
      setHasScroll(scrollable)
      if (!scrollable) {
        thumbPath.setAttribute('d', '')
        trackPath.setAttribute('d', '')
        geometryRef.current = ''
        return
      }

      let r = explicitRadius ?? 0
      if (explicitRadius === undefined) {
        const comp = parseFloat(getComputedStyle(container).borderRadius) || 0
        r = comp > 0 ? comp : notched ? 16 : 14
      }

      const effectiveRadius = Math.max(r - OFFSET, 2)
      const trackX = w - OFFSET
      const topY = OFFSET
      const bottomY = h - OFFSET
      const cornerX = Math.max(trackX - effectiveRadius, 0)

      const minStartX = w * MIN_START_RATIO
      let startX = trackX - effectiveRadius * EXTRA_INSET
      if (startX < minStartX) startX = minStartX
      if (startX > cornerX) startX = cornerX

      let d = ''
      if (notched) {
        const chamferSize = Math.max(12 - OFFSET, 4)
        d = `
          M ${trackX - chamferSize * 2} ${topY}
          L ${trackX - chamferSize} ${topY}
          L ${trackX} ${topY + chamferSize}
          L ${trackX} ${bottomY - chamferSize}
          L ${trackX - chamferSize} ${bottomY}
          L ${trackX - chamferSize * 2} ${bottomY}
        `
      } else if (corners === 'bottom-right') {
        d = `
          M ${trackX} ${topY}
          L ${trackX} ${bottomY - effectiveRadius}
          A ${effectiveRadius} ${effectiveRadius} 0 0 1 ${cornerX} ${bottomY}
          L ${startX} ${bottomY}
        `
      } else if (corners === 'top-right') {
        d = `
          M ${startX} ${topY}
          L ${cornerX} ${topY}
          A ${effectiveRadius} ${effectiveRadius} 0 0 1 ${trackX} ${topY + effectiveRadius}
          L ${trackX} ${bottomY}
        `
      } else {
        d = `
          M ${startX} ${topY}
          L ${cornerX} ${topY}
          A ${effectiveRadius} ${effectiveRadius} 0 0 1 ${trackX} ${topY + effectiveRadius}
          L ${trackX} ${bottomY - effectiveRadius}
          A ${effectiveRadius} ${effectiveRadius} 0 0 1 ${cornerX} ${bottomY}
          L ${startX} ${bottomY}
        `
      }

      if (d !== geometryRef.current) {
        geometryRef.current = d
        trackPath.setAttribute('d', d)
        try {
          const length = trackPath.getTotalLength()
          const segments = Math.max(1, Math.ceil(length / SEGMENT_PX))
          pointsRef.current = Array.from({ length: segments + 1 }, (_, i) => {
            const p = trackPath.getPointAtLength((length / segments) * i)
            return `${p.x.toFixed(1)} ${p.y.toFixed(1)}`
          })
          pathLengthRef.current = length
          if (length <= 0) geometryRef.current = ''
        } catch {
          pathLengthRef.current = 0
          geometryRef.current = ''
        }
      }

      const ratio = content.clientHeight / content.scrollHeight
      thumbLengthRef.current = Math.max(MIN_THUMB, pathLengthRef.current * ratio)

      updateThumb()
    }

    // however many things change at once, it measures once per frame
    let frame = 0
    const schedule = () => {
      if (frame) return
      frame = requestAnimationFrame(() => { frame = 0; updatePath() })
    }

    // Measure initially and after frame/animation settle
    updatePath()
    schedule()
    const timer200 = setTimeout(schedule, 200)

    const onScroll = () => updateThumb()
    content.addEventListener('scroll', onScroll, { passive: true })

    // The scroll area keeps its own size when the page around it changes width (e.g. hiding the side panel), but
    // its content reflows and gets taller or shorter: watching the content's children catches that, so the thumb is
    // redrawn right away instead of on the next scroll.
    const ro = new ResizeObserver(schedule)
    const observeAll = () => {
      ro.disconnect()
      ro.observe(container)
      ro.observe(content)
      for (const child of Array.from(content.children)) ro.observe(child)
    }
    observeAll()

    // only the direct children: anything deeper that changes the height resizes one of them
    const mo = new MutationObserver(() => {
      observeAll()
      schedule()
    })
    mo.observe(content, { childList: true })

    // a layout change that animates (width transitions, view transitions) settles after the observers fired
    const onSettled = schedule
    // only transitions of this container or of something around it can move it (hover effects inside can't)
    const onTransitionEnd = (e: TransitionEvent) => { if (e.target instanceof Node && e.target.contains(container)) schedule() }
    window.addEventListener('resize', onSettled)
    document.addEventListener('transitionend', onTransitionEnd, true)

    return () => {
      cancelAnimationFrame(frame)
      clearTimeout(timer200)
      content.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onSettled)
      document.removeEventListener('transitionend', onTransitionEnd, true)
      ro.disconnect()
      mo.disconnect()
    }
  }, [explicitRadius, notched, offset, corners])

  const onPointerDownThumb = (e: React.PointerEvent<SVGPathElement>) => {
    e.preventDefault()
    e.stopPropagation()
    isDraggingRef.current = true
    setIsDragging(true)
    pointerIdRef.current = e.pointerId
    thumbPathRef.current?.setPointerCapture(e.pointerId)
  }

  const onPointerDownTrack = (e: React.PointerEvent<SVGPathElement>) => {
    if (!contentRef.current || !containerRef.current) return
    const rect = containerRef.current.getBoundingClientRect()
    let ratio = (e.clientY - rect.top) / rect.height
    ratio = Math.max(0, Math.min(1, ratio))
    const content = contentRef.current
    content.scrollTo({
      top: ratio * (content.scrollHeight - content.clientHeight),
      behavior: 'smooth',
    })
  }

  useEffect(() => {
    function onPointerMove(e: PointerEvent) {
      if (!isDraggingRef.current || !contentRef.current || !containerRef.current) return
      const rect = containerRef.current.getBoundingClientRect()
      let ratio = (e.clientY - rect.top) / rect.height
      ratio = Math.max(0, Math.min(1, ratio))
      const content = contentRef.current
      content.scrollTop = ratio * (content.scrollHeight - content.clientHeight)
    }

    function onPointerUp(e: PointerEvent) {
      if (!isDraggingRef.current) return
      isDraggingRef.current = false
      setIsDragging(false)
      if (pointerIdRef.current !== null && thumbPathRef.current) {
        try {
          thumbPathRef.current.releasePointerCapture(pointerIdRef.current)
        } catch {
          // ignore
        }
      }
      pointerIdRef.current = null
    }

    window.addEventListener('pointermove', onPointerMove)
    window.addEventListener('pointerup', onPointerUp)

    return () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
    }
  }, [])

  return (
    <div
      ref={containerRef}
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className={clsx('relative overflow-hidden flex flex-col group/curved-scroll', className)}
      style={{ height, maxHeight, ...style }}
      {...props}
    >
      {/* Scrollable inner content with hidden browser scrollbar */}
      <div
        ref={contentRef}
        className={clsx(
          'w-full flex-1 min-h-0 overflow-y-auto overscroll-contain pr-4 sm:pr-5 scrollbar-none',
          contentClassName,
        )}
        style={{
          height: height ? '100%' : undefined,
          maxHeight: maxHeight ?? undefined,
          scrollbarWidth: 'none',
          msOverflowStyle: 'none',
        }}
      >
        {children}
      </div>

      {/* Curved SVG Scrollbar Overlay - ALWAYS in DOM to preserve refs and measurements */}
      <svg
        data-indicator
        data-static="true"
        className={clsx(
          'absolute inset-0 w-full h-full pointer-events-none z-30 select-none transition-opacity duration-200',
          hasScroll ? (variant === 'plain' || isHovered || isDragging ? 'opacity-100' : 'opacity-85') : 'opacity-0',
        )}
        style={{ display: hasScroll ? 'block' : 'none' }}
        aria-hidden="true"
      >
        {/* Subtle track following the corner contour. Only colour and width animate: animating its shape (`d`) would
            make the thumb be measured on the old shape for a moment after the container changes size. */}
        <path
          ref={trackPathRef}
          fill="none"
          stroke={variant === 'plain'
            ? (isDragging ? 'rgba(255, 255, 255, 0.08)' : 'transparent')
            : (isHovered || isDragging ? activeColors.track : 'rgba(255, 255, 255, 0.08)')}
          strokeWidth={variant === 'plain' ? (isDragging ? 6 : 4) : (isDragging ? 5.5 : 4)}
          strokeLinecap="round"
          onPointerDown={onPointerDownTrack}
          className="cursor-pointer pointer-events-auto transition-[stroke,stroke-width] duration-200"
        />

        {/* Neon curved thumb hugging the border radius */}
        <path
          ref={thumbPathRef}
          fill="none"
          stroke={isDragging ? activeColors.activeThumb : activeColors.thumb}
          strokeWidth={variant === 'plain' ? (isDragging ? 6 : 4) : (isDragging ? 6.5 : isHovered ? 5.5 : 4.5)}
          strokeLinecap="round"
          strokeLinejoin="round"
          onPointerDown={onPointerDownThumb}
          className="cursor-grab active:cursor-grabbing pointer-events-auto transition-[stroke,stroke-width,filter] duration-150"
          style={{
            filter: variant === 'plain' ? 'none' : `drop-shadow(0 0 ${isDragging ? 12 : isHovered ? 8 : 5}px ${activeColors.glow})`,
          }}
        />
      </svg>
    </div>
  )
}
