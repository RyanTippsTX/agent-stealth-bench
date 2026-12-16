import { createFileRoute, useNavigate, useRouter } from '@tanstack/react-router'
import { useEffect } from 'react'
import { getDashboard } from '~/server/data.functions'
import { SiteHeader } from '~/components/SiteHeader'
import { Legend, Matrix } from '~/components/Matrix'
import { RunModal } from '~/components/RunModal'
import { useNewRun } from '~/hooks/useNewRun'
import { isLive } from '~/lib/run-progress'

interface DashboardSearch {
  /** run whose modal is open */
  run?: string
  /** the run was just created */
  new?: boolean
}

export const Route = createFileRoute('/_app/dashboard')({
  validateSearch: (s: Record<string, unknown>): DashboardSearch => {
    const out: DashboardSearch = {}
    if (typeof s.run === 'string' && /^[0-9a-f-]{36}$/i.test(s.run)) out.run = s.run
    if (out.run && (s.new === true || s.new === 'true' || s.new === 1 || s.new === '1')) out.new = true
    return out
  },
  loader: () => getDashboard(),
  head: () => ({ meta: [{ title: 'Your runs — Agent Stealth Bench' }] }),
  component: Dashboard,
})

function Dashboard() {
  const data = Route.useLoaderData()
  const search = Route.useSearch()
  const router = useRouter()
  const navigate = useNavigate({ from: '/dashboard' })
  const { start, busy, error } = useNewRun()
  const empty = data.runs.length === 0
  const openRun = search.run ? data.runs.find((r) => r.id === search.run) : undefined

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
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl font-semibold tracking-tight">Your runs</h1>
            <p className="mt-1 text-ink-400 max-w-2xl">Each run is one visit to its own private page, scored signal by signal.</p>
          </div>
          <div className="flex items-center gap-3">
            {inFlight && <span className="text-xs text-ink-400 inline-flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-signal animate-pulse" />Updating while runs are in progress</span>}
            <button className="btn-primary" data-new-run-button disabled={busy} onClick={start}>
              {busy ? 'Starting…' : '+ New run'}
            </button>
          </div>
        </div>
        {error && <p className="text-sm text-fail" role="alert">{error}</p>}

        {empty ? (
          <section className="card p-8 text-center" data-empty-runs>
            <h2 className="font-display text-xl font-semibold">No runs yet</h2>
            <p className="mx-auto mt-2 max-w-md text-sm text-ink-400">
              Create one to generate a prompt for your agent that sends it to a private benchmark page. Your runs are saved in this browser.
            </p>
            <button className="btn-primary mt-5" disabled={busy} onClick={start}>
              {busy ? 'Creating…' : 'Create a run'}
            </button>
          </section>
        ) : (
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-xl font-semibold">Detection matrix</h2>
              <Legend />
            </div>
            <Matrix runs={data.runs} onEdit={(r) => navigate({ search: { run: r.id } })} />
            <p className="text-xs text-ink-500">Your runs are saved in this browser.</p>
          </section>
        )}
      </main>
      {openRun && (
        <RunModal
          key={openRun.id}
          run={openRun}
          origin={data.origin}
          isNew={!!search.new}
          onClose={() => navigate({ search: {}, replace: true })}
        />
      )}
    </div>
  )
}
