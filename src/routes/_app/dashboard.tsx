import { Link, createFileRoute } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useRef, useState } from 'react'
import { getDashboard, setRunArchived, type DashboardRun } from '~/server/data.functions'
import { useDeleteRun } from '~/components/DeleteRunButton'
import { RowMenu } from '~/components/RowMenu'
import { runTime } from '~/lib/time'
import { StartRun } from '~/components/StartRun'
import { PersonalComparison } from '~/components/Comparison'
import { SiteHeader, SiteFooter } from '~/components/SiteHeader'
import { LiveBadge, Matrix, ViewToggle, useMatrixView } from '~/components/Matrix'
import { HoverTip } from '~/components/HoverTip'
import { useLiveRefresh } from '~/hooks/useLiveRefresh'
import { copyText } from '~/components/PromptCard'
import { RunStatusBadge } from '~/components/Status'
import { useReload } from '~/hooks/useReload'
import { useNewRun } from '~/hooks/useNewRun'
import { noteCopied, useWatching } from '~/lib/watch'
import { SIGNALS } from '~/lib/signals'
import { TITLE_MAX } from '~/lib/types'

export const Route = createFileRoute('/_app/dashboard')({
  validateSearch: (search): { compare?: string } => ({ compare: typeof search.compare === 'string' ? search.compare : undefined }),
  loader: () => getDashboard(),
  head: () => ({ meta: [{ title: 'Dashboard — Agent Stealth Bench' }] }),
  component: Dashboard,
})

function Dashboard() {
  const data = Route.useLoaderData()
  const { compare } = Route.useSearch()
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

  // in the user's order (the server sends them that way)
  const active = data.runs.filter((r) => !r.archived_at)
  // newest first, so the oldest is at the bottom
  const archived = data.runs.filter((r) => r.archived_at).sort((a, b) => b.created_at.localeCompare(a.created_at))

  // Live updates while any run is in flight (or was just created and is waiting for its first visit).
  const watching = useWatching()
  const inFlight = active.some((r) => watching({ id: r.id, created_at: r.created_at, state: r.analysis.progress.state }))
  useLiveRefresh(inFlight)
  const { view, pref, setView } = useMatrixView()

  return (
    <div className="min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-10">
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h1 className="font-display text-3xl font-semibold tracking-tight">Dashboard</h1>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-ink-300">
                Your runs are stored on the server. Clearing this browser’s cookie removes your access.
                Delete a run from its menu to remove its data. <Link to="/privacy" className="text-signal hover:underline">Privacy details</Link>
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm text-ink-300">Create a separate baseline</span>
              <StartRun mode="human" />
            </div>
          </div>
          <StartCard runs={data.runs} onAdd={addRun} busy={busy} error={error} />
        </div>

        <PersonalComparison key={compare ?? 'recent'} runs={active} selected={compare} />

        <section className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <h2 className="font-display text-xl font-semibold">Detection matrix</h2>
              {inFlight && <LiveBadge />}
            </div>
            {active.length > 0 && (
              <div className="flex items-center gap-2">
                {/* phones always get compact, so no switch there */}
                <ViewToggle value={pref} onChange={setView} className="hidden sm:inline-flex" />
                <HoverTip tip="Open the full matrix on its own page">
                  <Link
                    to="/dashboard/matrix"
                    aria-label="Open the full matrix on its own page"
                    className="grid h-[30px] w-[30px] place-items-center rounded-lg border border-ink-700 text-ink-400 hover:border-ink-500 hover:text-ink-100 focus-visible:outline-2 focus-visible:outline-signal"
                    data-matrix-fullpage
                  >
                    <ExpandIcon />
                  </Link>
                </HoverTip>
              </div>
            )}
          </div>
          {active.length ? (
            <Matrix runs={active} fresh={fresh} onAdd={addRun} view={view} />
          ) : (
            <div className="rounded-2xl border border-dashed border-ink-600 px-6 py-12 text-center" data-empty-runs>
              <p className="font-medium text-ink-200">No runs yet</p>
              <p className="mx-auto mt-1 max-w-md text-sm text-ink-500">
                Test an agent or try the task yourself. Compare up to {SIGNALS.length} signals for each visit.{' '}
                <Link to="/benchmarks" className="text-signal hover:underline">Explore public examples →</Link>
              </p>
            </div>
          )}
        </section>

        {archived.length > 0 && <Archive runs={archived} />}
      </main>
      <SiteFooter />
    </div>
  )
}

/**
 * A step-by-step card for testing an agent. 1) name the run and create it, 2) copy its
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
              const ok = await copyText(current.prompt)
              if (ok) noteCopied(current.id)
              setCopied(ok ? 'copied' : 'failed')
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
                    <RunStatusBadge progress={current.analysis.progress} />
                    <span className="truncate text-ink-400">{state === 'completed' ? 'See the matrix below.' : 'Results are filling in below.'}</span>
                  </>
                )}
              </>
            ) : (
              <span className="text-ink-500">Start a new chat with any AI agent.</span>
            )}
          </div>
          <p className="mt-2 text-xs text-ink-500">Results stream in below as the agent works. No need to refresh.</p>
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

/**
 * Archived runs, kept out of the way (run, created, completed, stealth score, result): a quiet, centered "Archived runs" toggle under the matrix that opens a
 * plain table (no card, small dim text), as wide as its content and centered under the matrix.
 * Newest first; each row's ⋯ menu has Unarchive (back to the bottom of the matrix) and Delete.
 */
const ARCHIVE_PAGE = 20

function Archive({ runs }: { runs: DashboardRun[] }) {
  const [open, setOpen] = useState(false)
  // 20 at a time; "Load more" adds the next 20
  const [shown, setShown] = useState(ARCHIVE_PAGE)
  const th = 'py-2 pr-4 text-left text-[11px] font-medium uppercase tracking-wider whitespace-nowrap text-ink-500 sm:pr-8'
  return (
    <section className="-mt-2 flex flex-col items-center" data-archive>
      <button
        type="button"
        className="inline-flex cursor-pointer items-center gap-1.5 rounded text-sm text-ink-400 hover:text-ink-100 focus-visible:outline-2 focus-visible:outline-signal"
        aria-expanded={open}
        aria-controls="archived-runs"
        onClick={() => setOpen((o) => !o)}
        data-archive-toggle
      >
        <svg viewBox="0 0 16 16" className={`h-3 w-3 transition-transform ${open ? 'rotate-90' : ''}`} fill="currentColor" aria-hidden>
          <path d="M6 3.5 10.5 8 6 12.5z" />
        </svg>
        Archived runs
      </button>
      {open && (
        <table id="archived-runs" className="mt-3 text-sm">
          <thead className="border-b border-ink-800/70">
            <tr>
              <th className={`${th} pl-1`}>Run</th>
              {/* phones leave out the dates */}
              <th className={`${th} hidden sm:table-cell`}>Created</th>
              <th className={`${th} hidden sm:table-cell`}>Completed</th>
              {/* two lines on phones, so the column stays as narrow as its number */}
              <th className={`${th} text-right max-sm:whitespace-normal`}>Stealth Score</th>
              <th className={th}>Result</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody className="divide-y divide-ink-800/70 border-b border-ink-800/70">
            {runs.slice(0, shown).map((r) => (
              <ArchivedRun key={r.id} run={r} />
            ))}
          </tbody>
        </table>
      )}
      {open && runs.length > shown && (
        <button
          type="button"
          className="mt-3 cursor-pointer rounded-md border border-ink-700 px-3 py-1 text-xs text-ink-300 hover:border-ink-500 hover:text-ink-100 focus-visible:outline-2 focus-visible:outline-signal"
          onClick={() => setShown((n) => n + ARCHIVE_PAGE)}
          data-archive-more
        >
          Load more
        </button>
      )}
    </section>
  )
}

function ArchivedRun({ run }: { run: DashboardRun }) {
  const reload = useReload()
  const setArchived = useServerFn(setRunArchived)
  const { open: openDelete, dialog } = useDeleteRun(run, reload)
  const { verdict } = run.analysis
  const td = 'py-2 pr-4 text-xs whitespace-nowrap text-ink-500 sm:pr-8'
  return (
    <tr data-archived-run={run.id}>
      <td className="py-2 pr-4 pl-1 sm:pr-8">
        <Link to="/runs/$runId" params={{ runId: run.id }} className="block max-w-64 min-w-32 truncate sm:min-w-40 text-ink-300 hover:text-signal">
          {run.title}
        </Link>
        <div className="mt-1"><RunStatusBadge progress={run.analysis.progress} /></div>
      </td>
      <td className={`${td} hidden sm:table-cell`} data-archived-created suppressHydrationWarning>
        {runTime(run.created_at)}
      </td>
      <td className={`${td} hidden sm:table-cell`} data-archived-completed suppressHydrationWarning>
        {run.completed_at ? runTime(run.completed_at) : '—'}
      </td>
      <td className={`${td} text-right tabular-nums`} data-archived-score>
        {verdict.score ?? '—'}
      </td>
      <td className={`${td} max-sm:whitespace-normal`} title={verdict.level === null ? undefined : verdict.meaning} data-archived-result>
        {verdict.level === null && !verdict.pending ? '—' : verdict.label}
      </td>
      <td className="py-2 text-right">
        <RowMenu
          label={`More actions for ${run.title}`}
          items={[
            {
              label: 'Unarchive',
              data: 'data-unarchive-run',
              onSelect: async () => {
                try {
                  await setArchived({ data: { runId: run.id, archived: false } })
                  await reload()
                } catch (e) {
                  alert(e instanceof Error ? e.message : String(e))
                }
              },
            },
            { label: 'Delete run…', onSelect: openDelete, danger: true, data: 'data-delete-run' },
          ]}
        />
        {dialog}
      </td>
    </tr>
  )
}

function ExpandIcon() {
  return (
    <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M9.5 2.5h4v4M13.5 2.5 9 7M6.5 13.5h-4v-4M2.5 13.5 7 9" />
    </svg>
  )
}
