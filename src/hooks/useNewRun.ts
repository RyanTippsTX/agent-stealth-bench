import { useServerFn } from '@tanstack/react-start'
import { useRef, useState } from 'react'
import { createRun } from '~/server/data.functions'
import { useReload } from './useReload'

/**
 * Creates a run in place (no navigation) and reloads the results so its row appears. Returns the new
 * run's id, or null on failure (the error is in `error`). One request at a time, so a double Enter
 * can't create two runs.
 */
export function useNewRun() {
  const create = useServerFn(createRun)
  const reload = useReload()
  const inFlight = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function add(title?: string): Promise<string | null> {
    if (inFlight.current) return null
    inFlight.current = true
    setBusy(true)
    setError(null)
    try {
      const { runId } = await create({ data: { title: title ?? null } })
      await reload()
      return runId
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.')
      return null
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  return { add, busy, error }
}
