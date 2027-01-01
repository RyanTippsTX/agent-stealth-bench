import { Link, createFileRoute, useLocation } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { getRunDetail } from '~/server/data.functions'
import { BehaviorChart, ChartSwitch } from '~/components/BehaviorChart'
import type { View } from '~/lib/comparison'
import { StartRun } from '~/components/StartRun'
import { useLastBaseline } from '~/components/BaselineReturn'
import { SiteHeader, SiteFooter } from '~/components/SiteHeader'
import { ObservedLabel, RunStatusBadge, StatusPill } from '~/components/Status'
import { ResultBadge, ResultLadder, ResultMethod, ResultReasons, ResultScale } from '~/components/Result'
import { VisitStatus } from '~/components/PromptCard'
import { RunFields, RunNotes, RunPrompt, RunTitleEdit } from '~/components/RunHeader'
import { BottomSheet } from '~/components/BottomSheet'
import { SignalExplainer, WeightTag } from '~/components/SignalExplainer'
import { Collapse } from '~/components/Collapse'
import { EvidenceBox } from '~/components/Evidence'
import { TierChip } from '~/components/TierChip'
import { RESULT_UNFINISHED, SIGNALS_BY_CATEGORY, SIGNALS_BY_ID, type EvaluatedSignal } from '~/lib/signals'
import type { ServerRequestData } from '~/lib/probe-types'
import { fullDate, timeAgo } from '~/lib/time'
import { COMPLETION_PATH_LABEL, STALE_AFTER_MS } from '~/lib/run-progress'
import { useReload } from '~/hooks/useReload'
import { useWatching } from '~/lib/watch'
import { agentSummary } from '~/lib/agent-summary'
import { CopyButton } from '~/components/CopyButton'

export const Route = createFileRoute('/_app/runs/$runId')({
  loader: ({ params }) => getRunDetail({ data: { runId: params.runId } }),
  head: () => ({ meta: [{ title: 'Run — Agent Stealth Bench' }] }),
  component: RunDetail,
})

function RunDetail() {
  const { run, events, analysis, metrics } = Route.useLoaderData()
  const baseline = useLastBaseline()
  const [view, setView] = useState<View>('typing')
  const promptState = useLocation({ select: (location) => location.state.asbPrompt })
  const reload = useReload()
  const byId = new Map(analysis.signals.map((s) => [s.id, s]))
  // the run is assessed from one visit: show that visit's page request, not the first one stored
  const assessed = analysis.visits.find((v) => v.assessed)
  const page = (events.find((e) => e.kind === 'server_request' && (!assessed?.id || e.data?._v === assessed.id))?.data ?? null) as ServerRequestData | null
  const otherVisits = analysis.visits.length - 1

  const progress = analysis.progress
  const live = useWatching()({ id: run.id, created_at: run.created_at, state: progress.state })
  const waiting = progress.state === 'waiting'
  // for a run that is over and has something flagged: its findings as a note the owner can paste to their agent
  const summary = (progress.state === 'completed' || progress.state === 'not_completed') && analysis.verdict.flags.length > 0 ? agentSummary(analysis) : null
  useEffect(() => {
    if (!live) return
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') void reload()
    }, 5000)
    return () => clearInterval(id)
  }, [live, reload])

  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-7xl space-y-4 px-4 py-8 sm:px-6">
        <Link to="/dashboard" className="inline-block text-sm text-ink-400 hover:text-ink-100">← Dashboard</Link>

        <div>
          <RunTitleEdit key={run.id} run={run} />
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm text-ink-400" data-run-meta>
            <RunStatusBadge progress={progress} />
            {progress.state !== 'completed' && <span aria-hidden>·</span>}
            {/* local date and time: differs between the server render and hydration */}
            <span suppressHydrationWarning>Created {fullDate(run.created_at)}</span>
          </div>
        </div>

        {waiting && promptState && (
          <div className="rounded-xl border border-signal/30 bg-signal/5 p-4 text-sm" role="status" data-prompt-status={promptState}>
            {promptState === 'copied' ? (
              <strong className="text-signal">Prompt copied. Paste it into your agent to start.</strong>
            ) : (
              <>
                <strong>Automatic copy was unavailable. Select the prompt below and copy it manually.</strong>
                <textarea aria-label="Prompt to copy" readOnly className="input mt-3 block font-mono" rows={5} value={run.prompt} onFocus={(e) => e.currentTarget.select()} />
              </>
            )}
            <p className="mt-1 text-ink-300">Use this task link only for your agent. Start a separate run to try it yourself. Rename the run from the menu next to its title.</p>
          </div>
        )}
        {progress.completionKind && !run.archived_at && (
          <div className="flex flex-wrap items-center gap-4">
            <Link className="btn-primary" to="/dashboard" search={{ compare: run.id }} hash="compare" data-compare-run>Compare this run →</Link>
            <StartRun mode={baseline?.runId === run.id ? 'agent' : 'human'} />
          </div>
        )}

        <div className="grid gap-8 pt-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] xl:gap-10">
          {/* details about the run (what you set up and check), sticky beside what was observed; first on phones */}
          <aside className="lg:sticky lg:top-20 lg:order-2 lg:max-h-[calc(100dvh-6rem)] lg:self-start lg:overflow-y-auto lg:overscroll-contain lg:pl-1" data-run-aside>
            <RunAside key={run.id} run={run} waiting={waiting} />
          </aside>

          <div className="min-w-0 space-y-8 lg:order-1">
            <div>
              <h2 className="font-display text-xl font-semibold">What we observed</h2>
              <p className="mt-1 text-sm text-ink-400">Measured from the visit alone. The title and notes are never used in the assessment.</p>
              <div className="mt-3"><VisitStatus progress={progress} /></div>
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
                {otherVisits > 0 && (
                  <>
                    <dt className="text-ink-500">Visits</dt>
                    <dd className="text-ink-200" data-run-visits={analysis.visits.length}>
                      The link was opened {analysis.visits.length} times. Assessed from the visit that {assessed?.completed ? 'finished the task' : 'got furthest'};{' '}
                      <a href="#sig-other_visits" className="underline decoration-ink-600 underline-offset-2 hover:text-ink-100">see the others</a>.
                    </dd>
                  </>
                )}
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

            {progress.completionKind && (metrics.keys !== null || metrics.moves !== null || metrics.slider) && (
              <section className="card space-y-4 p-4 sm:p-5">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="font-display text-xl font-semibold">How the page was used</h2>
                  <ChartSwitch view={view} onChange={setView} />
                </div>
                <BehaviorChart runs={[{ name: run.title, metrics }]} view={view} />
                {metrics.hiddenWord !== null && (
                  <p className="border-t border-ink-700 pt-3 text-sm leading-relaxed text-ink-300" data-hidden-word={String(metrics.hiddenWord)}>
                    The submitted phrase <strong className="text-ink-100">{metrics.hiddenWord ? 'included' : 'omitted'}</strong> a word present in the markup but invisible on screen.
                    Either version is accepted. <a className="text-signal hover:underline" href="#sig-decoy_word">About this unscored experiment →</a>
                  </p>
                )}
              </section>
            )}

            {byId.get('web_bot_auth')?.evidence?.agent && (
              <p className="rounded-xl border border-info/30 bg-info/5 p-4 text-sm text-ink-200">
                The request declared an agent identity in its headers. The signature and operator are unverified.
                This declaration adds no points. <a href="#sig-web_bot_auth" className="text-signal hover:underline">Inspect the declaration →</a>
              </p>
            )}

            <div className="grid items-start gap-4 xl:grid-cols-[260px_minmax(0,1fr)]">
              <ResultBadge verdict={analysis.verdict} size="lg" />
              <div className="card p-5">
                <h2 className="font-display font-semibold">What the rules found</h2>
                {analysis.verdict.pending ? (
                  <div className="mt-2" data-result-pending>
                    <ResultReasons verdict={analysis.verdict} />
                  </div>
                ) : analysis.verdict.level === null && analysis.verdict.label !== RESULT_UNFINISHED ? (
                  <p className="mt-2 text-sm text-ink-400">Nothing observed yet. Results appear here automatically once the run page is visited.</p>
                ) : (
                  <>
                    <div className="mt-2">
                      <ResultReasons verdict={analysis.verdict} />
                    </div>
                    <details className="mt-3 text-xs text-ink-500" data-result-how>
                      <summary className="cursor-pointer hover:text-ink-300">How is this worked out?</summary>
                      <div className="mt-2">
                        <ResultLadder verdict={analysis.verdict} />
                      </div>
                      <ResultMethod className="mt-3 leading-relaxed" />
                      <div className="mt-3">
                        <ResultScale current={analysis.verdict.level} />
                      </div>
                    </details>
                    {summary && (
                      <p className="mt-3 text-xs text-ink-500" data-agent-note>
                        <CopyButton
                          text={summary}
                          label="Copy these findings as a note for your agent"
                          className="cursor-pointer underline decoration-ink-600 underline-offset-2 hover:text-ink-200"
                        />
                      </p>
                    )}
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
                    <summary className="cursor-pointer px-3 py-2 text-sm flex flex-wrap items-center gap-x-3 gap-y-1">
                      <span className="font-mono text-signal">{e.kind}</span>
                      <span className="text-xs text-ink-500" suppressHydrationWarning>{new Date(e.created_at).toLocaleTimeString()}</span>
                      <span className="text-xs text-ink-400" suppressHydrationWarning>{new TextEncoder().encode(JSON.stringify(e.data)).byteLength.toLocaleString()} bytes</span>
                    </summary>
                    <pre className="max-h-96 overflow-auto border-t border-ink-800 p-3 text-[11px] leading-relaxed text-ink-300">{JSON.stringify(e.data, null, 2)}</pre>
                  </details>
                ))}
              </div>
            </section>
          </div>
        </div>
      </main>
      <SiteFooter />
    </div>
  )
}

type Section = 'notes' | 'prompt'
const SECTION_LABEL: Record<Section, string> = { notes: 'Notes', prompt: 'Prompt' }
const SECTIONS: Section[] = ['notes', 'prompt']

/**
 * The run's notes and prompt. Wide screens: a side column beside the results. Phones and tablets: two
 * equal buttons, each opening its field in a drawer from the bottom, so the page itself never shifts.
 */
function RunAside({ run, waiting }: { run: Parameters<typeof RunFields>[0]['run']; waiting: boolean }) {
  // null until hydrated: the server renders the side column (hidden by CSS on narrow screens)
  const [wide, setWide] = useState<boolean | null>(null)
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)')
    const on = () => setWide(mq.matches)
    on()
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  const [sheet, setSheet] = useState<Section | null>(null)
  // unsaved notes: the drawer shows only their Save / Cancel, no Done
  const [notesDirty, setNotesDirty] = useState(false)
  // what the drawer shows: kept while it slides away after closing
  const [shown, setShown] = useState<Section | null>(null)
  const openSheet = (s: Section) => {
    setShown(s)
    setSheet(s)
  }
  return (
    <>
      <div className="grid grid-cols-2 gap-2 lg:hidden" data-run-aside-buttons>
        {SECTIONS.map((s) => (
          <button
            key={s}
            type="button"
            className={`relative min-w-0 cursor-pointer rounded-lg border px-2 py-2 text-sm font-medium focus-visible:outline-2 focus-visible:outline-signal ${
              s === 'prompt' && waiting ? 'border-transparent bg-signal text-ink-950' : 'border-ink-600 bg-ink-900 text-ink-100 active:bg-ink-800'
            }`}
            aria-haspopup="dialog"
            onClick={() => openSheet(s)}
            data-run-aside-open={s}
          >
            <span className="block truncate">{SECTION_LABEL[s]}</span>
            {s === 'notes' && run.notes && (
              <span className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-signal" aria-label="has notes" data-has-notes />
            )}
          </button>
        ))}
      </div>
      {wide !== false && (
        <div className="hidden space-y-6 lg:block" data-run-aside-body>
          <RunFields run={run} waiting={waiting} />
        </div>
      )}
      {wide === false && (
        <BottomSheet
          open={!!sheet}
          onClose={() => {
            setSheet(null)
            setNotesDirty(false)
          }}
          label={shown ? SECTION_LABEL[shown] : 'Run details'}
          busy={sheet === 'notes' && notesDirty}
        >
          {shown === 'notes' && (
            <RunNotes
              key={String(!!sheet)}
              run={run}
              tall
              onDirty={setNotesDirty}
              onSaved={() => {
                setNotesDirty(false)
                setSheet(null)
              }}
            />
          )}
          {shown === 'prompt' && <RunPrompt prompt={run.prompt} runId={run.id} waiting={waiting} tall />}
        </BottomSheet>
      )}
    </>
  )
}

function SignalRow({ id, result }: { id: string; result?: EvaluatedSignal }) {
  const def = SIGNALS_BY_ID[id]
  const [open, setOpen] = useState(false)
  // linked to (e.g. "Open in run details" from the matrix): open it and highlight it for a moment
  const [target, setTarget] = useState(false)
  useEffect(() => {
    const check = () => {
      if (window.location.hash !== `#sig-${id}`) return
      setOpen(true)
      setTarget(true)
      setTimeout(() => setTarget(false), 1800)
    }
    check()
    window.addEventListener('hashchange', check)
    return () => window.removeEventListener('hashchange', check)
  }, [id])
  const status = result?.status ?? 'na'
  return (
    // scroll-mt: an anchor jump lands below the sticky site header
    <li
      id={`sig-${id}`}
      data-signal={id}
      data-status={status}
      data-target={target || undefined}
      className={`scroll-mt-20 transition-colors duration-700 ${target ? 'bg-signal/10' : ''}`}
    >
      <button className="flex w-full cursor-pointer items-start gap-2 px-3 py-3 text-left hover:bg-ink-850/60 sm:gap-3 sm:px-5" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        <div className="w-20 shrink-0 pt-0.5 sm:w-28"><StatusPill status={status} /></div>
        <div className="min-w-0 flex-1">
          <div className="font-medium">{def.name}</div>
          <div className="text-sm text-ink-400 break-words">
            {result && status !== 'na' && <ObservedLabel />}
            {result?.summary ?? '—'}
          </div>
        </div>
        <span className="flex items-center gap-2 pt-1">
          <span className="hidden sm:inline-flex"><WeightTag def={def} /></span>
          <span className="text-xs text-ink-500" aria-hidden>{open ? '▾' : '▸'}</span>
        </span>
      </button>
      <Collapse open={open}>
        <div className="grid gap-4 px-5 pb-3 text-sm sm:pl-[calc(7.75rem+1.25rem)]">
          <SignalExplainer def={def} showTitle={false} evidence={<EvidenceBox label="Observed in this run" evidence={result?.evidence} />} />
        </div>
      </Collapse>
    </li>
  )
}
