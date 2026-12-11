import { Link } from '@tanstack/react-router'
import { SIGNALS_BY_CATEGORY, SIGNALS_BY_ID } from '~/lib/signals'
import type { DashboardRun, DashboardSubject } from '~/server/data.functions'
import { RiskBadge, RunStatusBadge, STATUS_STYLE } from './Status'
import { timeAgo } from '~/lib/time'
import { RUN_STATE_LABEL } from '~/lib/run-progress'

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
  return (
    <div className="card overflow-hidden">
      <div className="overflow-x-auto">
        <table className="border-separate border-spacing-0 text-sm">
          <thead>
            <tr>
              <th className="sticky left-0 z-20 bg-ink-900 border-b border-ink-700 min-w-[300px]" rowSpan={2}>
                <div className="px-4 py-3 text-left text-xs font-semibold uppercase tracking-wider text-ink-400">Subject · run</div>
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
                  <th key={s.id} className={`border-b border-ink-700 bg-ink-900 align-bottom ${i === 0 ? 'border-l' : ''}`}>
                    <div className="h-40 w-7 flex items-end justify-center pb-2 overflow-hidden">
                      <span className="[writing-mode:vertical-rl] rotate-180 max-h-36 overflow-hidden text-ellipsis text-[11px] font-normal text-ink-400 whitespace-nowrap" title={`${s.name}: ${s.how}`}>
                        {s.name}
                      </span>
                    </div>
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
                  <td className="sticky left-0 z-10 bg-ink-900 group-hover:bg-ink-850 border-b border-ink-800 px-4 py-3 align-top">
                    <div className="font-medium leading-snug">{subj.name}</div>
                    {subj.notes && <div className="text-xs text-ink-500 line-clamp-1" title={subj.notes}>{subj.notes}</div>}
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      {subj.runs.length > 0 && run ? (
                        <>
                          <select
                            aria-label="Pick run"
                            className="rounded-md border border-ink-700 bg-ink-950 px-1.5 py-1 text-xs text-ink-200"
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
      <span className="text-ink-500">· Hover a cell for evidence, a column for how it works.</span>
    </div>
  )
}
