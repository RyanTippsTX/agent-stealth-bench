import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { SIGNALS_BY_CATEGORY, SIGNALS_BY_ID } from '~/lib/signals'
import type { DashboardRun, DashboardSubject } from '~/server/data.functions'
import { RiskBadge, RunStatusBadge, STATUS_STYLE } from './Status'
import { timeAgo } from '~/lib/time'
import { RUN_STATE_LABEL } from '~/lib/run-progress'
import { SignalDialog } from './SignalExplainer'

function InfoIcon() {
  return (
    <svg viewBox="0 0 16 16" className="h-3 w-3 shrink-0" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.5">
      <circle cx="8" cy="8" r="6.5" />
      <path d="M8 7v4.5M8 4.75v.01" strokeLinecap="round" />
    </svg>
  )
}

export function Matrix({
  subjects,
  selectedRun,
  onSelectRun,
  onNewRun,
  onShowPrompt,
  onDelete,
  busySubject,
}: {
  subjects: DashboardSubject[]
  selectedRun: Record<string, string>
  onSelectRun: (subjectId: string, runId: string) => void
  onNewRun: (s: DashboardSubject) => void
  onShowPrompt: (s: DashboardSubject, r: DashboardRun) => void
  onDelete: (s: DashboardSubject) => void
  busySubject: string | null
}) {
  const cats = SIGNALS_BY_CATEGORY.filter((c) => c.signals.length)
  const [openSignal, setOpenSignal] = useState<string | null>(null)
  return (
    <div className="card overflow-hidden">
      <SignalDialog def={openSignal ? SIGNALS_BY_ID[openSignal] : null} onClose={() => setOpenSignal(null)} />
      <div className="overflow-x-auto">
        <table className="border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <th data-matrix-subject-col className="w-44 min-w-44 bg-ink-900 border-b border-ink-700 sm:sticky sm:left-0 sm:z-20 sm:w-auto sm:min-w-[300px]" rowSpan={2}>
                <div className="px-3 py-3 text-left text-xs sm:px-4 font-semibold uppercase tracking-wider text-ink-400">Subject · run</div>
              </th>
              <th className="border-b border-l border-ink-700 bg-ink-900 px-2 text-xs font-semibold uppercase tracking-wider text-ink-400" rowSpan={2}>
                Risk
              </th>
              {cats.map((c) => (
                <th key={c.category} colSpan={c.signals.length} className="border-b border-l border-ink-700 bg-ink-900 px-2 py-2 text-left text-[11px] font-semibold uppercase tracking-wider text-ink-300 whitespace-nowrap" title={c.blurb}>
                  {c.label}
                </th>
              ))}
            </tr>
            <tr>
              {cats.flatMap((c) =>
                c.signals.map((s, i) => (
                  <th key={s.id} className={`border-b border-ink-700 bg-ink-900 align-bottom p-0 ${i === 0 ? 'border-l' : ''}`}>
                    <button
                      type="button"
                      data-signal-header={s.id}
                      aria-haspopup="dialog"
                      aria-label={`${s.name}: what this signal means`}
                      title={`${s.name} (click for details)`}
                      onClick={() => setOpenSignal(s.id)}
                      className="group/sig flex h-40 w-7 cursor-pointer flex-col items-center justify-end gap-1 overflow-hidden pb-2 text-ink-400 hover:bg-ink-850 hover:text-signal focus-visible:bg-ink-850 focus-visible:text-signal focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-signal"
                    >
                      <span className="[writing-mode:vertical-rl] rotate-180 max-h-32 overflow-hidden text-ellipsis whitespace-nowrap text-[11px] font-normal underline decoration-dotted decoration-ink-500 underline-offset-2 group-hover/sig:decoration-signal">
                        {s.name}
                      </span>
                      <InfoIcon />
                    </button>
                  </th>
                )),
              )}
            </tr>
          </thead>
          <tbody>
            {subjects.map((subj) => {
              const run = subj.runs.find((r) => r.id === selectedRun[subj.id]) ?? subj.runs[0]
              const byId = new Map(run?.analysis.signals.map((s) => [s.id, s]) ?? [])
              return (
                <tr key={subj.id} className="group">
                  <td className="w-44 max-w-44 bg-ink-900 group-hover:bg-ink-850 border-b border-ink-800 px-3 py-3 align-top break-words sm:sticky sm:left-0 sm:z-10 sm:w-auto sm:max-w-none sm:px-4">
                    <div className="font-medium leading-snug">{subj.name}</div>
                    {subj.notes && <div className="text-xs text-ink-500 line-clamp-1" title={subj.notes}>{subj.notes}</div>}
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
                              <option key={r.id} value={r.id}>
                                Run {subj.runs.length - i} · {RUN_STATE_LABEL[r.analysis.progress.state]} · {timeAgo(r.created_at)}
                              </option>
                            ))}
                          </select>
                          <RunStatusBadge state={run.analysis.progress.state} title={run.analysis.progress.reached} />
                          <Link to="/runs/$runId" params={{ runId: run.id }} className="text-xs text-signal hover:underline">
                            Details →
                          </Link>
                          <button className="text-xs text-ink-400 hover:text-ink-100" onClick={() => onShowPrompt(subj, run)}>
                            Prompt
                          </button>
                        </>
                      ) : (
                        <span className="text-xs text-ink-500">No runs yet</span>
                      )}
                    </div>
                    {run && run.analysis.progress.state !== 'waiting' && (
                      <div className="mt-1 text-xs text-ink-500" data-run-reached>{run.analysis.progress.reached}</div>
                    )}
                    <div className="mt-2 flex items-center gap-2">
                      <button className="btn-ghost py-1 px-2.5 text-xs" disabled={busySubject === subj.id} onClick={() => onNewRun(subj)}>
                        {busySubject === subj.id ? 'Creating…' : '+ New run'}
                      </button>
                      <button className="btn-danger py-1 px-2 text-xs" onClick={() => onDelete(subj)}>Delete</button>
                    </div>
                  </td>
                  <td className="border-b border-l border-ink-800 px-2 text-center align-middle">
                    {run ? <RiskBadge score={run.analysis.risk.score} label={run.analysis.risk.label} /> : <span className="text-ink-600">—</span>}
                  </td>
                  {cats.flatMap((c) =>
                    c.signals.map((s, i) => {
                      const r = byId.get(s.id)
                      const st = STATUS_STYLE[r?.status ?? 'na']
                      return (
                        <td key={s.id} className={`border-b border-ink-800 p-0.5 text-center align-middle ${i === 0 ? 'border-l' : ''}`}>
                          <div
                            className={`mx-auto grid h-6 w-6 place-items-center rounded-md text-[11px] font-bold ${st.bg} ${st.text}`}
                            title={`${SIGNALS_BY_ID[s.id].name} — ${st.label}\n${r?.summary ?? 'No run yet'}`}
                          >
                            {r ? st.glyph : ''}
                          </div>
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
          <span className={`grid h-4 w-4 place-items-center rounded text-[9px] font-bold ${STATUS_STYLE[k].bg} ${STATUS_STYLE[k].text}`}>{STATUS_STYLE[k].glyph}</span>
          {STATUS_STYLE[k].label}
        </span>
      ))}
      <span className="text-ink-500">· Hover a cell for evidence; click a column name to see how it works.</span>
    </div>
  )
}
