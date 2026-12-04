import { type ButtonHTMLAttributes, forwardRef } from 'react'
import { clsx } from 'clsx'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger'
  size?: 'sm' | 'md' | 'lg'
  notched?: boolean
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = 'primary', size = 'md', notched = false, className, children, ...props }, ref) => {
    return (
      <button
        ref={ref}
        className={clsx(
          'inline-flex items-center justify-center gap-2 font-medium transition-all focus:outline-none disabled:opacity-50 disabled:cursor-not-allowed interactive-press rounded-xl',
          {
            'bg-sky-500 text-white font-semibold hover:bg-sky-400 hover:shadow-[0_0_20px_rgba(14,165,233,0.45)] border border-sky-300/40': variant === 'primary',
            'bg-[#1f2445] text-[#f8fafc] border border-white/10 hover:bg-[#282e57] hover:border-sky-400/40 hover:text-white': variant === 'secondary',
            'text-[#94a3b8] hover:bg-white/[0.08] hover:text-white border border-transparent hover:border-white/15': variant === 'ghost',
            'bg-rose-500 text-white hover:bg-rose-400 hover:shadow-[0_0_18px_rgba(244,63,94,0.4)] border border-rose-300/40': variant === 'danger',
          },
          {
            'px-3 py-1.5 text-sm': size === 'sm',
            'px-4 py-2 text-sm':   size === 'md',
            'px-6 py-3 text-base': size === 'lg',
          },
          className,
        )}
        {...props}
      >
        {children}
      </button>
    )
  },
)
Button.displayName = 'Button'
