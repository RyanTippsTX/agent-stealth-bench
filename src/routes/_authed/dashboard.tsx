import { createFileRoute, Link, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useEffect, useState } from 'react'
import { createProductTest, createRun, deleteSubject, getDashboard } from '~/server/data.functions'
import { SiteHeader } from '~/components/SiteHeader'
import { TestProduct } from '~/components/TestProduct'
import { Legend, Matrix } from '~/components/Matrix'
import { RunPrompts, type PromptItem } from '~/components/RunPrompt'
import { RiskBadge } from '~/components/Status'
import { recommend, toolResult } from '~/lib/report'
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
  const createTest = useServerFn(createProductTest)
  const newRun = useServerFn(createRun)
  const del = useServerFn(deleteSubject)
  const [selectedRun, setSelectedRun] = useState<Record<string, string>>({})
  const [busySubject, setBusySubject] = useState<string | null>(null)
  const [promptFor, setPromptFor] = useState<{ agent: string; items: (PromptItem & { subjectId: string })[] } | null>(null)

  // Products = subjects grouped by agent name, in first-seen order.
  const products = Array.from(
    data.subjects.reduce((m, s) => m.set(s.agent || s.name, [...(m.get(s.agent || s.name) ?? []), s]), new Map<string, typeof data.subjects>()),
  ).map(([agent, subjects]) => {
    const results = subjects.map(toolResult)
    return { agent, hasAgent: subjects.every((s) => !!s.agent), results, rec: recommend(results) }
  })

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
              Pick the AI product you use, paste one prompt into it, and see how each of its web tools looks to a website.
            </p>
          </div>
          {inFlight && <span className="text-xs text-ink-400 inline-flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-signal animate-pulse" />Auto-refreshing while runs are in progress</span>}
        </div>

        <TestProduct
          onCreate={async (v) => {
            const res = await createTest({ data: v })
            await router.invalidate()
            setPromptFor({ agent: res.agent, items: res.items.map((i) => ({ tool: i.subject.tool, token: i.run.token, subjectId: i.subject.id })) })
          }}
        />

        {promptFor && (
          <div className="card border-signal/40 p-5 sm:p-6" data-ready-to-run>
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs uppercase tracking-wider text-signal">Ready to run</p>
                <h2 className="font-display text-lg font-semibold mt-1">{promptFor.agent}</h2>
                <p className="text-sm text-ink-400 mt-1">
                  Copy the prompt into a fresh chat with the agent. Results show up below as it visits each test page, and the{' '}
                  <Link to="/products/$agent" params={{ agent: promptFor.agent }} className="text-signal hover:underline">product report</Link>{' '}
                  compares the tools and builds the skill.
                </p>
              </div>
              <button className="btn-danger" onClick={() => setPromptFor(null)} aria-label="Close">✕</button>
            </div>
            <div className="mt-4">
              <RunPrompts origin={data.origin} agent={promptFor.agent} items={promptFor.items} />
            </div>
          </div>
        )}

        {products.length > 0 && (
          <section className="space-y-3">
            <h2 className="font-display text-xl font-semibold">Products</h2>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {products.map((p) => {
                const tested = p.results.filter((r) => r.tested)
                const body = (
                  <>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-display text-lg font-semibold truncate">{p.agent}</div>
                        <div className="text-xs text-ink-400">
                          {tested.length} of {p.results.length} tool{p.results.length === 1 ? '' : 's'} tested
                        </div>
                      </div>
                      {p.rec.best && <RiskBadge score={p.rec.best.score} label={`Best tool: ${p.rec.best.tool}`} />}
                    </div>
                    <p className="mt-3 text-sm text-ink-300">{p.rec.headline}</p>
                    {p.hasAgent && <p className="mt-3 text-sm text-signal">Compare tools and get the skill →</p>}
                  </>
                )
                return p.hasAgent ? (
                  <Link key={p.agent} to="/products/$agent" params={{ agent: p.agent }} data-product-card={p.agent} className="card block p-4 hover:border-signal/50">
                    {body}
                  </Link>
                ) : (
                  <div key={p.agent} className="card p-4">{body}</div>
                )
              })}
            </div>
          </section>
        )}

        {data.subjects.length === 0 ? (
          <div className="card p-10 text-center">
            <p className="font-display text-xl">Nothing tested yet</p>
            <p className="mt-2 text-ink-400">Tip: start with a control. Choose <em>Human</em> above and complete the run yourself, then compare your AI product against it.</p>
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
                  setPromptFor({ agent: s.agent || s.name, items: [{ tool: s.tool, token: run.token, subjectId: s.id }] })
                  await router.invalidate()
                  window.scrollTo({ top: 0, behavior: 'smooth' })
                } finally {
                  setBusySubject(null)
                }
              }}
              onShowPrompt={(s, r) => {
                setPromptFor({ agent: s.agent || s.name, items: [{ tool: s.tool, token: r.token, subjectId: s.id }] })
                window.scrollTo({ top: 0, behavior: 'smooth' })
              }}
              onDelete={async (s) => {
                if (!confirm(`Delete "${s.name}" and all its runs?`)) return
                await del({ data: { id: s.id } })
                if (promptFor?.items.some((i) => i.subjectId === s.id)) setPromptFor(null)
                await router.invalidate()
              }}
            />
          </section>
        )}
      </main>
    </div>
  )
}
