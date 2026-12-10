/**
 * The app's living background: a few soft glows (sky, violet, a touch of aqua) that drift and breathe slowly behind
 * everything, so the indigo never looks flat. Pure CSS: each glow is a radial gradient moved only with transform and
 * opacity, which the GPU composites without repainting, so it costs next to nothing. With reduced motion it stays
 * still. It fills its positioned parent and never takes clicks.
 */
export function LivingBackground() {
  return (
    <div aria-hidden="true" className="living-bg absolute inset-0 overflow-hidden pointer-events-none z-0">
      <span className="living-glow living-glow-1" />
      <span className="living-glow living-glow-2" />
      <span className="living-glow living-glow-3" />
      <span className="living-glow living-glow-4" />
    </div>
  )
}
