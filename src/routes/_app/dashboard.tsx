import { createFileRoute, Link, useNavigate, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useEffect, useState } from 'react'
import { deleteSubject, getDashboard } from '~/server/data.functions'
import { SiteHeader } from '~/components/SiteHeader'
import { DuplicateDraft, NewTestChooser } from '~/components/NewTest'
import { Legend, Matrix } from '~/components/Matrix'
import { useStartTest } from '~/hooks/useStartTest'
import { isLive } from '~/lib/run-progress'
import { pathOf, setupTitle } from '~/lib/suggestions'

interface DashboardSearch {
  /** subject id to copy into a Duplicate & edit draft */
  duplicate?: string
  /** guest tests moved to the account at login */
  moved?: number
  claim?: 'failed'
}

export const Route = createFileRoute('/_app/dashboard')({
  validateSearch: (s: Record<string, unknown>): DashboardSearch => {
    const out: DashboardSearch = {}
    if (typeof s.duplicate === 'string' && /^[0-9a-f-]{36}$/i.test(s.duplicate)) out.duplicate = s.duplicate
    const n = Number(s.moved)
    if (Number.isInteger(n) && n > 0) out.moved = n
    if (s.claim === 'failed') out.claim = 'failed'
    return out
  },
  loader: () => getDashboard(),
  head: () => ({ meta: [{ title: 'Your bench — Agent Stealth Bench' }] }),
  component: Dashboard,
})

function Dashboard() {
  const data = Route.useLoaderData()
  const search = Route.useSearch()
  const { user } = Route.useRouteContext()
  const router = useRouter()
  const navigate = useNavigate({ from: '/dashboard' })
  const del = useServerFn(deleteSubject)
  const { runAgain, busy } = useStartTest()
  const [selectedRun, setSelectedRun] = useState<Record<string, string>>({})
  const [choosing, setChoosing] = useState(false)
  const empty = data.subjects.length === 0
  const duplicateFrom = search.duplicate ? data.subjects.find((s) => s.id === search.duplicate) : undefined

  // Live updates while any run is in flight (or was just created and is waiting for its first visit).
  const inFlight = data.subjects.some((s) => s.runs.some((r) => isLive(r.analysis.progress.state, r.created_at)))
  useEffect(() => {
    if (!inFlight) return
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') router.invalidate()
    }, 6000)
    return () => clearInterval(id)
  }, [inFlight, router])

  const clearSearch = () => navigate({ search: {}, replace: true })

  return (
    <div className="min-h-screen">
      <SiteHeader user={user} />
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl font-semibold tracking-tight">Your bench</h1>
            <p className="mt-1 text-ink-400 max-w-2xl">You and your AI do the same task, so you can compare what the website observes.</p>
          </div>
          <div className="flex items-center gap-3">
            {inFlight && <span className="text-xs text-ink-400 inline-flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-signal animate-pulse" />Updating while tests are in progress</span>}
            {!empty && !choosing && (
              <button className="btn-primary" data-new-test-button onClick={() => setChoosing(true)}>
                + New test
              </button>
            )}
          </div>
        </div>

        {search.moved && (
          <Notice onClose={clearSearch}>
            Moved {search.moved} test{search.moved === 1 ? '' : 's'} from this browser into your account.
          </Notice>
        )}
        {search.claim === 'failed' && (
          <Notice tone="warn" onClose={clearSearch}>
            You're signed in, but the tests you ran in this browser couldn't be moved to your account yet. Signing in again retries.
          </Notice>
        )}

        {duplicateFrom && (
          <DuplicateDraft key={duplicateFrom.id} from={duplicateFrom} products={data.products} onCancel={clearSearch} />
        )}
        {(empty || choosing) && !duplicateFrom && <NewTestChooser onCancel={empty ? undefined : () => setChoosing(false)} />}

        {data.browserOnly && !empty && (
          <p className="text-sm text-ink-400" data-guest-hint>
            Your tests are saved in this browser.{' '}
            <Link to="/login" className="text-signal hover:underline">Sign in</Link> (optional) to keep them in an account and see them on other devices.
          </p>
        )}

        {!empty && (
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-xl font-semibold">Detection matrix</h2>
              <Legend />
            </div>
            <Matrix
              subjects={data.subjects}
              selectedRun={selectedRun}
              onSelectRun={(sid, rid) => setSelectedRun((m) => ({ ...m, [sid]: rid }))}
              busySubject={busy}
              onRunAgain={(s) => runAgain(s.id, pathOf(s))}
              onDuplicate={(s) => {
                navigate({ search: { duplicate: s.id } })
                window.scrollTo({ top: 0, behavior: 'smooth' })
              }}
              onDelete={async (s) => {
                if (!confirm(`Delete "${setupTitle(s)}" and all its runs?`)) return
                await del({ data: { id: s.id } })
                await router.invalidate()
              }}
            />
          </section>
        )}
      </main>
    </div>
  )
}

function Notice({ children, tone = 'info', onClose }: { children: React.ReactNode; tone?: 'info' | 'warn'; onClose: () => void }) {
  return (
    <div className={`flex items-start justify-between gap-4 rounded-lg px-4 py-3 text-sm ${tone === 'warn' ? 'bg-warn/10 text-warn' : 'bg-info/10 text-info'}`} role="status">
      <span>{children}</span>
      <button className="text-ink-400 hover:text-ink-100" onClick={onClose} aria-label="Dismiss">
        ✕
      </button>
    </div>
  )
}
