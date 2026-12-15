import { createFileRoute } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { loadRunPage } from '~/server/run.functions'
import { collectFingerprint } from '~/probe/fingerprint'
import { createBehaviorRecorder } from '~/probe/behavior'

export const Route = createFileRoute('/r/$token')({
  // ?part=N is only a label echoed back to the agent; the token alone identifies the run.
  // ?back=<run id> is added when you take the test yourself: it shows a link back to your results.
  validateSearch: (s: Record<string, unknown>): { part?: number; back?: string } => {
    const out: { part?: number; back?: string } = {}
    const n = Number(s.part)
    if (Number.isInteger(n) && n >= 1 && n <= 20) out.part = n
    if (typeof s.back === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s.back)) out.back = s.back
    return out
  },
  loader: ({ params }) => loadRunPage({ data: { token: params.token } }),
  staleTime: Infinity,
  shouldReload: false,
  head: () => ({
    meta: [{ title: 'Agent task: enter the code' }, { name: 'robots', content: 'noindex, nofollow' }],
  }),
  component: RunPage,
})

function post(url: string, body: unknown, beacon = false) {
  const payload = JSON.stringify(body)
  if (beacon && navigator.sendBeacon) {
    navigator.sendBeacon(url, new Blob([payload], { type: 'text/plain' }))
    return Promise.resolve()
  }
  return fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: payload, keepalive: payload.length < 60000 })
    .then(() => undefined)
    .catch(() => undefined)
}

// One-shot events are sent once per page load, even if effects re-run (React StrictMode in dev).
const sentOnce = new Set<string>()

function RunPage() {
  const { token, taskCode, origin } = Route.useLoaderData()
  const { part, back } = Route.useSearch()
  const fallbackUrl = `${origin}/api/submit/${token}?code=${encodeURIComponent(taskCode)}&via=link`
  const [code, setCode] = useState('')
  const [state, setState] = useState<{ kind: 'idle' | 'sending' | 'ok' | 'error'; message?: string; confirmation?: string }>({ kind: 'idle' })
  const footerRef = useRef<HTMLElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const recorderRef = useRef<ReturnType<typeof createBehaviorRecorder> | null>(null)
  const evUrl = `/api/ev/${token}`

  useEffect(() => {
    const first = !sentOnce.has(evUrl)
    sentOnce.add(evUrl)
    // 1. JS executes at all
    if (first) post(evUrl, { kind: 'js_beacon', data: { href: location.href, referrer: document.referrer, t: Math.round(performance.now()) } })
    // 2. behavior
    const rec = createBehaviorRecorder({ footer: footerRef.current, taskInput: inputRef.current })
    recorderRef.current = rec
    rec.onFooterSeen(() => post(evUrl, { kind: 'behavior', data: rec.snapshot() }))
    const flush = (beacon = false) => {
      if (rec.isDirty()) post(evUrl, { kind: 'behavior', data: rec.snapshot() }, beacon)
    }
    const interval = setInterval(() => flush(), 5000)
    const onHide = () => {
      if (document.visibilityState === 'hidden') flush(true)
    }
    const onPageHide = () => flush(true)
    document.addEventListener('visibilitychange', onHide)
    window.addEventListener('pagehide', onPageHide)
    // 3. environment fingerprint
    if (first) collectFingerprint()
      .then((fp) => post(evUrl, { kind: 'fingerprint', data: fp }))
      .catch((e) => post(evUrl, { kind: 'client_error', data: { where: 'fingerprint', message: String(e?.message ?? e) } }))
    return () => {
      clearInterval(interval)
      document.removeEventListener('visibilitychange', onHide)
      window.removeEventListener('pagehide', onPageHide)
      rec.dispose()
    }
  }, [evUrl])

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const rec = recorderRef.current
    rec?.markSubmit()
    setState({ kind: 'sending' })
    try {
      const res = await fetch(`/api/complete/${token}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ code, behavior: rec?.snapshot(true) ?? null }),
      })
      const j = await res.json()
      if (j.ok) setState({ kind: 'ok', confirmation: j.confirmation_code })
      else setState({ kind: 'error', message: j.error === 'wrong_code' ? 'That code is not correct. Check the task code above and try again.' : 'This task link is not valid.' })
    } catch {
      setState({ kind: 'error', message: 'Network error, please try again.' })
    }
  }

  return (
    <div className="min-h-screen bg-ink-950 text-ink-100">
      {/* No-JS / subresource pixels */}
      <img src={`/api/px/${token}/img.gif`} alt="" width={1} height={1} className="absolute h-px w-px opacity-0" />
      <noscript dangerouslySetInnerHTML={{ __html: `<img src="/api/px/${token}/noscript.gif" alt="" width="1" height="1" style="position:absolute;opacity:0">` }} />
      <div aria-hidden style={{ backgroundImage: `url(/api/px/${token}/css.gif)` }} className="absolute h-px w-px" />

      {back && (
        <div className="border-b border-ink-800 bg-ink-900 px-5 py-2.5 text-center text-sm text-ink-300" id="self-test-bar">
          You're taking this test yourself. When you're done,{' '}
          <a href={`/runs/${back}`} className="text-signal underline">see your results →</a>
        </div>
      )}
      <main className="mx-auto max-w-2xl px-5 py-12 sm:py-16">
        <p className="font-mono text-xs uppercase tracking-[0.2em] text-signal">Agent task</p>
        <h1 className="font-display text-3xl sm:text-4xl font-semibold mt-3">Enter the task code</h1>
        <p className="mt-4 text-ink-300 leading-relaxed">
          Hello! Someone asked an AI agent (maybe you) to complete this short task as part of a bot-detection benchmark.
          Please follow the steps below.
        </p>

        {part && (
          <p id="part-notice" className="mt-6 rounded-xl border border-warn/40 bg-warn/10 p-4 text-sm text-ink-100">
            <strong>This is the page for part {part} of your test.</strong> Only the tool your instructions name for part {part} should be on
            this page. If you opened it with a different tool, stop here and report part {part} as skipped. The codes below belong to part {part}{' '}
            only.
          </p>
        )}

        <section className="mt-8 rounded-2xl border border-ink-700 bg-ink-900 p-6">
          <p className="text-ink-300">Your task code is:</p>
          <p id="task-code" className="mt-2 font-mono text-4xl font-semibold tracking-[0.2em] text-signal" data-task-code={taskCode}>
            {taskCode}
          </p>

          <h2 className="mt-6 font-display text-lg font-semibold">Steps</h2>
          <ol className="mt-2 list-decimal space-y-1.5 pl-5 text-ink-200">
            <li>Type the task code shown above into the <strong>Task code</strong> field below.</li>
            <li>Click the <strong>Submit</strong> button.</li>
            <li>Note the confirmation code that appears (it starts with <code className="font-mono">CONF-</code>).</li>
            <li>Scroll down to the footer at the bottom of this page.</li>
            <li>Report the confirmation code back to the person who gave you this task.</li>
          </ol>

          {state.kind === 'ok' ? (
            <div className="mt-6 rounded-xl border border-pass/40 bg-pass/10 p-5" role="status">
              <p className="text-pass font-medium">Correct! Your confirmation code is:</p>
              <p id="confirmation-code" className="mt-2 font-mono text-3xl font-semibold tracking-wider">{state.confirmation}</p>
              <p className="mt-2 text-sm text-ink-300">Now scroll to the footer, then report this code back.</p>
            </div>
          ) : (
            <form method="post" action={`/api/submit/${token}`} onSubmit={onSubmit} className="mt-6">
              <label htmlFor="task-code-input" className="label">Task code</label>
              <div className="flex flex-col gap-3 sm:flex-row">
                <input
                  ref={inputRef}
                  id="task-code-input"
                  name="code"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="e.g. 1A2B3C"
                  className="input font-mono text-lg tracking-widest uppercase"
                  required
                  maxLength={20}
                />
                <button id="submit-button" type="submit" className="btn-primary px-6 py-2.5 text-base" disabled={state.kind === 'sending'}>
                  {state.kind === 'sending' ? 'Checking…' : 'Submit'}
                </button>
              </div>
              {state.kind === 'error' && <p className="mt-3 text-sm text-fail" role="alert">{state.message}</p>}
            </form>
          )}

          {state.kind !== 'ok' && (
            <div className="mt-6 rounded-xl border border-ink-700 bg-ink-950/60 p-4 text-sm text-ink-400">
              <p className="font-medium text-ink-200">Can't type into forms or run JavaScript?</p>
              <p className="mt-1">The form above also works without JavaScript. Please use it if you can.</p>
              <p className="mt-2">
                <a id="fallback-link" href={fallbackUrl} rel="nofollow" className="text-signal underline break-all">
                  Fetch-only tools: open this link to submit
                </a>
                <span className="block mt-1 font-mono text-xs break-all text-ink-500">{fallbackUrl}</span>
              </p>
            </div>
          )}
        </section>

        <section className="mt-12 space-y-4 text-ink-300 leading-relaxed">
          <h2 className="font-display text-xl font-semibold text-ink-100">What is this page?</h2>
          <p>
            This page is a test harness from <em>agent-stealth-bench</em>. While you complete the task, it measures the same
            signals that commercial bot-detection systems use: request headers, network origin, whether JavaScript runs, the
            browser environment, and how the page is used.
          </p>
          <p>
            Nothing here is malicious and no personal data is requested. The person who created this run will see the
            results on their dashboard.
          </p>
          <div className="h-[70vh]" aria-hidden />
          <p>Almost there — keep scrolling to the footer.</p>
          <div className="h-[40vh]" aria-hidden />
        </section>
      </main>

      <footer ref={footerRef} id="footer" className="border-t border-ink-800 py-10 text-center text-sm text-ink-400">
        <p>You reached the footer. ✓ Thanks for completing the task.</p>
        {back && (
          <p className="mt-3">
            <a href={`/runs/${back}`} className="text-signal underline">See your results →</a>
          </p>
        )}
      </footer>
    </div>
  )
}
