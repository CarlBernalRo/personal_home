/**
 * The app's mark (same drawing as /favicon.svg): a solid house with rising bars on a notched violet-to-magenta
 * tile. Solid shapes, so it stays readable at sidebar and tab sizes.
 */
import { useId } from 'react'

export function AppLogo({ className = 'w-8 h-8' }: { className?: string }) {
  // each logo needs its own gradient id: a hidden copy (the other bar) would otherwise blank this one
  const grad = `logo-${useId().replace(/:/g, '')}`
  return (
    <svg viewBox="0 0 64 64" className={className} role="img" aria-label="Gastos Hogar" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id={grad} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#7c3aed" />
          <stop offset="1" stopColor="#d61f69" />
        </linearGradient>
      </defs>
      <path d="M12 0H64V52L52 64H0V12Z" fill={`url(#${grad})`} />
      <path d="M32 11 55 30H48V53H16V30H9Z" fill="#1e1236" />
      <rect x="22" y="40" width="6" height="8" rx="1.5" fill="#ffb020" />
      <rect x="29" y="34" width="6" height="14" rx="1.5" fill="#ffb020" />
      <rect x="36" y="28" width="6" height="20" rx="1.5" fill="#ffb020" />
    </svg>
  )
}
