import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useEffect, useState } from 'react'
import { deleteRun, getRunDetail, reportConfirmationCode } from '~/server/data.functions'
import { SiteHeader } from '~/components/SiteHeader'
import { RiskBadge, RunStatusBadge, StatusPill } from '~/components/Status'
import { PromptCard, VisitStatus } from '~/components/PromptCard'
import { SetupLabels } from '~/components/Labels'
import { TierChip } from '~/components/TierChip'
import { openSelfTest, useStartTest } from '~/hooks/useStartTest'
import { pathOf, setupSubtitle, setupTitle } from '~/lib/suggestions'
import { SIGNALS_BY_CATEGORY, SIGNALS_BY_ID, type EvaluatedSignal } from '~/lib/signals'
import type { ServerRequestData } from '~/lib/probe-types'
import { timeAgo } from '~/lib/time'
import { COMPLETION_PATH_LABEL, STALE_AFTER_MS, isLive } from '~/lib/run-progress'

export const Route = createFileRoute('/_app/runs/$runId')({
  loader: ({ params }) => getRunDetail({ data: { runId: params.runId } }),
  head: () => ({ meta: [{ title: 'Test — Agent Stealth Bench' }] }),
  component: RunDetail,
})

function RunDetail() {
  const { run, subject, events, siblings, analysis, origin, prompt, products } = Route.useLoaderData()
  const { user } = Route.useRouteContext()
  const router = useRouter()
  const del = useServerFn(deleteRun)
  const { start, runAgain: again, busy, error } = useStartTest()
  const byId = new Map(analysis.signals.map((s) => [s.id, s]))
  const page = (events.find((e) => e.kind === 'server_request')?.data ?? null) as ServerRequestData | null
  const path = pathOf(subject)
  const subtitle = setupSubtitle(subject)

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
      <SiteHeader user={user} />
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-8">
        <div>
          <Link to="/dashboard" className="text-sm text-ink-400 hover:text-ink-100">← Your bench</Link>
          <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <p className="text-xs uppercase tracking-wider text-ink-400">{path === 'myself' ? 'Test myself' : 'Test my AI'}</p>
              <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight" data-setup-title>{setupTitle(subject)}</h1>
              {subtitle && <p className="mt-1 text-sm text-ink-400">{subtitle}</p>}
              {siblings.length > 1 && (
                <div className="mt-3 flex flex-wrap items-center gap-1.5" data-run-history>
                  <span className="text-xs text-ink-500">History:</span>
                  {siblings.map((s, i) => (
                    <Link
                      key={s.id}
                      to="/runs/$runId"
                      params={{ runId: s.id }}
                      className={`rounded-md px-2 py-1 text-xs border ${s.id === run.id ? 'border-signal text-signal' : 'border-ink-700 text-ink-400 hover:text-ink-100'}`}
                    >
                      Run {siblings.length - i}
                    </Link>
                  ))}
                </div>
              )}
            </div>
            <div className="flex flex-wrap gap-2">
              <button className="btn-ghost" data-run-again disabled={!!busy} onClick={() => again(subject.id, path)}>
                {busy === subject.id ? 'Starting…' : 'Run again'}
              </button>
              <Link to="/dashboard" search={{ duplicate: subject.id }} className="btn-ghost" data-duplicate>
                Duplicate & edit
              </Link>
              <button className="btn-ghost" data-complement disabled={!!busy} onClick={() => start(path === 'ai' ? 'myself' : 'ai')}>
                {busy === 'ai' || busy === 'myself' ? 'Starting…' : path === 'ai' ? 'Compare with myself' : 'Test my AI'}
              </button>
              {path === 'ai' && subject.agent && (
                <Link to="/products/$agent" params={{ agent: subject.agent }} className="btn-ghost">
                  {subject.agent} report + skill
                </Link>
              )}
            </div>
          </div>
          {error && <p className="mt-2 text-sm text-fail" role="alert">{error}</p>}
        </div>

        {path === 'ai' && waiting && <PromptCard prompt={prompt.text} state={progress.state} live={live} ready />}
        {path === 'myself' && waiting && (
          <section className="card border-signal/40 p-5 sm:p-6" data-self-test>
            <h2 className="font-display text-xl font-semibold">Take the test</h2>
            <p className="mt-1 text-sm text-ink-300">It's the same task your AI gets. Do it the way you normally would, then come back here.</p>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <button className="btn-primary" data-open-task onClick={() => openSelfTest(run.token, run.id)}>
                Open the task
              </button>
              <VisitStatus state={progress.state} live={live} />
            </div>
          </section>
        )}

        <section className="card p-5 sm:p-6" data-what-you-told-us>
          <p className="text-xs uppercase tracking-wider text-ink-400">What you told us</p>
          <dl className="mt-2 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
            <dt className="text-ink-500">Who's taking the test</dt>
            <dd className="text-ink-200">{path === 'myself' ? 'You, in your own browser' : 'Your AI'}</dd>
            {path === 'ai' && (
              <>
                <dt className="text-ink-500">Product</dt>
                <dd className={subject.agent ? 'text-ink-200' : 'text-ink-500'}>{subject.agent || 'Unspecified'}</dd>
                <dt className="text-ink-500">Browsing method</dt>
                <dd className={subject.tool ? 'text-ink-200' : 'text-ink-500'}>{subject.tool || 'Unspecified'}</dd>
              </>
            )}
          </dl>
          <div className="mt-5 border-t border-ink-800 pt-5">
            <SetupLabels
              key={subject.id}
              subjectId={subject.id}
              path={path}
              initial={path === 'myself' ? { name: subject.name } : { agent: subject.agent, tool: subject.tool }}
              products={products}
              runCount={siblings.length}
              onSaved={() => router.invalidate()}
            />
          </div>
        </section>

        <div>
          <h2 className="font-display text-2xl font-semibold">What we observed</h2>
          <p className="mt-1 text-sm text-ink-400">
            Measured from the visit alone. Who you said was taking the test, and any labels, are never used in the assessment
            {path === 'ai' && subject.tool ? ', so the browsing method above is what you intended, not something the site verified' : ''}.
          </p>
          {!waiting && <div className="mt-3"><VisitStatus state={progress.state} live={live} /></div>}
          <div className="mt-3 flex flex-wrap items-center gap-3 text-sm text-ink-400">
            <RunStatusBadge state={progress.state} />
            {analysis.observed && <TierChip tier={analysis.observed.tier} />}
            {/* relative times tick between the server render and hydration */}
            <span suppressHydrationWarning>{`created ${timeAgo(run.created_at)}`}</span>
            {run.started_at && <span suppressHydrationWarning>{`· first visit ${timeAgo(run.started_at)}`}</span>}
            {run.completed_at && <span suppressHydrationWarning>{`· completed ${timeAgo(run.completed_at)}`}</span>}
            <span>· {events.length} events</span>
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
              <p className="mt-2 text-sm text-ink-400">Nothing observed yet. Results appear here automatically once the test page is visited.</p>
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

        {path === 'ai' && !waiting && (
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <ConfirmationCheck runId={run.id} confirmationCode={run.confirmation_code} taskCode={run.task_code} />
            <PromptCard prompt={prompt.text} state={progress.state} live={live} ready={false} />
          </div>
        )}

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
        <div className="flex justify-end">
          <button
            className="btn-danger"
            onClick={async () => {
              if (!confirm('Delete this run and its events?')) return
              await del({ data: { id: run.id } })
              router.navigate({ to: '/dashboard' })
            }}
          >
            Delete this run
          </button>
        </div>
      </main>
    </div>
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
