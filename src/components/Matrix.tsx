import { Link, useRouter } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { SIGNALS_BY_CATEGORY, SIGNALS_BY_ID } from '~/lib/signals'
import type { DashboardRun } from '~/server/data.functions'
import { RiskBadge, RunStatusBadge, STATUS_STYLE, StatusGlyph } from './Status'
import { timeAgo } from '~/lib/time'
import { RUN_STATE_LABEL } from '~/lib/run-progress'
import { TierChip } from './TierChip'
import { DeleteRunButton } from './DeleteRunButton'
import { copyText } from './PromptCard'
import { TITLE_MAX } from '~/lib/types'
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

/** Runs × signals, one row per run, newest first, with an "add run" row on top. */
export function Matrix({
  runs,
  fresh,
  onAdd,
  adding,
}: {
  runs: DashboardRun[]
  /** ids of rows created moments ago (highlighted) */
  fresh: ReadonlySet<string>
  onAdd: (title?: string) => Promise<string | null>
  adding: boolean
}) {
  const router = useRouter()
  const cats = SIGNALS_BY_CATEGORY.filter((c) => c.signals.length)
  const signals = cats.flatMap((c) => c.signals)
  const tableRef = useRef<HTMLTableElement>(null)
  const [open, setOpen] = useState<{ signal: string; runId?: string; observed?: ObservedSignal } | null>(null)
  const [hover, setHover] = useState<Hover>(NO_HOVER)
  // roving tabindex: one signal cell is in the tab order, arrow keys move between cells
  const [active, setActive] = useState({ r: 0, c: 0 })
  const ar = Math.min(active.r, Math.max(runs.length - 1, 0))
  const ac = Math.min(active.c, signals.length - 1)

  // while the explainer is open, keep the crosshair on what opened it
  const hl: Hover = open ? { row: open.runId ?? null, col: open.signal } : hover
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
    const last = { r: runs.length - 1, c: signals.length - 1 }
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
    if (e.key !== 'ArrowDown' || !runs.length) return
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
      <ScrollX>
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
              <th data-matrix-run-col className="w-44 min-w-44 bg-ink-900 border-b border-ink-700 sm:sticky sm:left-0 sm:z-20 sm:w-auto sm:min-w-[300px]" rowSpan={2}>
                <div className="px-3 py-3 text-left text-xs sm:px-4 font-semibold uppercase tracking-wider text-ink-400">Run</div>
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
                    className={`border-b border-l border-ink-700 bg-ink-900 px-2 py-2 text-center text-[11px] font-semibold uppercase tracking-wider whitespace-nowrap transition-colors ${on ? 'text-ink-100' : 'text-ink-300'}`}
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
                        className={`group/sig mx-auto flex h-40 w-7 cursor-pointer flex-col items-center justify-end gap-1 overflow-hidden pb-2 focus-visible:text-signal focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-signal ${on ? 'text-signal' : 'text-ink-400'}`}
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
            {runs.map((run, ri) => {
              const runLabel = `${RUN_STATE_LABEL[run.analysis.progress.state]} · ${timeAgo(run.created_at)}`
              const byId = new Map(run.analysis.signals.map((s) => [s.id, s]))
              const rowOn = hl.row === run.id
              const title = run.title
              return (
                <tr key={run.id} data-run-row={run.id} className="group/row">
                  <td
                    data-r={run.id}
                    data-hl={rowOn ? 'row' : undefined}
                    className={`w-44 max-w-44 border-b border-ink-800 px-3 py-3 align-top break-words sm:sticky sm:left-0 sm:z-10 sm:w-auto sm:max-w-none sm:px-4 ${rowOn ? `${HL.line} shadow-[inset_2px_0_0_var(--color-signal)]` : 'bg-ink-900'}`}
                  >
                    <div className="flex items-start gap-2">
                      <div className={`min-w-0 flex-1 font-medium leading-snug ${fresh.has(run.id) ? 'rounded text-signal motion-safe:animate-flash' : ''}`} data-row-title data-fresh={fresh.has(run.id) || undefined}>
                        <Link to="/runs/$runId" params={{ runId: run.id }} className="hover:text-signal">{title}</Link>
                      </div>
                      <DeleteRunButton
                        run={run}
                        label="Delete"
                        className="shrink-0 text-xs text-ink-500 transition-opacity hover:text-red-400 pointer-fine:opacity-0 pointer-fine:group-hover/row:opacity-100 pointer-fine:focus-visible:opacity-100"
                        onDeleted={() => router.invalidate()}
                      />
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-ink-400">
                      <RunStatusBadge state={run.analysis.progress.state} title={run.analysis.progress.reached} />
                      {run.analysis.observed && <TierChip tier={run.analysis.observed.tier} />}
                      {/* relative time differs between the server render and hydration */}
                      <span suppressHydrationWarning>{timeAgo(run.created_at)}</span>
                    </div>
                    {run.notes && <div className="mt-1 truncate text-xs text-ink-500" title={run.notes} data-row-notes>{run.notes}</div>}
                    {run.analysis.progress.state === 'waiting' && <WaitingActions prompt={run.prompt} />}
                  </td>
                  <td
                    data-r={run.id}
                    data-hl={rowOn ? 'row' : undefined}
                    className={`border-b border-l border-ink-800 px-2 text-center align-middle ${rowOn ? HL.line : ''}`}
                  >
                    <RiskBadge score={run.analysis.risk.score} label={run.analysis.risk.label} />
                  </td>
                  {cats.flatMap((c) =>
                    c.signals.map((s, i) => {
                      const r = byId.get(s.id)
                      const st = STATUS_STYLE[r?.status ?? 'na']
                      const ci = signals.indexOf(s)
                      const line = lineCls(run.id, s.id)
                      const name = SIGNALS_BY_ID[s.id].name
                      return (
                        <td
                          key={s.id}
                          data-r={run.id}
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
                            title={`${name} — ${st.label}\n${r?.summary ?? 'Not observed yet'}`}
                            onClick={() =>
                              setOpen({
                                signal: s.id,
                                runId: run.id,
                                observed: { runTitle: title, runLabel, runId: run.id, result: r },
                              })
                            }
                            onFocus={() => setActive({ r: ri, c: ci })}
                            onKeyDown={(e) => onCellKey(e, ri, ci)}
                            className="mx-auto grid h-8 w-7 cursor-pointer place-items-center focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-signal"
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
            <AddRow span={signals.length + 1} onAdd={onAdd} adding={adding} empty={!runs.length} />
          </tbody>
        </table>
      </ScrollX>
    </div>
  )
}

/**
 * Horizontal scroller for the matrix that shows when there's more to either side: a fade on that edge
 * (the left one starts where the sticky run column ends) with a button that pages the table over.
 */
function ScrollX({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null)
  const [edge, setEdge] = useState({ left: false, right: false, inset: 0 })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => {
      const runCol = el.querySelector('[data-matrix-run-col]')
      const inset = runCol ? Math.max(0, runCol.getBoundingClientRect().right - el.getBoundingClientRect().left) : 0
      const next = { left: el.scrollLeft > 1, right: el.scrollLeft + el.clientWidth < el.scrollWidth - 1, inset: Math.round(inset) }
      setEdge((e) => (e.left === next.left && e.right === next.right && e.inset === next.inset ? e : next))
    }
    update()
    el.addEventListener('scroll', update, { passive: true })
    const ro = new ResizeObserver(update)
    ro.observe(el)
    if (el.firstElementChild) ro.observe(el.firstElementChild)
    return () => {
      el.removeEventListener('scroll', update)
      ro.disconnect()
    }
  }, [])
  const page = (dir: 1 | -1) => {
    const el = ref.current
    if (el) el.scrollBy({ left: dir * Math.max(200, (el.clientWidth - edge.inset) * 0.8), behavior: 'smooth' })
  }
  const btn =
    'pointer-events-auto mt-28 grid h-8 w-8 place-items-center rounded-full border border-ink-600 bg-ink-800 text-ink-200 shadow-lg shadow-black/40 hover:border-signal hover:text-signal'
  return (
    <div className="relative">
      <div ref={ref} className="overflow-x-auto" data-matrix-scroll>
        {children}
      </div>
      <div
        aria-hidden={!edge.left}
        className={`pointer-events-none absolute inset-y-0 z-30 flex w-14 justify-start bg-linear-to-r from-ink-900 via-ink-900/70 to-transparent pl-2 transition-opacity ${edge.left ? 'opacity-100' : 'opacity-0'}`}
        style={{ left: edge.inset }}
      >
        {edge.left && (
          <button type="button" className={btn} onClick={() => page(-1)} aria-label="Scroll the matrix left" data-matrix-scroll-left>
            ‹
          </button>
        )}
      </div>
      <div
        aria-hidden={!edge.right}
        className={`pointer-events-none absolute inset-y-0 right-0 z-30 flex w-14 justify-end bg-linear-to-l from-ink-900 via-ink-900/70 to-transparent pr-2 transition-opacity ${edge.right ? 'opacity-100' : 'opacity-0'}`}
      >
        {edge.right && (
          <button type="button" className={btn} onClick={() => page(1)} aria-label="Scroll the matrix right" data-matrix-scroll-right>
            ›
          </button>
        )}
      </div>
    </div>
  )
}

/** While a run waits for its first visit: copy its prompt for an agent. */
function WaitingActions({ prompt }: { prompt: string }) {
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle')
  return (
    <div className="mt-2 flex items-center gap-2" data-waiting-actions>
      <button
        type="button"
        className="btn-primary w-28 justify-center py-1 px-2.5 text-xs"
        data-copy-row-prompt
        onClick={async () => {
          const ok = await copyText(prompt)
          setCopied(ok ? 'copied' : 'failed')
          setTimeout(() => setCopied('idle'), 2000)
        }}
      >
        {copied === 'copied' ? 'Copied ✓' : copied === 'failed' ? 'Copy failed' : 'Copy prompt'}
      </button>
    </div>
  )
}

/**
 * Experiment B: a spreadsheet-style "next row" at the bottom of the matrix. Click it, type a name (optional), Enter adds the run and keeps the field open for the
 * next one; Escape or clicking away with it empty closes it.
 */
function AddRow({ span, onAdd, adding, empty }: { span: number; onAdd: (title?: string) => Promise<string | null>; adding: boolean; empty: boolean }) {
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (editing) inputRef.current?.focus()
  }, [editing])
  const submit = async () => {
    if (adding) return
    const id = await onAdd(title)
    if (id) setTitle('')
    inputRef.current?.focus()
  }
  return (
    <tr data-add-row>
      <td className="h-14 w-44 max-w-44 border-b border-ink-800 bg-ink-900 px-3 align-middle sm:sticky sm:left-0 sm:z-10 sm:w-auto sm:max-w-none sm:px-4">
        {editing ? (
          <input
            ref={inputRef}
            className="input h-9 w-full py-1 text-sm"
            value={title}
            maxLength={TITLE_MAX}
            placeholder={adding ? 'Adding…' : 'Name it (optional), Enter to add'}
            autoComplete="off"
            data-add-row-input
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                void submit()
              } else if (e.key === 'Escape') {
                setTitle('')
                setEditing(false)
              }
            }}
            onBlur={() => {
              if (!title.trim()) setEditing(false)
            }}
          />
        ) : (
          <button
            type="button"
            className="flex h-9 w-full cursor-pointer items-center gap-2 rounded-lg border border-dashed border-ink-700 px-3 text-left text-sm text-ink-400 hover:border-signal/60 hover:text-signal"
            data-add-row-button
            onClick={() => setEditing(true)}
          >
            <span aria-hidden>+</span> Add run
          </button>
        )}
      </td>
      <td colSpan={span} className="h-14 border-b border-l border-ink-800 px-4 text-left align-middle text-xs text-ink-500">
        {empty ? 'No runs yet. Each run gets its own prompt and private page; nothing starts until the link is opened.' : ''}
      </td>
    </tr>
  )
}
