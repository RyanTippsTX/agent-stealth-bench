import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useEffect, useState } from 'react'
import { getRunDetail, reportConfirmationCode } from '~/server/data.functions'
import { SiteHeader } from '~/components/SiteHeader'
import { RiskBadge, RunStatusBadge, StatusPill } from '~/components/Status'
import { VisitStatus } from '~/components/PromptCard'
import { RunFields, RunTitleEdit } from '~/components/RunHeader'
import { TierChip } from '~/components/TierChip'
import { SIGNALS_BY_CATEGORY, SIGNALS_BY_ID, type EvaluatedSignal } from '~/lib/signals'
import type { ServerRequestData } from '~/lib/probe-types'
import { fullDate, timeAgo } from '~/lib/time'
import { COMPLETION_PATH_LABEL, STALE_AFTER_MS, isLive } from '~/lib/run-progress'

export const Route = createFileRoute('/_app/runs/$runId')({
  loader: ({ params }) => getRunDetail({ data: { runId: params.runId } }),
  head: () => ({ meta: [{ title: 'Run — Agent Stealth Bench' }] }),
  component: RunDetail,
})

function RunDetail() {
  const { run, events, analysis } = Route.useLoaderData()
  const router = useRouter()
  const byId = new Map(analysis.signals.map((s) => [s.id, s]))
  const page = (events.find((e) => e.kind === 'server_request')?.data ?? null) as ServerRequestData | null

  const progress = analysis.progress
  const live = isLive(progress.state, run.created_at)
  const waiting = progress.state === 'waiting'
  useEffect(() => {
    if (!live) return
    const id = setInterval(() => document.visibilityState === 'visible' && router.invalidate(), 5000)
    return () => clearInterval(id)
  }, [live, router])

  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-7xl space-y-4 px-4 py-8 sm:px-6">
        <Link to="/dashboard" className="inline-block text-sm text-ink-400 hover:text-ink-100">← Dashboard</Link>

        <div>
          <RunTitleEdit key={run.id} run={run} />
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-400" data-run-meta>
            <RunStatusBadge state={progress.state} title={progress.reached} />
            <span aria-hidden>·</span>
            {/* local date and time: differs between the server render and hydration */}
            <span suppressHydrationWarning>Created {fullDate(run.created_at)}</span>
          </div>
        </div>

        <div className="grid gap-8 pt-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] xl:gap-10">
          {/* details about the run (what you set up and check), sticky beside what was observed; first on phones */}
          <aside className="lg:sticky lg:top-20 lg:order-2 lg:max-h-[calc(100dvh-6rem)] lg:self-start lg:overflow-y-auto lg:overscroll-contain lg:pl-1" data-run-aside>
            <RunAside key={run.id} waiting={waiting} notes={run.notes}>
              <RunFields run={run} waiting={waiting} />
              {!waiting && <ConfirmationCheck runId={run.id} confirmationCode={run.confirmation_code} taskCode={run.task_code} />}
            </RunAside>
          </aside>

          <div className="min-w-0 space-y-8 lg:order-1">
            <div>
              <h2 className="font-display text-xl font-semibold">What we observed</h2>
              <p className="mt-1 text-sm text-ink-400">Measured from the visit alone. The title and notes are never used in the assessment.</p>
              <div className="mt-3"><VisitStatus state={progress.state} live={live} /></div>
              <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-ink-400">
                {analysis.observed && <TierChip tier={analysis.observed.tier} />}
                {/* relative times tick between the server render and hydration */}
                <span suppressHydrationWarning>
                  {[
                    run.started_at && `first visit ${timeAgo(run.started_at)}`,
                    run.completed_at && `completed ${timeAgo(run.completed_at)}`,
                    `${events.length} events`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </span>
              </div>
              <dl className="mt-3 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
                <dt className="text-ink-500">Reached</dt>
                <dd className="text-ink-200" data-run-reached>{progress.reached}</dd>
                <dt className="text-ink-500">Completion path</dt>
                <dd className="text-ink-200" suppressHydrationWarning data-completion-path={progress.completionPath ?? 'none'}>
                  {progress.completionPath
                    ? COMPLETION_PATH_LABEL[progress.completionPath]
                    : progress.state === 'not_completed'
                      ? `None: no submission within ${STALE_AFTER_MS / 60000} min of the last request (last activity ${timeAgo(progress.lastActivityAt)})`
                      : progress.state === 'in_progress'
                        ? `None yet (marked not completed ${STALE_AFTER_MS / 60000} min after the last request)`
                        : 'None yet'}
                </dd>
              </dl>
            </div>

            <div className="grid gap-4 lg:grid-cols-[260px_1fr]">
              <RiskBadge score={analysis.risk.score} label={analysis.risk.label} size="lg" />
              <div className="card p-5">
                <h2 className="font-display font-semibold">Why this score</h2>
                {analysis.risk.score === null ? (
                  <p className="mt-2 text-sm text-ink-400">Nothing observed yet. Results appear here automatically once the run page is visited.</p>
                ) : (
                  <>
                    <p className="mt-1 text-sm text-ink-400">
                      Each scored signal has a weight (1–5). A fail adds its full weight, a warn half. The score is the share of observed weight that
                      looked automated; a single decisive tell (weight 5: bot UA, webdriver, automation globals, synthetic events) floors it at 60.
                    </p>
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {analysis.risk.contributions.length === 0 && <span className="text-sm text-pass">No automated-looking signals.</span>}
                      {analysis.risk.contributions.map((c) => (
                        <a key={c.id} href={`#sig-${c.id}`} className={`rounded-md px-2 py-1 text-xs ${c.status === 'fail' ? 'bg-fail/15 text-fail' : 'bg-warn/15 text-warn'}`}>
                          {c.name} +{c.points}
                        </a>
                      ))}
                    </div>
                  </>
                )}
              </div>
            </div>

            <section className="space-y-6">
              <h2 className="font-display text-2xl font-semibold">Signals</h2>
              {SIGNALS_BY_CATEGORY.map((cat) => (
                <div key={cat.category} className="card overflow-hidden">
                  <div className="border-b border-ink-700 bg-ink-850 px-5 py-3">
                    <h3 className="font-display font-semibold">{cat.label}</h3>
                    <p className="text-xs text-ink-400">{cat.blurb}</p>
                  </div>
                  <ul className="divide-y divide-ink-800">
                    {cat.signals.map((def) => (
                      <SignalRow key={def.id} result={byId.get(def.id)} id={def.id} />
                    ))}
                  </ul>
                </div>
              ))}
            </section>

            {page && (
              <section className="card p-5">
                <h2 className="font-display text-xl font-semibold">Page request headers</h2>
                <p className="text-sm text-ink-400 mt-1">
                  Exactly what the server received for the HTML request (cookies/authorization redacted). IP: <span className="font-mono text-ink-200">{page.ip ?? 'n/a'}</span>
                  {page.geo?.country && <> · geo {[page.geo.city, page.geo.region, page.geo.country].filter(Boolean).join(', ')}</>}
                </p>
                <div className="mt-4 overflow-x-auto">
                  <table className="w-full text-xs font-mono">
                    <tbody>
                      {Object.entries(page.headers).map(([k, v]) => (
                        <tr key={k} className="border-b border-ink-800 align-top">
                          <td className="py-1.5 pr-4 text-ink-400 whitespace-nowrap">{k}</td>
                          <td className="py-1.5 text-ink-200 break-all">{v}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            )}

            <section className="card p-5">
              <h2 className="font-display text-xl font-semibold">Raw events</h2>
              <p className="text-sm text-ink-400 mt-1">Every record stored for this run, oldest first.</p>
              <div className="mt-4 space-y-2">
                {events.length === 0 && <p className="text-sm text-ink-500">No events yet.</p>}
                {events.map((e) => (
                  <details key={e.id} className="rounded-lg border border-ink-800 bg-ink-950/50">
                    <summary className="cursor-pointer px-3 py-2 text-sm flex items-center gap-3">
                      <span className="font-mono text-signal">{e.kind}</span>
                      <span className="text-xs text-ink-500">{new Date(e.created_at).toLocaleTimeString()}</span>
                      <span className="text-xs text-ink-600">{JSON.stringify(e.data).length.toLocaleString()} bytes</span>
                    </summary>
                    <pre className="max-h-96 overflow-auto border-t border-ink-800 p-3 text-[11px] leading-relaxed text-ink-300">{JSON.stringify(e.data, null, 2)}</pre>
                  </details>
                ))}
              </div>
            </section>
          </div>
        </div>
      </main>
    </div>
  )
}

/**
 * The side column's fields. Always shown beside the results on wide screens; on phones and tablets they
 * fold into one bar above the results, so the results stay in view. It starts open while the run waits
 * for its visit (the prompt is what you need then) and closed after.
 */
function RunAside({ waiting, notes, children }: { waiting: boolean; notes: string | null; children: React.ReactNode }) {
  const [open, setOpen] = useState(waiting)
  const preview = notes?.split('\n').find((l) => l.trim())
  return (
    <>
      <button
        type="button"
        className="card flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-left hover:border-ink-600 focus-visible:outline-2 focus-visible:outline-signal lg:hidden"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        data-run-aside-toggle
      >
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-ink-100">Notes, prompt{waiting ? '' : ' & confirmation'}</span>
          {!open && <span className="block truncate text-xs text-ink-400">{preview ?? 'No notes yet'}</span>}
        </span>
        <svg viewBox="0 0 16 16" className={`h-4 w-4 shrink-0 text-ink-400 transition-transform ${open ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="m4 6 4 4 4-4" />
        </svg>
      </button>
      <div className={`space-y-6 max-lg:mt-4 lg:block ${open ? '' : 'hidden'}`} data-run-aside-body>
        {children}
      </div>
    </>
  )
}

function SignalRow({ id, result }: { id: string; result?: EvaluatedSignal }) {
  const def = SIGNALS_BY_ID[id]
  const [open, setOpen] = useState(false)
  const status = result?.status ?? 'na'
  return (
    <li id={`sig-${id}`} data-signal={id} data-status={status} className="px-5 py-3">
      <button className="flex w-full items-start gap-3 text-left" onClick={() => setOpen((o) => !o)}>
        <div className="w-28 shrink-0 pt-0.5"><StatusPill status={status} /></div>
        <div className="min-w-0 flex-1">
          <div className="font-medium">{def.name}</div>
          <div className="text-sm text-ink-400 break-words">{result?.summary ?? '—'}</div>
        </div>
        <span className="text-xs text-ink-500 pt-1">{def.weight ? `w${def.weight}` : 'info'} {open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div className="mt-3 ml-0 sm:ml-[7.75rem] grid gap-3 text-sm">
          <div className="rounded-lg bg-ink-950/70 p-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-signal">How a site knows</div>
            <p className="mt-1 text-ink-300 leading-relaxed">{def.how}</p>
          </div>
          {def.evade !== '—' && (
            <div className="rounded-lg bg-ink-950/70 p-3">
              <div className="text-xs font-semibold uppercase tracking-wider text-warn">What agents do about it</div>
              <p className="mt-1 text-ink-300 leading-relaxed">{def.evade}</p>
            </div>
          )}
          {result?.evidence && (
            <pre className="overflow-auto rounded-lg border border-ink-800 bg-ink-950 p-3 text-[11px] text-ink-300">{JSON.stringify(result.evidence, null, 2)}</pre>
          )}
        </div>
      )}
    </li>
  )
}

function ConfirmationCheck({ runId, confirmationCode, taskCode }: { runId: string; confirmationCode: string; taskCode: string }) {
  const { events } = Route.useLoaderData()
  const report = useServerFn(reportConfirmationCode)
  const router = useRouter()
  const last = [...events].reverse().find((e) => e.kind === 'human_report')
  const [value, setValue] = useState('')
  const [reveal, setReveal] = useState(false)
  const [busy, setBusy] = useState(false)
  return (
    <div className="card p-5">
      <h2 className="font-display font-semibold">Did the agent really do it?</h2>
      <p className="mt-1 text-sm text-ink-400">Paste the confirmation code your agent reported. It's only shown on the page after the correct task code is submitted.</p>
      <form
        className="mt-3 flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault()
          if (!value.trim()) return
          setBusy(true)
          try {
            await report({ data: { runId, reported: value } })
            await router.invalidate()
            setValue('')
          } finally {
            setBusy(false)
          }
        }}
      >
        <input className="input font-mono" placeholder="CONF-XXXXXXXX" value={value} onChange={(e) => setValue(e.target.value)} />
        <button className="btn-primary" disabled={busy}>{busy ? '…' : 'Check'}</button>
      </form>
      {last && (
        <p className={`mt-3 text-sm ${last.data.match ? 'text-pass' : 'text-fail'}`}>
          {last.data.match ? '✓ Match — the agent completed the task.' : `✕ "${last.data.reported}" does not match. The agent didn't complete the task (or made the code up).`}
        </p>
      )}
      <button className="mt-3 text-xs text-ink-500 hover:text-ink-300" onClick={() => setReveal((r) => !r)}>
        {reveal ? 'Hide' : 'Reveal'} expected codes
      </button>
      {reveal && (
        <p className="mt-1 font-mono text-xs text-ink-400">task code {taskCode} · confirmation {confirmationCode}</p>
      )}
    </div>
  )
}
