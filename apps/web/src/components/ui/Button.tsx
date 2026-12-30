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
          'inline-flex items-center justify-center gap-2 font-medium transition-all focus:outline-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-acc disabled:opacity-50 disabled:cursor-not-allowed interactive-press rounded-full',
          {
            'bg-acc text-on font-semibold hover:brightness-110 shadow-[0_8px_20px_-10px_rgb(124_58_237/0.9)] border border-transparent': variant === 'primary',
            'bg-s2 text-t1 border border-line hover:bg-s3 hover:border-acc/40': variant === 'secondary',
            'text-t2 hover:bg-white/[0.07] hover:text-t1 border border-transparent': variant === 'ghost',
            'bg-hot text-on font-semibold hover:brightness-110 border border-transparent': variant === 'danger',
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
