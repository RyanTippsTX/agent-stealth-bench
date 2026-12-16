import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { getDashboard } from '~/server/data.functions'
import { SiteHeader } from '~/components/SiteHeader'
import { Matrix } from '~/components/Matrix'
import { useNewRun } from '~/hooks/useNewRun'
import { isLive } from '~/lib/run-progress'
import { TITLE_MAX } from '~/lib/types'

export const Route = createFileRoute('/_app/results')({
  loader: () => getDashboard(),
  head: () => ({ meta: [{ title: 'Your results — Agent Stealth Bench' }] }),
  component: Results,
})

function Results() {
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
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h1 className="font-display text-3xl font-semibold tracking-tight">Your results</h1>
          {inFlight && (
            <span className="inline-flex items-center gap-2 text-xs text-ink-400">
              <span className="h-2 w-2 animate-pulse rounded-full bg-signal" />
              Updates live for runs in progress
            </span>
          )}
        </div>

        <NewRunForm onAdd={addRun} busy={busy} error={error} />

        <section className="space-y-3">
          <h2 className="font-display text-xl font-semibold">Detection matrix</h2>
          <Matrix runs={data.runs} fresh={fresh} onAdd={addRun} adding={busy} />
        </section>
      </main>
    </div>
  )
}

/**
 * Experiment A: a fixed-size form above the matrix. Enter (or Add run) creates the run in place; the
 * field clears and keeps focus for the next one. The hint line doubles as the error line, so nothing
 * ever changes size.
 */
function NewRunForm({ onAdd, busy, error }: { onAdd: (title?: string) => Promise<string | null>; busy: boolean; error: string | null }) {
  const [title, setTitle] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  return (
    <form
      className="card p-4 sm:p-5"
      data-new-run-form
      onSubmit={async (e) => {
        e.preventDefault()
        if (busy) return
        const id = await onAdd(title)
        if (id) setTitle('')
        inputRef.current?.focus()
      }}
    >
      <label htmlFor="new-run-title" className="label">New run</label>
      <div className="flex gap-2">
        <input
          ref={inputRef}
          id="new-run-title"
          className="input min-w-0 flex-1"
          value={title}
          maxLength={TITLE_MAX}
          placeholder="Name it (optional), e.g. Claude in Chrome"
          autoComplete="off"
          onChange={(e) => setTitle(e.target.value)}
          data-new-run-title
        />
        <button type="submit" className="btn-primary w-28 shrink-0 justify-center" disabled={busy} data-new-run-button>
          {busy ? 'Adding…' : 'Add run'}
        </button>
      </div>
      <p className={`mt-2 h-5 truncate text-sm ${error ? 'text-fail' : 'text-ink-500'}`} role={error ? 'alert' : undefined}>
        {error ?? 'Each run gets its own prompt and private page. Nothing starts until the link is opened.'}
      </p>
    </form>
  )
}
