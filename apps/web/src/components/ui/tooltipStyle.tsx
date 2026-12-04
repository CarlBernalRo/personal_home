/** The look of every tooltip in the app (the one of the sidebar). */
export const TIP_SURFACE =
  'rounded-xl bg-white/[0.09] backdrop-blur-2xl border border-white/20 text-[#f8fafc] shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_16px_38px_-8px_rgba(0,0,0,0.75)]'

const ARROW = {
  /** on the left edge, pointing at something to the left */
  left: '-left-[5px] top-1/2 -translate-y-1/2 border-l border-b',
  /** on the top edge: the tooltip is below what it describes */
  top: '-top-[5px] -translate-x-1/2 border-l border-t',
  /** on the bottom edge: the tooltip is above what it describes */
  bottom: '-bottom-[5px] -translate-x-1/2 border-r border-b',
}

export function TipArrow({ edge, offset }: { edge: keyof typeof ARROW; offset?: number }) {
  return (
    <span
      aria-hidden="true"
      className={`absolute w-2.5 h-2.5 rotate-45 bg-[#040e17] border-[#52b69a]/40 ${ARROW[edge]}`}
      style={offset === undefined ? undefined : { left: offset }}
    />
  )
}

export function TipDot() {
  return <span className="w-1.5 h-1.5 rounded-full bg-[#d9ed92] flex-shrink-0" aria-hidden="true" />
}
