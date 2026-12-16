import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { getDashboard, type DashboardRun } from '~/server/data.functions'
import { SiteHeader } from '~/components/SiteHeader'
import { Matrix } from '~/components/Matrix'
import { copyText } from '~/components/PromptCard'
import { RunStatusBadge } from '~/components/Status'
import { useNewRun } from '~/hooks/useNewRun'
import { isLive } from '~/lib/run-progress'
import { SIGNALS } from '~/lib/signals'
import { TITLE_MAX } from '~/lib/types'

export const Route = createFileRoute('/_app/dashboard')({
  loader: () => getDashboard(),
  head: () => ({ meta: [{ title: 'Dashboard — Agent Stealth Bench' }] }),
  component: Dashboard,
})

function Dashboard() {
  const data = Route.useLoaderData()
  const router = useRouter()
  const { add, busy, error } = useNewRun()

  // Rows created in the last few seconds get a highlight so they're easy to spot.
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set())
  async function addRun(title?: string) {
    const id = await add(title)
    if (id) {
      setFresh((f) => new Set(f).add(id))
      setTimeout(() => setFresh((f) => new Set([...f].filter((x) => x !== id))), 2500)
    }
    return id
  }

  // Live updates while any run is in flight (or was just created and is waiting for its first visit).
  const inFlight = data.runs.some((r) => isLive(r.analysis.progress.state, r.created_at))
  useEffect(() => {
    if (!inFlight) return
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') router.invalidate()
    }, 6000)
    return () => clearInterval(id)
  }, [inFlight, router])

  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-10">
        <div className="space-y-6">
          <h1 className="font-display text-3xl font-semibold tracking-tight">Dashboard</h1>
          <StartCard runs={data.runs} onAdd={addRun} busy={busy} error={error} />
        </div>

        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-xl font-semibold">Detection matrix</h2>
            {inFlight && (
              <span className="inline-flex items-center gap-2 text-xs text-ink-400">
                <span className="h-2 w-2 animate-pulse rounded-full bg-signal" />
                Updates live for runs in progress
              </span>
            )}
          </div>
          {data.runs.length ? (
            <Matrix runs={data.runs} fresh={fresh} onAdd={addRun} adding={busy} />
          ) : (
            <div className="rounded-2xl border border-dashed border-ink-600 px-6 py-12 text-center" data-empty-runs>
              <p className="font-medium text-ink-200">No runs yet</p>
              <p className="mx-auto mt-1 max-w-md text-sm text-ink-500">
                Test an agent above. Each run shows up here, scored on {SIGNALS.length} signals that websites use to tell bots from people.
              </p>
            </div>
          )}
        </section>
      </main>
    </div>
  )
}

/**
 * Experiment A: a step-by-step card for testing an agent. 1) name the run and create it, 2) copy its
 * prompt, 3) paste it into the agent and watch. The card keeps its size through every state; the run it
 * just made is followed until the user starts another.
 */
function StartCard({
  runs,
  onAdd,
  busy,
  error,
}: {
  runs: DashboardRun[]
  onAdd: (title?: string) => Promise<string | null>
  busy: boolean
  error: string | null
}) {
  const [title, setTitle] = useState('')
  const [currentId, setCurrentId] = useState<string | null>(null)
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle')
  const inputRef = useRef<HTMLInputElement>(null)
  const current = currentId ? runs.find((r) => r.id === currentId) ?? null : null
  const state = current?.analysis.progress.state
  const step = !current ? 1 : copied === 'idle' && state === 'waiting' ? 2 : 3

  const reset = () => {
    setCurrentId(null)
    setTitle('')
    setCopied('idle')
    requestAnimationFrame(() => inputRef.current?.focus())
  }

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-xl font-semibold">Test an agent</h2>
        <button
          type="button"
          className={`text-sm text-signal hover:underline ${current ? '' : 'invisible'}`}
          onClick={reset}
          data-start-another
        >
          + Test another agent
        </button>
      </div>
      <ol className="card grid gap-3 p-4 sm:p-5 md:grid-cols-3" data-start-card>
        <Step n={1} title="Name this run" active={step === 1} done={!!current}>
          {current ? (
            <p className="flex h-8 items-center truncate font-medium text-ink-100" data-start-run-title>{current.title}</p>
          ) : (
            <form
              className="flex h-8 gap-2"
              data-new-run-form
              onSubmit={async (e) => {
                e.preventDefault()
                if (busy) return
                const id = await onAdd(title)
                if (id) setCurrentId(id)
              }}
            >
              <input
                ref={inputRef}
                className="input h-8 min-w-0 flex-1 py-0 text-sm"
                value={title}
                maxLength={TITLE_MAX}
                placeholder="e.g. Claude in Chrome"
                aria-label="Run name"
                autoComplete="off"
                onChange={(e) => setTitle(e.target.value)}
                data-new-run-title
              />
              <button type="submit" className="btn-primary h-8 shrink-0 py-0 text-sm" disabled={busy} data-new-run-button>
                {busy ? 'Creating…' : 'Create'}
              </button>
            </form>
          )}
          <p className={`mt-2 text-xs ${error && !current ? 'text-fail' : 'text-ink-500'}`} role={error && !current ? 'alert' : undefined}>
            {error && !current ? error : 'Which agent and browser you\'re testing. Optional, so you can tell runs apart.'}
          </p>
        </Step>

        <Step n={2} title="Copy the prompt" active={step === 2} done={step === 3}>
          <button
            type="button"
            className={`${step === 2 ? 'btn-primary' : 'btn-ghost'} h-8 w-full justify-center py-0 text-sm`}
            disabled={!current}
            data-start-copy
            onClick={async () => {
              if (!current) return
              setCopied((await copyText(current.prompt)) ? 'copied' : 'failed')
            }}
          >
            {copied === 'copied' ? 'Copied ✓' : copied === 'failed' ? 'Copy failed, use the run page' : 'Copy prompt'}
          </button>
          <p className="mt-2 text-xs text-ink-500">A short task with a private link made just for this run.</p>
        </Step>

        <Step n={3} title="Paste it into your agent" active={step === 3} done={state === 'completed'}>
          <div className="flex h-8 items-center gap-2 text-sm">
            {current ? (
              <>
                {state === 'waiting' ? (
                  <>
                    <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-signal" />
                    <span className="truncate text-ink-300">Waiting for your agent to open the link…</span>
                  </>
                ) : (
                  <>
                    <RunStatusBadge state={current.analysis.progress.state} title={current.analysis.progress.reached} />
                    <span className="truncate text-ink-400">{state === 'completed' ? 'See the matrix below.' : 'Results are filling in below.'}</span>
                  </>
                )}
              </>
            ) : (
              <span className="text-ink-500">Start a new chat with any AI agent.</span>
            )}
          </div>
          <p className="mt-2 text-xs text-ink-500">Results show up below as the agent works. You don't need to do anything else.</p>
        </Step>
      </ol>
    </section>
  )
}

function Step({ n, title, active, done, children }: { n: number; title: string; active: boolean; done: boolean; children: React.ReactNode }) {
  return (
    <li
      className={`rounded-xl border p-4 transition-colors ${active ? 'border-signal/60 bg-signal/5' : 'border-ink-700'}`}
      data-step={n}
      data-active={active || undefined}
    >
      <div className="mb-3 flex items-center gap-2">
        <span
          className={`grid h-6 w-6 place-items-center rounded-full text-xs font-semibold ${done ? 'bg-pass/20 text-pass' : active ? 'bg-signal text-ink-950' : 'bg-ink-800 text-ink-400'}`}
        >
          {done ? '✓' : n}
        </span>
        <h3 className={`text-sm font-semibold ${active ? 'text-ink-100' : 'text-ink-300'}`}>{title}</h3>
      </div>
      {children}
    </li>
  )
}
