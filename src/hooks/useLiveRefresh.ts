import { useEffect } from 'react'
import { useReload } from './useReload'

/** While `live`, reload the route's data every few seconds (only when the tab is visible). */
export function useLiveRefresh(live: boolean) {
  const reload = useReload()
  useEffect(() => {
    if (!live) return
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') void reload()
    }, 6000)
    return () => clearInterval(id)
  }, [live, reload])
}
