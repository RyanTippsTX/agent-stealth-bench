import type { RunState } from '~/lib/run-progress'

/** Copies text and reports honestly whether it worked. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    try {
      const ta = document.createElement('textarea')
      ta.value = text
      ta.setAttribute('readonly', '')
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      const ok = document.execCommand('copy')
      ta.remove()
      return ok
    } catch {
      return false
    }
  }
}

/** What the page knows about the visit, in words. Silence is never read as a block. */
export function VisitStatus({ state, live }: { state: RunState; live: boolean }) {
  if (state === 'waiting')
    return live ? (
      <p className="inline-flex items-center gap-2 text-sm text-ink-300" data-visit-status="waiting">
        <span className="h-2 w-2 rounded-full bg-signal animate-pulse" /> Waiting for a visit…
      </p>
    ) : (
      <p className="text-sm text-ink-400" data-visit-status="no_visit">
        No visit recorded. If you already pasted the prompt, your agent may not have opened the link yet, or it may not be able to browse.
      </p>
    )
  if (state === 'in_progress')
    return (
      <p className="inline-flex items-center gap-2 text-sm text-warn" data-visit-status="in_progress">
        <span className="h-2 w-2 rounded-full bg-warn animate-pulse" /> Visit in progress. Results update as they arrive.
      </p>
    )
  if (state === 'not_completed')
    return (
      <p className="text-sm text-ink-300" data-visit-status="not_completed">
        The visit stopped before the task was finished. Everything observed up to that point is recorded.
      </p>
    )
  return (
    <p className="text-sm text-pass" data-visit-status="completed">
      ✓ Task completed.
    </p>
  )
}

