import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '@/hooks/useAuth'
import { getHouseholdIds, getHouseholds } from '@/lib/firestore'
import { subscribeCrossReviews } from '@/lib/fixedRecipient'
import type { CrossFixedRef } from '@/shared'

/** A fixed expense someone paid me by crossing it with what I owe them in a group, that I haven't looked at yet. */
export interface PendingCross {
  id: string
  householdId: string
  householdName: string
  amount: number
  date: Date
  crossFixed: CrossFixedRef
}

/**
 * The crossings on my debts waiting for my look, live: as soon as someone crosses one it is here (and in the pending
 * count), and it leaves when I say it's fine or disagree (which undoes it).
 */
export function usePendingCrosses() {
  const { user, profile } = useAuth()
  const ids = getHouseholdIds(profile as any)
  const idsKey = JSON.stringify(ids)
  const [rows, setRows] = useState<any[]>([])
  const [names, setNames] = useState<Record<string, string>>({})

  useEffect(() => {
    if (!user || ids.length === 0) { setRows([]); return }
    return subscribeCrossReviews(ids, user.uid, setRows)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, idsKey])

  useEffect(() => {
    if (ids.length === 0) return
    let live = true
    getHouseholds(ids).then((hhs) => { if (live) setNames(Object.fromEntries((hhs as any[]).map((h) => [h.id, (h.name as string) ?? 'Grupo']))) }).catch(() => {})
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [idsKey])

  const crosses = useMemo<PendingCross[]>(() => rows
    .filter((r) => r.crossFixed && r.tipo === 'Abono')
    .map((r) => ({
      id: r.id as string, householdId: r.householdId as string, householdName: names[r.householdId as string] ?? 'Grupo',
      amount: Number(r.amount) || 0, date: r.date as Date, crossFixed: r.crossFixed as CrossFixedRef,
    }))
    .sort((a, b) => b.date.getTime() - a.date.getTime()), [rows, names])

  return { crosses }
}
