import { useRouter } from '@tanstack/react-router'
import { useCallback } from 'react'

/**
 * Reloads the page's data. The promise resolves once the new data is on screen, so anything shown in the
 * meantime (a pending row, a dropped row's new place) can be taken away then. The current page stays up
 * while it loads.
 *
 * `sync` is what makes it wait: a plain `router.invalidate()` resolves at once and loads in the background.
 * Use this for every reload, timed ones too: a reload that overtakes another also takes over its promise,
 * so a plain one would end the other's wait early.
 */
export function useReload() {
  const router = useRouter()
  return useCallback(() => router.invalidate({ sync: true }), [router])
}
