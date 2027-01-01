import { Link, useNavigate } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { CreatorCookieError, useCreateRun } from '~/hooks/useNewRun'
import { noteCopied } from '~/lib/watch'
import { copyText } from './PromptCard'

declare module '@tanstack/react-router' {
  interface HistoryState {
    asbPrompt?: 'copied' | 'manual'
  }
}

/** Safari needs the clipboard write to start in the click handler, before the network round trip. */
async function copyNewPrompt(run: Promise<{ prompt: string }>) {
  if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
    const mime = 'text/plain'
    const text = run.then(({ prompt }) => new Blob([prompt], { type: mime }))
    // Some browsers reject the item synchronously without ever consuming its promise.
    void text.catch(() => {})
    try {
      await navigator.clipboard.write([new ClipboardItem({ [mime]: text })])
      return true
    } catch {
      // A plain text write and the document fallback still work in some embedded browsers.
    }
  }
  return copyText((await run).prompt)
}

export function StartRun({ mode = 'both' }: { mode?: 'both' | 'human' | 'agent' }) {
  const create = useCreateRun()
  const navigate = useNavigate()
  const inFlight = useRef(false)
  const [busy, setBusy] = useState<'human' | 'agent' | null>(null)
  const [error, setError] = useState<CreatorCookieError | 'failed' | null>(null)
  async function start(kind: 'human' | 'agent') {
    if (inFlight.current) return
    inFlight.current = true
    setBusy(kind)
    setError(null)
    try {
      const request = create(kind === 'human' ? 'My browser' : undefined)
      if (kind === 'human') {
        const { runId, path } = await request
        try {
          sessionStorage.setItem('asb:baseline', JSON.stringify({ runId, path }))
        } catch {
          // The cookie still gives access via the dashboard if tab storage is disabled.
        }
        // This must be a document navigation. The task measures the actual HTTP request.
        window.location.assign(path)
        return
      }
      const [{ runId }, copied] = await Promise.all([request, copyNewPrompt(request)])
      if (copied) noteCopied(runId)
      await navigate({ to: '/runs/$runId', params: { runId }, state: { asbPrompt: copied ? 'copied' : 'manual' } })
    } catch (e) {
      setError(e instanceof CreatorCookieError ? e : 'failed')
    } finally {
      inFlight.current = false
      setBusy(null)
    }
  }
  return (
    <div>
      <div className="flex flex-wrap items-center gap-3">
        {mode !== 'human' && (
          <button type="button" data-cta="test-my-ai" className="btn-primary px-5 py-3 text-base" disabled={!!busy} onClick={() => void start('agent')}>
            <svg aria-hidden fill="none" viewBox="0 0 20 20" className="size-5" stroke="currentColor" strokeWidth="1.5">
              <rect x="7" y="7" width="10" height="11" rx="2" /><path d="M4.5 13H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v.5" />
            </svg>
            {busy === 'agent' ? 'Creating prompt…' : 'Copy prompt for my agent'}
          </button>
        )}
        {mode !== 'agent' && (
          <button type="button" data-cta="try-myself" className={`btn-ghost ${mode === 'both' ? 'px-5 py-3 text-base' : ''}`} disabled={!!busy} onClick={() => void start('human')}>
            {busy === 'human' ? 'Opening task…' : 'Try it myself'} <span aria-hidden>→</span>
          </button>
        )}
      </div>
      {error instanceof CreatorCookieError && <p role="alert" className="mt-3 text-sm text-fail">{error.message}</p>}
      {error === 'failed' && <p role="alert" className="mt-3 text-sm text-fail">Couldn’t open the run. Check <Link className="underline" to="/dashboard">your dashboard</Link> before trying again.</p>}
      {mode === 'both' && (
        <p className="mt-3 max-w-lg text-xs leading-relaxed text-ink-300">
          Each button creates a separate run. We store IP, browser and interaction data on the server. A cookie in this browser gives you access.{' '}
          <Link className="underline decoration-ink-500 underline-offset-2 hover:text-signal" to="/privacy">Privacy &amp; deletion</Link>
        </p>
      )}
    </div>
  )
}
