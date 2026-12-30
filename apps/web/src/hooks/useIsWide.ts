import { useEffect, useState } from 'react'

/** True from the `lg` breakpoint up: where Mi dinero shows the list and the calendar side by side. */
export function useIsWide(): boolean {
  const query = '(min-width: 1024px)'
  const [wide, setWide] = useState(() => (typeof window === 'undefined' ? true : window.matchMedia(query).matches))
  useEffect(() => {
    const mq = window.matchMedia(query)
    const update = () => setWide(mq.matches)
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])
  return wide
}
