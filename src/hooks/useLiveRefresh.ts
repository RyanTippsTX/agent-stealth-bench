import { useRouter } from '@tanstack/react-router'
import { useEffect } from 'react'

/** While `live`, reload the route's data every few seconds (only when the tab is visible). */
export function useLiveRefresh(live: boolean) {
  const router = useRouter()
  useEffect(() => {
    if (!live) return
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') router.invalidate()
    }, 6000)
    return () => clearInterval(id)
  }, [live, router])
}
