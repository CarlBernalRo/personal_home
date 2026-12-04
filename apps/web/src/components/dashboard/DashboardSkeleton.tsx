import { clsx } from 'clsx'
import { FRAMED_PANE } from '@/components/ui/CurvedScrollContainer'
import { Skeleton, SkeletonBlock } from '@/components/ui/Skeleton'
import { useLayoutStore } from '@/store/layout'

/** Loading skeleton of the home, with the shape of the real one: side panel, tabs and the first view. */
export function DashboardSkeleton() {
  const leftCollapsed = useLayoutStore((s) => s.leftCollapsed)
  return (
    <div className="flex flex-col lg:flex-row gap-4 fade-in min-w-0 lg:h-full lg:min-h-0" aria-busy="true" aria-label="Cargando resumen">
      <div className={clsx('lg:w-[370px] xl:w-[400px] lg:flex-shrink-0 lg:overflow-hidden space-y-4 p-4', FRAMED_PANE, leftCollapsed && 'lg:hidden')}>
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-9 w-3/4" />
        <Skeleton className="h-10 w-1/2" />
        <Skeleton className="h-2 w-full" />
        <SkeletonBlock lines={4} />
        <SkeletonBlock lines={2} />
        <SkeletonBlock lines={2} />
      </div>
      <div className={clsx('min-w-0 lg:flex-1 lg:overflow-hidden space-y-4 p-3 lg:p-4', FRAMED_PANE)}>
        <div className="grid grid-cols-3 gap-1">
          {[0, 1, 2].map((i) => <Skeleton key={i} className="h-14" />)}
        </div>
        <div className="grid grid-cols-2 gap-3">
          <SkeletonBlock lines={0} figure />
          <SkeletonBlock lines={0} figure />
        </div>
        <Skeleton className="h-64 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    </div>
  )
}
