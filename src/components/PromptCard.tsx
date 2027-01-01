import type { RunProgress } from '~/lib/run-progress'

/** Copies text and reports honestly whether it worked. */
export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    const ta = document.createElement('textarea')
    const previous = document.activeElement
    try {
      ta.value = text
      ta.setAttribute('readonly', '')
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      return document.execCommand('copy')
    } catch {
      return false
    } finally {
      ta.remove()
      if (previous instanceof HTMLElement) previous.focus({ preventScroll: true })
    }
  }
}

/** What the page knows about the visit, in words. Silence is never read as a block. */
export function VisitStatus({ progress }: { progress: RunProgress }) {
  const { state, stopped } = progress
  if (state === 'waiting')
    return (
      <p className="inline-flex items-center gap-2 text-sm text-ink-300" data-visit-status="waiting">
        <span className="h-2 w-2 rounded-full bg-signal animate-pulse" /> Waiting for your agent to open the link. Paste the prompt into it to start.
      </p>
    )
  if (state === 'in_progress')
    return (
      <p className="inline-flex items-center gap-2 text-sm text-warn" data-visit-status="in_progress">
        <span className="h-2 w-2 rounded-full bg-warn" /> {progress.settling ? 'Task submitted. Waiting for the last readings.' : 'Visit in progress. Results update as they arrive.'}
      </p>
    )
  if (state === 'not_completed')
    return (
      <div className={`rounded-lg border px-3 py-2 text-sm ${stopped?.why === 'page_error' ? 'border-fail/30 bg-fail/10 text-fail' : 'border-ink-700 bg-ink-900 text-ink-200'}`} data-visit-status="not_completed" data-run-stop={stopped?.why}>
        <p className="font-medium">{stopped?.text ?? 'The visit stopped before the task was finished.'}</p>
        <p className="mt-0.5 text-ink-400">{stopped?.action ?? 'Run it again.'} Everything observed up to that point is recorded.</p>
      </div>
    )
  return (
    <p className={`text-sm ${progress.completionKind === 'fallback' ? 'text-warn' : 'text-ink-200'}`} data-visit-status="completed">
      {progress.completionNote}
    </p>
  )
}
