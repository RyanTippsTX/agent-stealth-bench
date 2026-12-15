import { useNavigate, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useRef, useState } from 'react'
import { createRun } from '~/server/data.functions'

/**
 * Every "new run" entry point: creates the run first, then opens the dashboard with that run's
 * modal (title, URL, prompt). One request at a time, so a double click can't create two runs.
 */
export function useNewRun() {
  const create = useServerFn(createRun)
  const navigate = useNavigate()
  const router = useRouter()
  const inFlight = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function start() {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError(null)
    try {
      const { runId } = await create()
      await navigate({ to: '/dashboard', search: { run: runId, new: true } })
      // already on the dashboard, a search change alone doesn't reload its runs
      await router.invalidate()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.')
    } finally {
      inFlight.current = false
      setBusy(false)
    }
  }

  return { start, busy, error }
}
