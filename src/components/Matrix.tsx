import { Link } from '@tanstack/react-router'
import { useRef, useState } from 'react'
import { SIGNALS_BY_CATEGORY, SIGNALS_BY_ID } from '~/lib/signals'
import type { DashboardRun, DashboardSubject } from '~/server/data.functions'
import { RiskBadge, RunStatusBadge, STATUS_STYLE, StatusGlyph } from './Status'
import { timeAgo } from '~/lib/time'
import { RUN_STATE_LABEL } from '~/lib/run-progress'
import { TierChip } from './TierChip'
import { pathOf, setupSubtitle, setupTitle } from '~/lib/suggestions'
import { SignalDialog, type ObservedSignal } from './SignalExplainer'

function InfoIcon() {
  return (
    <svg viewBox="0 0 16 16" className="h-3 w-3 shrink-0" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.5">
      <circle cx="8" cy="8" r="6.5" />
      <path d="M8 7v4.5M8 4.75v.01" strokeLinecap="round" />
    </svg>
  )
}

type Hover = { row: string | null; col: string | null }
const NO_HOVER: Hover = { row: null, col: null }

/** Crosshair look: a subtle opaque tint for the hovered row/column, a ringed cell where they cross. */
const HL = {
  line: 'bg-ink-800',
  cross: 'bg-ink-700 inset-ring inset-ring-signal/45',
} as const

export function Matrix({
  subjects,
  selectedRun,
  onSelectRun,
  onRunAgain,
  onDuplicate,
  onDelete,
  busySubject,
}: {
  subjects: DashboardSubject[]
  selectedRun: Record<string, string>
  onSelectRun: (subjectId: string, runId: string) => void
  /** a fresh run of the same setup, appended to its history */
  onRunAgain: (s: DashboardSubject) => void
  /** a separate setup starting from this one's labels */
  onDuplicate: (s: DashboardSubject) => void
  onDelete: (s: DashboardSubject) => void
  busySubject: string | null
}) {
  const cats = SIGNALS_BY_CATEGORY.filter((c) => c.signals.length)
  const signals = cats.flatMap((c) => c.signals)
  const tableRef = useRef<HTMLTableElement>(null)
  const [open, setOpen] = useState<{ signal: string; subjectId?: string; observed?: ObservedSignal } | null>(null)
  const [hover, setHover] = useState<Hover>(NO_HOVER)
  // roving tabindex: one signal cell is in the tab order, arrow keys move between cells
  const [active, setActive] = useState({ r: 0, c: 0 })
  const ar = Math.min(active.r, Math.max(subjects.length - 1, 0))
  const ac = Math.min(active.c, signals.length - 1)

  // while the explainer is open, keep the crosshair on what opened it
  const hl: Hover = open ? { row: open.subjectId ?? null, col: open.signal } : hover
  const lineCls = (row: string | null, col: string | null) => {
    const r = row !== null && row === hl.row
    const c = col !== null && col === hl.col
    return r && c ? 'cross' : r ? 'row' : c ? 'col' : undefined
  }

  // One delegated handler for mouse and keyboard focus: every highlightable cell carries data-r / data-c.
  const track = (e: React.SyntheticEvent) => {
    const cell = (e.target as Element).closest<HTMLElement>('td, th')
    const next = { row: cell?.dataset.r ?? null, col: cell?.dataset.c ?? null }
    setHover((h) => (h.row === next.row && h.col === next.col ? h : next))
  }
  const clear = () => setHover(NO_HOVER)

  const focusCell = (r: number, c: number) => {
    tableRef.current?.querySelector<HTMLElement>(`[data-cell="${r}:${c}"]`)?.focus()
  }
  const onCellKey = (e: React.KeyboardEvent, r: number, c: number) => {
    const last = { r: subjects.length - 1, c: signals.length - 1 }
    const to: Record<string, [number, number] | undefined> = {
      ArrowLeft: [r, Math.max(c - 1, 0)],
      ArrowRight: [r, Math.min(c + 1, last.c)],
      ArrowUp: [r - 1, c],
      ArrowDown: [Math.min(r + 1, last.r), c],
      Home: [r, 0],
      End: [r, last.c],
    }
    const t = to[e.key]
    if (!t) return
    e.preventDefault()
    if (t[0] < 0) {
      tableRef.current?.querySelector<HTMLElement>(`[data-signal-header="${signals[c].id}"]`)?.focus()
      return
    }
    setActive({ r: t[0], c: t[1] })
    focusCell(t[0], t[1])
  }
  const onHeaderKey = (e: React.KeyboardEvent, c: number) => {
    if (e.key !== 'ArrowDown' || !subjects.length) return
    e.preventDefault()
    setActive({ r: 0, c })
    focusCell(0, c)
  }

  return (
    <div className="card overflow-hidden">
      <SignalDialog
        def={open ? SIGNALS_BY_ID[open.signal] : null}
        observed={open?.observed}
        onClose={() => setOpen(null)}
      />
      <div className="overflow-x-auto">
        <table
          ref={tableRef}
          data-matrix
          className="border-separate border-spacing-0 text-sm"
          onMouseOver={track}
          onMouseLeave={clear}
          onFocus={track}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) clear()
          }}
        >
          <thead>
            <tr>
              <th data-matrix-subject-col className="w-44 min-w-44 bg-ink-900 border-b border-ink-700 sm:sticky sm:left-0 sm:z-20 sm:w-auto sm:min-w-[300px]" rowSpan={2}>
                <div className="px-3 py-3 text-left text-xs sm:px-4 font-semibold uppercase tracking-wider text-ink-400">Test · run</div>
              </th>
              <th className="border-b border-l border-ink-700 bg-ink-900 px-2 text-xs font-semibold uppercase tracking-wider text-ink-400" rowSpan={2}>
                Risk
              </th>
              {cats.map((c) => {
                const on = c.signals.some((s) => s.id === hl.col)
                return (
                  <th
                    key={c.category}
                    colSpan={c.signals.length}
                    className={`border-b border-l border-ink-700 bg-ink-900 px-2 py-2 text-left text-[11px] font-semibold uppercase tracking-wider whitespace-nowrap transition-colors ${on ? 'text-ink-100' : 'text-ink-300'}`}
                    title={c.blurb}
                  >
                    {c.label}
                  </th>
                )
              })}
            </tr>
            <tr>
              {cats.flatMap((c) =>
                c.signals.map((s, i) => {
                  const on = hl.col === s.id
                  const ci = signals.indexOf(s)
                  return (
                    <th
                      key={s.id}
                      data-c={s.id}
                      data-hl={on ? 'col' : undefined}
                      className={`border-b border-ink-700 align-bottom p-0 ${i === 0 ? 'border-l' : ''} ${on ? `${HL.line} shadow-[inset_0_-2px_0_var(--color-signal)]` : 'bg-ink-900'}`}
                    >
                      <button
                        type="button"
                        data-signal-header={s.id}
                        aria-haspopup="dialog"
                        aria-label={`${s.name}: what this signal means`}
                        title={`${s.name} (click for details)`}
                        onClick={() => setOpen({ signal: s.id })}
                        onKeyDown={(e) => onHeaderKey(e, ci)}
                        className={`group/sig flex h-40 w-7 cursor-pointer flex-col items-center justify-end gap-1 overflow-hidden pb-2 focus-visible:text-signal focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-signal ${on ? 'text-signal' : 'text-ink-400'}`}
                      >
                        <span className={`[writing-mode:vertical-rl] rotate-180 max-h-32 overflow-hidden text-ellipsis whitespace-nowrap text-[11px] font-normal underline decoration-dotted underline-offset-2 ${on ? 'decoration-signal' : 'decoration-ink-500'}`}>
                          {s.name}
                        </span>
                        <InfoIcon />
                      </button>
                    </th>
                  )
                }),
              )}
            </tr>
          </thead>
          <tbody>
            {subjects.map((subj, ri) => {
              const runIdx = Math.max(subj.runs.findIndex((r) => r.id === selectedRun[subj.id]), 0)
              const run = subj.runs[runIdx] as DashboardRun | undefined
              const runLabel = run
                ? `Run ${subj.runs.length - runIdx} · ${RUN_STATE_LABEL[run.analysis.progress.state]} · ${timeAgo(run.created_at)}`
                : ''
              const byId = new Map(run?.analysis.signals.map((s) => [s.id, s]) ?? [])
              const rowOn = hl.row === subj.id
              const title = setupTitle(subj)
              const subtitle = setupSubtitle(subj)
              return (
                <tr key={subj.id} data-subject-row={subj.id}>
                  <td
                    data-r={subj.id}
                    data-hl={rowOn ? 'row' : undefined}
                    className={`w-44 max-w-44 border-b border-ink-800 px-3 py-3 align-top break-words sm:sticky sm:left-0 sm:z-10 sm:w-auto sm:max-w-none sm:px-4 ${rowOn ? `${HL.line} shadow-[inset_2px_0_0_var(--color-signal)]` : 'bg-ink-900'}`}
                  >
                    <div className="font-medium leading-snug" data-row-title>
                      {run ? (
                        <Link to="/runs/$runId" params={{ runId: run.id }} className="hover:text-signal">{title}</Link>
                      ) : (
                        title
                      )}
                    </div>
                    {subtitle && <div className="text-xs text-ink-400" data-row-subtitle>{subtitle}</div>}
                    {run?.analysis.observed && (
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-ink-400">
                        <TierChip tier={run.analysis.observed.tier} />
                        {run.analysis.reportedTool && <span>{run.analysis.reportedTool}</span>}
                      </div>
                    )}
                    {subj.notes && <div className="text-xs text-ink-500 line-clamp-1" title={subj.notes}>{subj.notes}</div>}
                    {pathOf(subj) === 'ai' && subj.agent && (
                      <Link to="/products/$agent" params={{ agent: subj.agent }} data-report-link className="mt-1 inline-block text-xs text-signal hover:underline">
                        Report + skill →
                      </Link>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {subj.runs.length > 0 && run ? (
                        <>
                          <select
                            aria-label="Pick run"
                            className="max-w-full rounded-md border border-ink-700 bg-ink-950 px-1.5 py-1 text-xs text-ink-200"
                            value={run.id}
                            onChange={(e) => onSelectRun(subj.id, e.target.value)}
                          >
                            {subj.runs.map((r, i) => (
                              // relative time differs between the server render and hydration
                              <option key={r.id} value={r.id} suppressHydrationWarning>
                                {`Run ${subj.runs.length - i} · ${RUN_STATE_LABEL[r.analysis.progress.state]} · ${timeAgo(r.created_at)}`}
                              </option>
                            ))}
                          </select>
                          <RunStatusBadge state={run.analysis.progress.state} title={run.analysis.progress.reached} />
                          <Link to="/runs/$runId" params={{ runId: run.id }} className="text-xs text-signal hover:underline">
                            Details →
                          </Link>
                        </>
                      ) : (
                        <span className="text-xs text-ink-500">No runs yet</span>
                      )}
                    </div>
                    {run && run.analysis.progress.state !== 'waiting' && (
                      <div className="mt-1 text-xs text-ink-500" data-run-reached>{run.analysis.progress.reached}</div>
                    )}
                    <div className="mt-2 flex items-center gap-2">
                      <button className="btn-ghost py-1 px-2.5 text-xs" data-run-again disabled={!!busySubject} onClick={() => onRunAgain(subj)}>
                        {busySubject === subj.id ? 'Starting…' : 'Run again'}
                      </button>
                      <button className="text-xs text-ink-400 hover:text-ink-100" data-duplicate onClick={() => onDuplicate(subj)}>Duplicate & edit</button>
                      <button className="btn-danger py-1 px-2 text-xs" onClick={() => onDelete(subj)}>Delete</button>
                    </div>
                  </td>
                  <td
                    data-r={subj.id}
                    data-hl={rowOn ? 'row' : undefined}
                    className={`border-b border-l border-ink-800 px-2 text-center align-middle ${rowOn ? HL.line : ''}`}
                  >
                    {run ? <RiskBadge score={run.analysis.risk.score} label={run.analysis.risk.label} /> : <span className="text-ink-600">—</span>}
                  </td>
                  {cats.flatMap((c) =>
                    c.signals.map((s, i) => {
                      const r = byId.get(s.id)
                      const st = STATUS_STYLE[r?.status ?? 'na']
                      const ci = signals.indexOf(s)
                      const line = lineCls(subj.id, s.id)
                      const name = SIGNALS_BY_ID[s.id].name
                      return (
                        <td
                          key={s.id}
                          data-r={subj.id}
                          data-c={s.id}
                          data-hl={line}
                          className={`border-b border-ink-800 p-0 text-center align-middle ${i === 0 ? 'border-l' : ''} ${line === 'cross' ? HL.cross : line ? HL.line : ''}`}
                        >
                          <button
                            type="button"
                            data-cell={`${ri}:${ci}`}
                            data-signal-cell={s.id}
                            tabIndex={ri === ar && ci === ac ? 0 : -1}
                            aria-haspopup="dialog"
                            aria-label={`${name}, ${title}: ${st.label}. Show details`}
                            title={`${name} — ${st.label}\n${r?.summary ?? 'No run yet'}`}
                            onClick={() =>
                              setOpen({
                                signal: s.id,
                                subjectId: subj.id,
                                observed: run ? { subjectName: title, runLabel, runId: run.id, result: r } : undefined,
                              })
                            }
                            onFocus={() => setActive({ r: ri, c: ci })}
                            onKeyDown={(e) => onCellKey(e, ri, ci)}
                            className="grid h-8 w-7 cursor-pointer place-items-center focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-signal"
                          >
                            <span className={`grid h-6 w-6 place-items-center rounded-md text-[11px] font-bold ${st.bg} ${st.text}`} aria-hidden>
                              {r ? <StatusGlyph status={r.status} /> : ''}
                            </span>
                          </button>
                        </td>
                      )
                    }),
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}

export function Legend() {
  return (
    <div className="flex flex-wrap items-center gap-3 text-xs text-ink-400">
      {(['pass', 'warn', 'fail', 'info', 'na'] as const).map((k) => (
        <span key={k} className="inline-flex items-center gap-1.5">
          <span className={`grid h-4 w-4 place-items-center rounded text-[9px] font-bold ${STATUS_STYLE[k].bg} ${STATUS_STYLE[k].text}`}><StatusGlyph status={k} /></span>
          {STATUS_STYLE[k].label}
        </span>
      ))}
      <span className="text-ink-500">· Click a cell for that run's evidence, or a column name to see how the signal works.</span>
    </div>
  )
}
