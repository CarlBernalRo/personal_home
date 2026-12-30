import type React from 'react'
import { clsx } from 'clsx'

interface SkeletonProps {
  className?: string
}

export function Skeleton({ className }: SkeletonProps) {
  return (
    <div className={clsx('skeleton rounded-xl', className)} />
  )
}

export function SkeletonCard() {
  return (
    <div className="space-y-3 rounded-3xl border border-line bg-s1 p-4 shadow-[var(--shadow-card)]">
      <Skeleton className="h-4 w-2/3" />
      <Skeleton className="h-3 w-1/2" />
      <Skeleton className="h-6 w-1/3" />
    </div>
  )
}

export function SkeletonList({ count = 3 }: { count?: number }) {
  return (
    <div className="space-y-2">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 rounded-2xl border border-line bg-s1 p-4 shadow-[var(--shadow-card)]">
          <Skeleton className="w-10 h-10 rounded-2xl flex-shrink-0" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3.5 w-3/4" />
            <Skeleton className="h-3 w-1/2" />
          </div>
          <Skeleton className="h-4 w-20 flex-shrink-0" />
        </div>
      ))}
    </div>
  )
}

/** A card still loading: a title, optionally a big figure, and some rows. */
export function SkeletonBlock({ lines = 3, figure = false, className }: { lines?: number; figure?: boolean; className?: string }) {
  return (
    <div className={clsx('space-y-3 rounded-3xl border border-line bg-s1 p-4 shadow-[var(--shadow-card)] sm:p-5', className)} aria-hidden="true">
      <Skeleton className="h-3 w-1/3" />
      {figure && <Skeleton className="h-8 w-2/3" />}
      {Array.from({ length: lines }).map((_, i) => (
        <div key={i} className="flex items-center justify-between gap-4">
          <Skeleton className="h-3 w-1/2" />
          <Skeleton className="h-3 w-16" />
        </div>
      ))}
    </div>
  )
}

/** Small rows for popovers and sheets. */
export function SkeletonRows({ count = 3 }: { count?: number }) {
  return (
    <div className="space-y-2 py-2" role="status" aria-label="Cargando">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex items-center gap-3 rounded-xl border border-line p-3">
          <Skeleton className="h-8 w-8 flex-shrink-0 rounded-lg" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3 w-3/4" />
            <Skeleton className="h-2.5 w-1/2" />
          </div>
        </div>
      ))}
    </div>
  )
}

/** A row of figure tiles, like the totals strip of Mi dinero or the KPI row. */
export function SkeletonTiles({ count = 4, className }: { count?: number; className?: string }) {
  return (
    <div className={clsx('grid gap-3', className)} aria-hidden="true">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="space-y-3 rounded-3xl border border-line bg-s1 p-4 shadow-[var(--shadow-card)]">
          <Skeleton className="h-3 w-1/2" />
          <Skeleton className="h-6 w-3/4" />
        </div>
      ))}
    </div>
  )
}

/** The big gradient card of a view (Inicio's free money, Finanzas' wallet, Compartidas' face to face), still loading. */
export function SkeletonHero({ className, children }: { className?: string; children?: React.ReactNode }) {
  return (
    <div className={clsx('relative overflow-hidden rounded-3xl p-5 opacity-60 sm:p-6', className)} style={{ background: 'var(--grad-hero)' }} aria-hidden="true">
      <div className="space-y-3 [&_.skeleton]:bg-on/20">
        <div className="skeleton h-3 w-40 rounded-xl" />
        <div className="skeleton h-10 w-56 rounded-xl" />
        <div className="skeleton h-3 w-64 max-w-full rounded-xl" />
        {children}
      </div>
    </div>
  )
}

/** A month grid still loading: weekday heads and 5 weeks of day cells. */
export function SkeletonCalendar() {
  return (
    <div className="space-y-2" aria-hidden="true">
      <div className="grid grid-cols-2 gap-2"><Skeleton className="h-9 rounded-2xl" /><Skeleton className="h-9 rounded-2xl" /></div>
      <div className="grid grid-cols-7 gap-1.5">
        {Array.from({ length: 35 }).map((_, i) => <Skeleton key={i} className="aspect-square rounded-xl sm:aspect-auto sm:h-16" />)}
      </div>
    </div>
  )
}

/** A day of a timeline list: the date badge and two cards. */
export function SkeletonDays({ count = 3 }: { count?: number }) {
  return (
    <div className="space-y-5" aria-hidden="true">
      {Array.from({ length: count }).map((_, i) => (
        <div key={i} className="flex gap-3">
          <Skeleton className="h-16 w-12 flex-shrink-0 rounded-2xl" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-3 w-40" />
            {[0, 1].map((j) => (
              <div key={j} className="flex items-center gap-3 rounded-2xl border border-line bg-s1 p-3">
                <Skeleton className="h-9 w-9 flex-shrink-0 rounded-xl" />
                <div className="flex-1 space-y-2"><Skeleton className="h-3 w-2/3" /><Skeleton className="h-2.5 w-1/3" /></div>
                <Skeleton className="h-4 w-20" />
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}
