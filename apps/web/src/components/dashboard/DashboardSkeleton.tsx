import { Skeleton, SkeletonBlock, SkeletonHero } from '@/components/ui/Skeleton'

/** Loading skeleton of Inicio, with the shape of the real one: greeting, the week, the free-money card and the period line. */
export function DashboardSkeleton() {
  return (
    <div className="mx-auto max-w-[1180px] space-y-4 fade-in" role="status" aria-label="Cargando resumen">
      <div className="space-y-2">
        <Skeleton className="h-3 w-40" />
        <Skeleton className="h-8 w-72 max-w-full" />
      </div>
      <div className="grid grid-cols-4 gap-2 sm:grid-cols-7">
        {Array.from({ length: 7 }).map((_, i) => <Skeleton key={i} className={i > 3 ? 'h-[72px] rounded-2xl max-sm:hidden' : 'h-[72px] rounded-2xl'} />)}
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
        <div className="grid grid-cols-1 gap-4 lg:col-span-8 xl:grid-cols-2">
          <SkeletonHero className="xl:col-span-2">
            <div className="skeleton mt-4 h-16 w-full rounded-2xl" />
            <div className="skeleton h-3 w-full rounded-full" />
          </SkeletonHero>
          <SkeletonBlock lines={3} />
          <SkeletonBlock lines={1} />
          <SkeletonBlock lines={2} className="xl:col-span-2" />
        </div>
        <div className="space-y-3 rounded-3xl border border-line bg-s1 p-4 shadow-[var(--shadow-card)] lg:col-span-4" aria-hidden="true">
          <Skeleton className="h-4 w-44" />
          <Skeleton className="h-3 w-56" />
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="flex items-center gap-3">
              <Skeleton className="h-8 w-9" />
              <Skeleton className="h-3.5 w-3.5 rounded-full" />
              <Skeleton className="h-6 w-14 rounded-full" />
              <Skeleton className="ml-auto h-3 w-16" />
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
