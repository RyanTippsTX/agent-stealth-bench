import { Link, createFileRoute } from '@tanstack/react-router'
import { getDashboard } from '~/server/data.functions'
import { LiveBadge, Matrix } from '~/components/Matrix'
import { useLiveRefresh } from '~/hooks/useLiveRefresh'
import { useWatching } from '~/lib/watch'

/**
 * The matrix alone, detailed, at its natural size: no card or scroll box, so the page itself scrolls (or
 * you zoom out) like a spreadsheet. The header row and run column stay frozen.
 */
export const Route = createFileRoute('/_app/dashboard_/matrix')({
  loader: () => getDashboard(),
  head: () => ({ meta: [{ title: 'Detection matrix — Agent Stealth Bench' }] }),
  component: MatrixPage,
})

function MatrixPage() {
  const data = Route.useLoaderData()
  const active = data.runs.filter((r) => !r.archived_at)
  const watching = useWatching()
  const inFlight = active.some((r) => watching({ id: r.id, created_at: r.created_at, state: r.analysis.progress.state }))
  useLiveRefresh(inFlight)
  return (
    <main className="min-h-screen min-w-max p-4 sm:p-6" data-matrix-page>
      {/* stays put while the page scrolls sideways */}
      <div className="sticky left-4 mb-4 flex w-fit items-center gap-4 sm:left-6">
        <Link to="/dashboard" className="text-sm text-ink-400 hover:text-ink-100" data-matrix-page-back>
          ← Dashboard
        </Link>
        <h1 className="font-display text-xl font-semibold">Detection matrix</h1>
        {inFlight && <LiveBadge />}
      </div>
      {active.length ? (
        <Matrix runs={active} view="detailed" sheet />
      ) : (
        <p className="sticky left-4 text-sm text-ink-400 sm:left-6">
          No runs yet. <Link to="/dashboard" className="text-signal hover:underline">Start one on the dashboard.</Link>
        </p>
      )}
    </main>
  )
}
