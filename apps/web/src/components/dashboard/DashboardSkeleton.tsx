import { Skeleton, SkeletonHero } from '@/components/ui/Skeleton'

const CARD = 'rounded-3xl border border-line bg-s1 p-4 shadow-[var(--shadow-card)] sm:p-5'

/**
 * Loading skeleton of Inicio, with the shape of the real one: greeting beside the week, then three columns that fill
 * the screen (salary and accounts · payments and shared · the period line).
 */
export function DashboardSkeleton() {
  return (
    <div className="flex flex-col gap-4 fade-in lg:h-full lg:min-h-0" role="status" aria-label="Cargando resumen">
      <div className="flex flex-shrink-0 flex-col gap-3 xl:flex-row xl:items-center xl:gap-6">
        <div className="flex-shrink-0 space-y-2">
          <Skeleton className="h-3 w-40" />
          <Skeleton className="h-8 w-80 max-w-full" />
          <Skeleton className="h-3 w-36" />
        </div>
        <div className="grid min-w-0 grid-cols-4 gap-2 sm:grid-cols-7 xl:flex-1">
          {/* today is the gradient tile, as in the real strip */}
          <div className="h-[72px] rounded-2xl opacity-60" style={{ background: 'var(--grad-hero)' }} />
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className={i > 2 ? 'h-[72px] rounded-2xl max-sm:hidden' : 'h-[72px] rounded-2xl'} />
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:min-h-0 lg:flex-1 lg:grid-cols-12" aria-hidden="true">
        {/* salary card and accounts */}
        <div className="flex flex-col gap-4 lg:col-span-7 lg:min-h-0 xl:col-span-5">
          <SkeletonHero className="lg:flex-1">
            <div className="skeleton mt-6 h-16 w-full rounded-2xl" />
            <div className="mt-6 space-y-2 rounded-2xl bg-s1/90 p-3">
              <Skeleton className="h-3 w-full rounded-full" />
              <div className="grid grid-cols-2 gap-2"><Skeleton className="h-3" /><Skeleton className="h-3" /></div>
            </div>
          </SkeletonHero>
          <div className={CARD}>
            <Skeleton className="h-4 w-28" />
            <Skeleton className="mt-2 h-3 w-36" />
            <div className="mt-3 flex gap-3">
              <Skeleton className="h-[118px] min-w-[160px] flex-1 rounded-2xl" />
              <Skeleton className="h-[118px] min-w-[160px] flex-1 rounded-2xl" />
            </div>
          </div>
        </div>

        {/* payments coming and who owes whom */}
        <div className="flex flex-col gap-4 lg:col-span-5 lg:min-h-0 xl:col-span-4">
          <div className={`${CARD} space-y-2 lg:min-h-0 lg:flex-1 lg:overflow-hidden`}>
            <div className="flex justify-between"><Skeleton className="h-4 w-40" /><Skeleton className="h-3 w-16" /></div>
            <Skeleton className="h-3 w-28" />
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3 rounded-2xl border border-line bg-s2 p-2.5">
                <Skeleton className="h-11 w-11 flex-shrink-0 rounded-xl" />
                <div className="flex-1 space-y-2"><Skeleton className="h-3 w-2/3" /><Skeleton className="h-2.5 w-1/3" /></div>
                <Skeleton className="h-4 w-20" />
              </div>
            ))}
          </div>
          <div className={`${CARD} space-y-3`}>
            <Skeleton className="h-4 w-44" />
            <div className="flex items-center gap-3 rounded-2xl bg-s2 p-2.5">
              <Skeleton className="h-10 w-10 rounded-full" />
              <div className="flex-1 space-y-2"><Skeleton className="h-3 w-20" /><Skeleton className="h-2.5 w-28" /></div>
            </div>
          </div>
        </div>

        {/* the period line */}
        <div className={`${CARD} flex flex-col gap-3 lg:col-span-12 lg:min-h-0 xl:col-span-3`}>
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-3 w-52 max-w-full" />
          <div className="relative flex-1 space-y-5 pt-2">
            <span className="absolute bottom-0 left-[46px] top-2 w-0.5 rounded-full bg-line" />
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3">
                <Skeleton className="h-8 w-8" />
                <Skeleton className="relative h-3.5 w-3.5 rounded-full" />
                <Skeleton className="h-6 w-14 rounded-full" />
                <Skeleton className="ml-auto h-3 w-16" />
              </div>
            ))}
          </div>
          <div className="space-y-2 border-t border-line pt-3">
            {[0, 1, 2].map((i) => <Skeleton key={i} className="h-9 rounded-2xl" />)}
          </div>
        </div>
      </div>
    </div>
  )
}
