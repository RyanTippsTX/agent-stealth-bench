import { useRef, useState } from 'react'
import type { RunState } from '~/lib/run-progress'

/** Copies text and reports honestly whether it worked. */
async function copyText(text: string): Promise<boolean> {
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
        No visit recorded. If you already pasted the prompt, your AI may not have opened the link yet, or it may not be able to browse.
      </p>
    )
  if (state === 'in_progress')
    return (
      <p className="inline-flex items-center gap-2 text-sm text-warn" data-visit-status="in_progress">
        <span className="h-2 w-2 rounded-full bg-warn animate-pulse" /> Visit in progress. Results update below as they arrive.
      </p>
    )
  if (state === 'not_completed')
    return (
      <p className="text-sm text-ink-300" data-visit-status="not_completed">
        The visit stopped before the task was finished. Everything observed up to that point is below.
      </p>
    )
  return (
    <p className="text-sm text-pass" data-visit-status="completed">
      ✓ Task completed. Results are below.
    </p>
  )
}

/**
 * The prompt for one run. Copying never counts as a visit; only the test page records visits.
 * If the clipboard is blocked, the text is selected so it can be copied by hand.
 */
export function PromptCard({ prompt, state, live, ready }: { prompt: string; state: RunState; live: boolean; ready: boolean }) {
  const [copy, setCopy] = useState<'idle' | 'copied' | 'failed'>('idle')
  const areaRef = useRef<HTMLTextAreaElement>(null)
  const rows = Math.min(6, Math.max(3, Math.ceil(prompt.length / 70)))
  return (
    <section className={`card p-5 sm:p-6 ${ready ? 'border-signal/40' : ''}`} data-prompt-card>
      {ready ? (
        <>
          <h2 className="font-display text-xl font-semibold">Your test is ready</h2>
          <p className="mt-1 text-sm text-ink-300">Copy this prompt and paste it into your AI.</p>
        </>
      ) : (
        <h2 className="font-display font-semibold">Prompt given to your AI</h2>
      )}
      <textarea
        ref={areaRef}
        readOnly
        data-prompt-text
        aria-label="Prompt"
        rows={rows}
        value={prompt}
        onFocus={(e) => e.currentTarget.select()}
        className="mt-3 w-full resize-none rounded-lg border border-ink-700 bg-ink-950 p-3 font-mono text-sm leading-relaxed text-ink-200"
      />
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button
          type="button"
          className={ready ? 'btn-primary' : 'btn-ghost py-1.5'}
          data-copy-prompt
          onClick={async () => {
            const ok = await copyText(prompt)
            setCopy(ok ? 'copied' : 'failed')
            if (ok) setTimeout(() => setCopy('idle'), 2000)
            else {
              areaRef.current?.focus()
              areaRef.current?.select()
            }
          }}
        >
          {copy === 'copied' ? '✓ Copied' : 'Copy prompt'}
        </button>
        {copy === 'failed' && (
          <span className="text-sm text-warn" role="alert" data-copy-failed>
            Couldn't copy automatically. The text is selected: press Ctrl+C (⌘C on a Mac) or copy it from the box.
          </span>
        )}
        {ready && <VisitStatus state={state} live={live} />}
      </div>
    </section>
  )
}
