/**
 * How long a page keeps checking for a waiting run's first visit. It is a limit on polling and nothing
 * else: a waiting run never expires, and a visit at any time starts it.
 *
 * A page checks for a waiting run while any of these is recent:
 *  - the run was created (an hour),
 *  - its prompt was copied in this browser, from the matrix, the run page or the dashboard (an hour),
 *  - this page was opened (fifteen minutes), so coming back to an old run picks a visit up.
 * A run in progress is always checked: that state ends five minutes after the agent's last event.
 */
import { useEffect, useState } from 'react'
import type { RunState } from './run-progress'

export const WATCH_MS = 60 * 60 * 1000
export const RETURN_MS = 15 * 60 * 1000
const KEY = 'asb:copied:'
const EVENT = 'asb-copied'

/** Remember that this run's prompt was just copied, and tell the pages watching. */
export function noteCopied(runId: string) {
  try {
    localStorage.setItem(KEY + runId, String(Date.now()))
  } catch {}
  window.dispatchEvent(new Event(EVENT))
}

function copiedAt(runId: string): number {
  try {
    return Number(localStorage.getItem(KEY + runId)) || 0
  } catch {
    return 0
  }
}

/** Whether a page should keep checking for this run. Copies are read only after hydration, so the server render agrees. */
export function useWatching() {
  const [openedAt] = useState(() => Date.now())
  const [mounted, setMounted] = useState(false)
  const [, bump] = useState(0)
  useEffect(() => {
    setMounted(true)
    const again = () => bump((n) => n + 1)
    window.addEventListener(EVENT, again)
    window.addEventListener('storage', again)
    return () => {
      window.removeEventListener(EVENT, again)
      window.removeEventListener('storage', again)
    }
  }, [])
  return (run: { id: string; created_at: string; state: RunState }, now = Date.now()) => {
    if (run.state === 'in_progress') return true
    if (run.state !== 'waiting') return false
    return now - Date.parse(run.created_at) < WATCH_MS || now - openedAt < RETURN_MS || (mounted && now - copiedAt(run.id) < WATCH_MS)
  }
}
