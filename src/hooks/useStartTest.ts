import { useNavigate } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useRef, useState } from 'react'
import { runAgain, startTest } from '~/server/data.functions'
import type { TestPath } from '~/lib/suggestions'

export interface Draft {
  agent?: string | null
  tool?: string | null
  name?: string | null
}

/** The task page for a self test. A full page load on purpose: the server scores the document request itself. */
export function openSelfTest(token: string, runId: string) {
  window.location.assign(`/r/${token}?back=${runId}`)
}

/**
 * Starts tests and follows through: an AI test opens its page with the prompt, a self test opens
 * the task itself. One request at a time, so a double click can't create two runs.
 */
export function useStartTest() {
  const start = useServerFn(startTest)
  const again = useServerFn(runAgain)
  const navigate = useNavigate()
  const inFlight = useRef(false)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function guard(key: string, fn: () => Promise<void>) {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(key)
    setError(null)
    try {
      await fn()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong. Please try again.')
      inFlight.current = false
      setBusy(null)
    }
    // on success the page navigates away; keep the guard up until it does
  }

  async function follow(path: TestPath, runId: string, token: string) {
    if (path === 'myself') openSelfTest(token, runId)
    else await navigate({ to: '/runs/$runId', params: { runId } })
    inFlight.current = false
    setBusy(null)
  }

  return {
    busy,
    error,
    /** a new setup and its first run */
    start: (path: TestPath, draft: Draft = {}) =>
      guard(path, async () => {
        const res = await start({ data: { path, ...draft } })
        await follow(path, res.runId, res.token)
      }),
    /** another run of an existing setup */
    runAgain: (subjectId: string, path: TestPath) =>
      guard(subjectId, async () => {
        const res = await again({ data: { subjectId } })
        await follow(path, res.runId, res.token)
      }),
  }
}
