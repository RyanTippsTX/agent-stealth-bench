import { Link, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { SIGNALS_BY_CATEGORY, SIGNALS_BY_ID, type SignalStatus } from '~/lib/signals'
import { setRunPlacement, updateRun, type DashboardRun } from '~/server/data.functions'
import { RiskBadge, RunStatusBadge, STATUS_STYLE, StatusGlyph } from './Status'
import { runTime, timeAgo } from '~/lib/time'
import { RUN_STATE_LABEL } from '~/lib/run-progress'
import { useDeleteRun } from './DeleteRunButton'
import { RowMenu } from './RowMenu'
import { copyText } from './PromptCard'
import { TITLE_MAX } from '~/lib/types'
import { SignalDialog, type ObservedSignal } from './SignalExplainer'

function InfoIcon({ className = 'h-3 w-3' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={`${className} shrink-0`} aria-hidden fill="none" stroke="currentColor" strokeWidth="1.5">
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

/** Runs × signals, one row per run, oldest first, with an "add run" row at the bottom. */
export function Matrix({
  runs: newestFirst,
  fresh,
  onAdd,
}: {
  runs: DashboardRun[]
  /** ids of rows created moments ago (highlighted) */
  fresh: ReadonlySet<string>
  onAdd: (title?: string) => Promise<string | null>
}) {
  const router = useRouter()
  // pinned runs first (most recently pinned on top), then the rest oldest first
  const at = (d: string | null) => (d ? new Date(d).getTime() : 0)
  const runs = [
    ...newestFirst.filter((r) => r.pinned_at).sort((a, b) => at(b.pinned_at) - at(a.pinned_at)),
    ...newestFirst.filter((r) => !r.pinned_at).reverse(),
  ]
  const cats = SIGNALS_BY_CATEGORY.filter((c) => c.signals.length)
  const signals = cats.flatMap((c) => c.signals)
  const tableRef = useRef<HTMLTableElement>(null)
  const [open, setOpen] = useState<{ signal: string; runId?: string; observed?: ObservedSignal } | null>(null)
  const [tip, setTip] = useState<CellTipData | null>(null)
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
      {tip && <CellTip tip={tip} onGone={() => setTip(null)} />}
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
              <th data-matrix-run-col className="w-44 min-w-44 bg-ink-900 border-r border-b border-ink-700 sm:sticky sm:left-0 sm:z-20 sm:w-auto sm:min-w-[280px]" rowSpan={2}>
                <div className="px-3 py-3 text-left text-xs sm:px-4 font-semibold uppercase tracking-wider text-ink-400">Run</div>
              </th>
              <th className="border-b border-ink-700 bg-ink-900 px-2 text-xs font-semibold uppercase tracking-wider text-ink-400" rowSpan={2}>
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
                <tr key={run.id} data-run-row={run.id} data-pinned={run.pinned_at ? '' : undefined} className="group/row">
                  <td
                    data-r={run.id}
                    data-hl={rowOn ? 'row' : undefined}
                    className={`group/cell w-44 max-w-44 border-r border-b border-r-ink-700 border-b-ink-800 px-3 py-2.5 align-top break-words sm:sticky sm:left-0 sm:z-10 sm:w-auto sm:max-w-none sm:px-4 ${rowOn ? `${HL.line} shadow-[inset_2px_0_0_var(--color-signal)]` : 'bg-ink-900'}`}
                  >
                    {/* fixed width so long titles truncate instead of widening the column */}
                    <div className="w-38 sm:w-62">
                    <RunHead run={run} fresh={fresh.has(run.id)} onChanged={() => router.invalidate()} />
                    <div className="mt-1 flex items-center gap-1.5 text-xs text-ink-400">
                      <RunStatusBadge state={run.analysis.progress.state} title={run.analysis.progress.reached} />
                      <span aria-hidden>·</span>
                      {/* relative time differs between the server render and hydration */}
                      <span className="truncate" suppressHydrationWarning>{runTime(run.created_at)}</span>
                    </div>
                    {run.analysis.progress.state === 'waiting' && <CopyPromptButton prompt={run.prompt} />}
                    </div>
                  </td>
                  <td
                    data-r={run.id}
                    data-hl={rowOn ? 'row' : undefined}
                    className={`border-b border-ink-800 px-2 text-center align-middle ${rowOn ? HL.line : ''}`}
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
                            onMouseEnter={(e) =>
                              setTip({ rect: e.currentTarget.getBoundingClientRect(), name, status: r?.status ?? 'na', summary: r?.summary ?? 'Not observed yet' })
                            }
                            onMouseLeave={() => setTip(null)}
                            onClick={() => {
                              setTip(null)
                              setOpen({
                                signal: s.id,
                                runId: run.id,
                                observed: { runTitle: title, runLabel, runId: run.id, result: r },
                              })
                            }}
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
            <AddRow span={signals.length + 1} onAdd={onAdd} />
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
    // isolate: the fades and sticky column stack only among themselves, never above the sticky site header
    <div className="relative isolate">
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

/** While a run waits for its first visit: copy its prompt for an agent. Gone once the run starts. */
function CopyPromptButton({ prompt }: { prompt: string }) {
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle')
  return (
    <button
      type="button"
      className={`mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-xs focus-visible:outline-2 focus-visible:outline-signal ${copied === 'failed' ? 'border-fail/40 text-fail' : copied === 'copied' ? 'border-pass/40 text-pass' : 'border-ink-700 text-ink-300 hover:border-ink-500 hover:text-ink-100'}`}
      data-copy-row-prompt
      onClick={async () => {
        const ok = await copyText(prompt)
        setCopied(ok ? 'copied' : 'failed')
        setTimeout(() => setCopied('idle'), 2000)
      }}
    >
      {copied === 'copied' ? (
        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="m3.5 8.5 3 3 6-7" />
        </svg>
      ) : (
        <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" aria-hidden>
          <rect x="5.5" y="1.5" width="5" height="2.5" rx="0.75" />
          <path d="M10.5 2.75h1A1.5 1.5 0 0 1 13 4.25v8.5a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 3 12.75v-8.5a1.5 1.5 0 0 1 1.5-1.5h1" />
        </svg>
      )}
      {copied === 'copied' ? 'Copied' : copied === 'failed' ? 'Copy failed' : 'Copy prompt'}
    </button>
  )
}



/** The run cell's first line: pin mark, title, notes icon, and the ⋯ menu (shown on hover). */
function RunHead({
  run,
  fresh,
  onChanged,
}: {
  run: { id: string; title: string; notes: string | null; pinned_at: string | null }
  fresh: boolean
  onChanged: () => unknown
}) {
  const [editing, setEditing] = useState(false)
  const place = useServerFn(setRunPlacement)
  const { open: openDelete, dialog } = useDeleteRun(run, async () => void (await onChanged()))
  const move = async (d: { pinned?: boolean; archived?: boolean }) => {
    try {
      await place({ data: { runId: run.id, ...d } })
      await onChanged()
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <div className="flex items-start gap-2">
      <div className="min-w-0 flex-1">
        <RunTitle run={run} fresh={fresh} editing={editing} setEditing={setEditing} onSaved={onChanged} />
      </div>
      <RowMenu
        label={`More actions for ${run.title}`}
        className="pointer-coarse:opacity-100 opacity-0 group-hover/cell:opacity-100 focus-visible:opacity-100 aria-expanded:opacity-100"
        items={[
          { label: 'Rename', onSelect: () => setEditing(true), data: 'data-rename-run' },
          run.pinned_at
            ? { label: 'Unpin', onSelect: () => void move({ pinned: false }), data: 'data-unpin-run' }
            : { label: 'Pin to top', onSelect: () => void move({ pinned: true }), data: 'data-pin-run' },
          { label: 'Archive', onSelect: () => void move({ archived: true }), data: 'data-archive-run' },
          { label: 'Delete run…', onSelect: openDelete, danger: true, data: 'data-delete-run' },
        ]}
      />
      {dialog}
    </div>
  )
}

export function PinIcon({ className = 'h-3.5 w-3.5' }: { className?: string }) {
  return (
    <svg viewBox="0 0 16 16" className={className} fill="currentColor" aria-hidden>
      <path d="M10.6 1.6a.75.75 0 0 0-1.15.13L7.3 5.08 4.1 5.6a.75.75 0 0 0-.4 1.27l2.3 2.3-3.3 3.3a.6.6 0 0 0 .85.85l3.3-3.3 2.3 2.3a.75.75 0 0 0 1.27-.4l.52-3.2 3.35-2.15a.75.75 0 0 0 .13-1.15z" />
    </svg>
  )
}

/** The run's title (links to its page), renamed in place from the ⋯ menu: Enter or clicking away saves, Escape cancels. */
function RunTitle({
  run,
  fresh,
  editing,
  setEditing,
  onSaved,
}: {
  run: { id: string; title: string; notes: string | null; pinned_at: string | null }
  fresh: boolean
  editing: boolean
  setEditing: (v: boolean) => void
  onSaved: () => unknown
}) {
  const save = useServerFn(updateRun)
  const [value, setValue] = useState(run.title)
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!editing) return
    setValue(run.title)
    // after the menu closes and hands focus back to its button
    requestAnimationFrame(() => inputRef.current?.select())
  }, [editing])
  const commit = async () => {
    if (busy) return
    const next = value.trim()
    if (next === run.title) return setEditing(false)
    setBusy(true)
    try {
      await save({ data: { runId: run.id, title: next } })
      await onSaved()
      setEditing(false)
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  if (editing)
    return (
      <input
        ref={inputRef}
        className="input -my-1 -ml-2 h-[29px] w-[calc(100%+0.5rem)] px-2 py-0 text-base leading-snug font-medium"
        value={value}
        maxLength={TITLE_MAX}
        disabled={busy}
        aria-label="Run name"
        data-rename-input
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            void commit()
          } else if (e.key === 'Escape') {
            setValue(run.title)
            setEditing(false)
          }
        }}
        onBlur={() => void commit()}
      />
    )
  return (
    <div className={`flex min-w-0 items-center font-medium leading-snug ${fresh ? 'rounded text-signal motion-safe:animate-flash' : ''}`} data-row-title data-fresh={fresh || undefined}>
      {run.pinned_at && (
        <span className="mr-1 shrink-0 text-signal" role="img" aria-label="Pinned" data-pin-mark>
          <PinIcon />
        </span>
      )}
      <Link to="/runs/$runId" params={{ runId: run.id }} className="truncate hover:text-signal" title={run.title}>
        {run.title}
      </Link>
      {run.notes && <NotesHint notes={run.notes} />}
    </div>
  )
}

/**
 * An info icon after the title when the run has notes; hovering or focusing it shows them. The bubble is
 * position: fixed so the matrix's scroll box can't clip it.
 */
interface CellTipData {
  rect: DOMRect
  name: string
  status: SignalStatus
  summary: string
}

/**
 * Hover card for a matrix cell, shown at once (no native title delay): the signal, this run's verdict and
 * summary, and a hint that the cell opens the full explanation. Portaled and position: fixed so neither the
 * matrix's scroll box nor the sticky run column can clip or cover it; any scroll hides it.
 */
function CellTip({ tip, onGone }: { tip: CellTipData; onGone: () => void }) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    const gap = 6
    const left = Math.min(Math.max(8, tip.rect.left + tip.rect.width / 2 - width / 2), window.innerWidth - width - 8)
    const below = tip.rect.bottom + gap
    const top = below + height > window.innerHeight - 8 ? tip.rect.top - gap - height : below
    setPos({ left, top })
  }, [tip])
  useEffect(() => {
    window.addEventListener('scroll', onGone, true)
    return () => window.removeEventListener('scroll', onGone, true)
  }, [onGone])
  const st = STATUS_STYLE[tip.status]
  return createPortal(
    <div
      ref={ref}
      role="tooltip"
      className="pointer-events-none fixed z-50 w-max max-w-72 rounded-lg border border-ink-700 bg-ink-850 px-3 py-2 text-left text-xs leading-relaxed text-ink-200 shadow-xl shadow-black/40"
      style={pos ?? { left: 0, top: 0, visibility: 'hidden' }}
      data-cell-tip
    >
      <div className="flex items-baseline justify-between gap-3">
        <span className="font-medium text-ink-100">{tip.name}</span>
        <span className={`shrink-0 font-medium ${st.text}`}>{st.label}</span>
      </div>
      <p className="mt-0.5 text-ink-300">{tip.summary}</p>
      <p className="mt-1.5 text-ink-500">Click for details</p>
    </div>,
    document.body,
  )
}

function NotesHint({ notes }: { notes: string }) {
  const ref = useRef<HTMLButtonElement>(null)
  const [at, setAt] = useState<{ x: number; y: number } | null>(null)
  const show = () => {
    const r = ref.current?.getBoundingClientRect()
    if (r) setAt({ x: r.left, y: r.bottom + 6 })
  }
  const hide = () => setAt(null)
  return (
    <>
      <button
        ref={ref}
        type="button"
        className="grid h-5 w-5 shrink-0 cursor-help place-items-center rounded text-ink-500 hover:text-signal focus-visible:outline-2 focus-visible:outline-signal"
        aria-label={`Notes: ${notes}`}
        data-row-notes
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
      >
        <InfoIcon className="h-3.5 w-3.5" />
      </button>
      {at &&
        createPortal(
        <div
          role="tooltip"
          className="pointer-events-none fixed z-50 max-h-64 w-max max-w-xs overflow-hidden rounded-lg border border-ink-700 bg-ink-850 px-3 py-2 text-xs font-normal leading-relaxed whitespace-pre-line text-ink-200 shadow-xl shadow-black/40"
          style={{ left: at.x, top: at.y }}
          data-notes-tooltip
        >
          {notes}
        </div>,
          document.body,
        )}
    </>
  )
}

/**
 * A spreadsheet-style "next row" at the bottom of the matrix. Click it, type a name (optional), then Enter
 * or Add. The new run shows as a pending row right away, until the real one arrives; the field stays open
 * for the next one. Escape, or clicking away with it empty, closes it.
 */
function AddRow({ span, onAdd }: { span: number; onAdd: (title?: string) => Promise<string | null> }) {
  const [editing, setEditing] = useState(false)
  const [title, setTitle] = useState('')
  const [pending, setPending] = useState<{ key: number; title: string }[]>([])
  const [failed, setFailed] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const formRef = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (editing) inputRef.current?.focus()
  }, [editing])
  const submit = async () => {
    if (pending.length) return
    const item = { key: Date.now(), title: title.trim() }
    setPending([item])
    setTitle('')
    setFailed(false)
    inputRef.current?.focus()
    const id = await onAdd(item.title || undefined)
    setPending([])
    if (!id) {
      setTitle(item.title)
      setFailed(true)
    }
  }
  const cell = 'h-14 w-44 max-w-44 border-r border-b border-r-ink-700 border-b-ink-800 bg-ink-900 px-3 align-middle sm:sticky sm:left-0 sm:z-10 sm:w-auto sm:max-w-none sm:px-4'
  return (
    <>
      {pending.map((p) => (
        <tr key={p.key} data-pending-row aria-live="polite">
          <td className={cell}>
            <div className="w-38 sm:w-62">
              <div className="truncate font-medium text-ink-300">{p.title || 'New run'}</div>
              <div className="mt-1 flex items-center gap-1.5 text-xs text-ink-500">
                <span className="h-3 w-3 animate-spin rounded-full border-2 border-ink-600 border-t-signal" aria-hidden />
                Adding…
              </div>
            </div>
          </td>
          <td colSpan={span} className="border-b border-ink-800" />
        </tr>
      ))}
      <tr data-add-row>
        <td className={cell}>
          {editing ? (
            <form
              ref={formRef}
              className="relative w-38 sm:w-62"
              onSubmit={(e) => {
                e.preventDefault()
                void submit()
              }}
              onBlur={(e) => {
                if (!formRef.current?.contains(e.relatedTarget as Node) && !title.trim() && !pending.length) setEditing(false)
              }}
            >
              <input
                ref={inputRef}
                className="input h-9 w-full py-1 pr-16 text-sm"
                value={title}
                maxLength={TITLE_MAX}
                placeholder="Name it (optional)"
                aria-label="New run name (optional)"
                autoComplete="off"
                data-add-row-input
                onChange={(e) => setTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setTitle('')
                    setEditing(false)
                  }
                }}
              />
              <button
                type="submit"
                className="absolute inset-y-1 right-1 inline-flex cursor-pointer items-center gap-1 rounded-md bg-signal/15 px-2 text-xs font-medium text-signal hover:bg-signal/25 disabled:cursor-wait disabled:opacity-60"
                disabled={!!pending.length}
                data-add-row-submit
              >
                Add <span aria-hidden>↵</span>
              </button>
              {failed && <p className="absolute top-full mt-0.5 text-xs text-fail">Couldn't add it. Try again.</p>}
            </form>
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
        <td colSpan={span} className="h-14 border-b border-ink-800" />
      </tr>
    </>
  )
}
