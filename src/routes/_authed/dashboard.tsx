import { createFileRoute, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useEffect, useState } from 'react'
import { createRun, createSubject, deleteSubject, getDashboard, type DashboardRun, type DashboardSubject } from '~/server/data.functions'
import { SiteHeader } from '~/components/SiteHeader'
import { AddSubject } from '~/components/AddSubject'
import { Legend, Matrix } from '~/components/Matrix'
import { RunPrompt } from '~/components/RunPrompt'
import { isLive } from '~/lib/run-progress'

export const Route = createFileRoute('/_authed/dashboard')({
  loader: () => getDashboard(),
  head: () => ({ meta: [{ title: 'Dashboard — Agent Stealth Bench' }] }),
  component: Dashboard,
})

function Dashboard() {
  const data = Route.useLoaderData()
  const { user } = Route.useRouteContext()
  const router = useRouter()
  const create = useServerFn(createSubject)
  const newRun = useServerFn(createRun)
  const del = useServerFn(deleteSubject)
  const [selectedRun, setSelectedRun] = useState<Record<string, string>>({})
  const [busySubject, setBusySubject] = useState<string | null>(null)
  const [promptFor, setPromptFor] = useState<{ subject: DashboardSubject; run: Pick<DashboardRun, 'id' | 'token'> } | null>(null)

  // Live-ish updates while any run is still in flight (or was just created and is waiting for its first visit).
  const inFlight = data.subjects.some((s) => s.runs.some((r) => isLive(r.analysis.progress.state, r.created_at)))
  useEffect(() => {
    if (!inFlight) return
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') router.invalidate()
    }, 6000)
    return () => clearInterval(id)
  }, [inFlight, router])

  return (
    <div className="min-h-screen">
      <SiteHeader user={user} />
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="font-display text-3xl font-semibold tracking-tight">Your bench</h1>
            <p className="mt-1 text-ink-400 max-w-2xl">
              Add an agent + tool combo, create a run, paste the prompt into the agent, and watch what a website can learn about it.
            </p>
          </div>
          {inFlight && <span className="text-xs text-ink-400 inline-flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-signal animate-pulse" />Auto-refreshing while runs are in progress</span>}
        </div>

        <AddSubject
          onCreate={async (v) => {
            const subj = await create({ data: v })
            const run = await newRun({ data: { subjectId: subj.id } })
            await router.invalidate()
            setPromptFor({ subject: { ...subj, runs: [] }, run })
          }}
        />

        {promptFor && (
          <div className="card border-signal/40 p-5 sm:p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs uppercase tracking-wider text-signal">Ready to run</p>
                <h2 className="font-display text-lg font-semibold mt-1">{promptFor.subject.name}</h2>
                <p className="text-sm text-ink-400 mt-1">Copy the prompt into a fresh chat with the agent. Results show up below as the agent visits the page.</p>
              </div>
              <button className="btn-danger" onClick={() => setPromptFor(null)} aria-label="Close">✕</button>
            </div>
            <div className="mt-4">
              <RunPrompt origin={data.origin} token={promptFor.run.token} tool={promptFor.subject.tool || promptFor.subject.name} />
            </div>
          </div>
        )}

        {data.subjects.length === 0 ? (
          <div className="card p-10 text-center">
            <p className="font-display text-xl">No subjects yet</p>
            <p className="mt-2 text-ink-400">Tip: start with a control — add <em>Human · Own browser</em> and complete the run yourself, then compare agents against it.</p>
          </div>
        ) : (
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-xl font-semibold">Detection matrix</h2>
              <Legend />
            </div>
            <Matrix
              subjects={data.subjects}
              selectedRun={selectedRun}
              onSelectRun={(sid, rid) => setSelectedRun((m) => ({ ...m, [sid]: rid }))}
              busySubject={busySubject}
              onNewRun={async (s) => {
                setBusySubject(s.id)
                try {
                  const run = await newRun({ data: { subjectId: s.id } })
                  setSelectedRun((m) => ({ ...m, [s.id]: run.id }))
                  setPromptFor({ subject: s, run })
                  await router.invalidate()
                  window.scrollTo({ top: 0, behavior: 'smooth' })
                } finally {
                  setBusySubject(null)
                }
              }}
              onShowPrompt={(s, r) => {
                setPromptFor({ subject: s, run: r })
                window.scrollTo({ top: 0, behavior: 'smooth' })
              }}
              onDelete={async (s) => {
                if (!confirm(`Delete "${s.name}" and all its runs?`)) return
                await del({ data: { id: s.id } })
                if (promptFor?.subject.id === s.id) setPromptFor(null)
                await router.invalidate()
              }}
            />
          </section>
        )}
      </main>
    </div>
  )
}
