import { type HTMLAttributes } from 'react'
import { clsx } from 'clsx'

export interface CardProps extends HTMLAttributes<HTMLDivElement> {
  notched?: boolean
}

export function Card({ className, children, notched = false, ...props }: CardProps) {
  return (
    <div
      className={clsx(
        'glass-card border border-white/[0.14] p-5 sm:p-6 transition-all',
        notched ? 'notch' : 'rounded-2xl',
        className
      )}
      {...props}
    >
      {children}
    </div>
  )
}
