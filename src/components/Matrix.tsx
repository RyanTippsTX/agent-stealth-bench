import { Link, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal, flushSync } from 'react-dom'
import { RESULT_UNFINISHED, SIGNALS_BY_CATEGORY, SIGNALS_BY_ID, type SignalCategory, type SignalStatus, type Verdict } from '~/lib/signals'
import { HoverTip } from './HoverTip'
import { reorderRuns, setRunArchived, updateRun, type DashboardRun } from '~/server/data.functions'
import { RunStatusBadge, STATUS_STYLE, StatusGlyph } from './Status'
import { ResultBadge, ResultMeter, ResultScale, TONE_STYLE, resultReason, verdictTone } from './Result'
import { runDate, runTime, timeAgo } from '~/lib/time'
import { RUN_STATE_LABEL } from '~/lib/run-progress'
import { useDeleteRun } from './DeleteRunButton'
import { RowMenu } from './RowMenu'
import { copyText } from './PromptCard'
import { noteCopied } from '~/lib/watch'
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

export type MatrixView = 'compact' | 'detailed'
const VIEW_KEY = 'asb.matrix-view'
const NO_FRESH: ReadonlySet<string> = new Set()

/**
 * Compact (small squares, every column on one screen) or detailed (signal names on the headers). The
 * choice is remembered in this browser. Phones always get compact: both views scroll sideways there,
 * and compact scrolls less. Server render is compact; a saved "detailed" applies after hydration.
 */
export function useMatrixView() {
  const [pref, setPref] = useState<MatrixView>('compact')
  const [wide, setWide] = useState(false)
  useEffect(() => {
    try {
      if (localStorage.getItem(VIEW_KEY) === 'detailed') setPref('detailed')
    } catch {}
    const mq = window.matchMedia('(min-width: 640px)')
    const on = () => setWide(mq.matches)
    on()
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  const setView = (v: MatrixView) => {
    setPref(v)
    try {
      localStorage.setItem(VIEW_KEY, v)
    } catch {}
  }
  return { view: wide ? pref : 'compact', pref, setView } as const
}

/** Compact | Detailed switch for the matrix heading. */
export function ViewToggle({ value, onChange, className = '' }: { value: MatrixView; onChange: (v: MatrixView) => void; className?: string }) {
  return (
    <div className={`items-center rounded-lg border border-ink-700 p-0.5 text-xs ${className}`} role="group" aria-label="Matrix view" data-matrix-view={value}>
      {(['compact', 'detailed'] as const).map((v) => (
        <button
          key={v}
          type="button"
          aria-pressed={value === v}
          data-matrix-view-option={v}
          onClick={() => onChange(v)}
          title={v === 'compact' ? 'Every scored check at a glance. Leaves out the fingerprints, which are not scored.' : 'Every column with its name, fingerprints included.'}
          className={`cursor-pointer rounded-md px-2.5 py-1 font-medium capitalize transition-colors focus-visible:outline-2 focus-visible:outline-signal ${value === v ? 'bg-ink-700 text-ink-100' : 'text-ink-400 hover:text-ink-200'}`}
        >
          {v}
        </button>
      ))}
    </div>
  )
}

/** A pulsing dot next to the matrix title while any run is in flight. */
export function LiveBadge() {
  return (
    <HoverTip tip="Updates live for runs in progress">
      <span className="inline-flex cursor-default items-center gap-1.5 text-xs text-ink-400" data-live>
        <span className="h-2 w-2 animate-pulse rounded-full bg-signal" aria-hidden />
        Live
      </span>
    </HoverTip>
  )
}

/**
 * Runs × signals, one row per run in the user's order (drag a row by the grip on its left edge to move
 * it), with an "add run" row at the bottom (when onAdd is given).
 * `sheet` drops the card and its scroll box: the table takes its natural size and the page scrolls, like a
 * spreadsheet, with the header row and run column frozen.
 */
export function Matrix({
  runs: given,
  fresh = NO_FRESH,
  onAdd,
  view,
  sheet = false,
}: {
  runs: DashboardRun[]
  /** ids of rows created moments ago (highlighted) */
  fresh?: ReadonlySet<string>
  onAdd?: (title?: string) => Promise<string | null>
  view: MatrixView
  sheet?: boolean
}) {
  const compact = view === 'compact'
  // the run cell's content width: titles wrap inside it
  const inner = compact ? 'w-38 sm:w-46' : 'w-38 sm:w-62'
  const router = useRouter()
  // compact is for reading results at a glance, so it leaves out the fingerprints: they identify a browser and are not scored
  const cats = SIGNALS_BY_CATEGORY.filter((c) => c.signals.length && !(compact && COMPACT_LEAVES_OUT.includes(c.category)))
  const signals = cats.flatMap((c) => c.signals)
  const tableRef = useRef<HTMLTableElement>(null)
  const { runs, dragging, grip } = useRowOrder(given, tableRef, () => setTip(null))
  const [open, setOpen] = useState<{ signal: string; runId?: string; observed?: ObservedSignal } | null>(null)
  const [tip, setTip] = useState<CellTipData | null>(null)
  // Touch has no hover: the first tap on a cell or header shows what a mouse would get on hover, a second
  // tap on the same one opens it. Tapping anywhere else dismisses the preview.
  const pointer = useRef('mouse')
  const touched = (e: React.MouseEvent) => pointer.current !== 'mouse' && e.detail > 0
  const showTip = (el: Element, t: Omit<CellTipData, 'rect' | 'touch' | 'anchor'>, touch = false) =>
    setTip({ ...t, rect: el.getBoundingClientRect(), touch, anchor: el as HTMLElement })
  const hoverTip = (t: Omit<CellTipData, 'rect' | 'touch' | 'anchor'>) => ({
    // no hover cards while a row is being dragged over the cells
    onPointerEnter: (e: React.PointerEvent) => e.pointerType === 'mouse' && !dragging && showTip(e.currentTarget, t),
    onPointerLeave: (e: React.PointerEvent) => e.pointerType === 'mouse' && setTip(null),
  })
  /** For a touch tap: preview first (returns true), or let the tap through when this one is already previewed. */
  const preview = (e: React.MouseEvent, t: Omit<CellTipData, 'rect' | 'touch' | 'anchor'>, at: Hover) => {
    if (!touched(e) || tip?.key === t.key) return false
    showTip(e.currentTarget, t, true)
    setHover(at)
    return true
  }
  useEffect(() => {
    if (!tip?.touch) return
    const away = (e: PointerEvent) => {
      if (!(e.target as Element).closest?.('[data-signal-cell], [data-signal-header], [data-category-band], [data-result-header], [data-result-cell], [data-cell-tip]')) {
        setTip(null)
        setHover(NO_HOVER)
      }
    }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [tip?.touch])
  const headTip = (s: { id: string; name: string }) => ({ key: `sig:${s.id}`, name: s.name, summary: 'What it checks and how sites use it' })
  /** A signal tapped in a category's list: bring its column into view and preview its header, as if tapped. */
  const pickSignal = (id: string) => {
    const el = tableRef.current?.querySelector<HTMLElement>(`[data-signal-header="${id}"]`)
    if (!el) return
    setTip(null)
    el.scrollIntoView({ block: 'nearest', inline: 'center' })
    // after the scroll event (which hides any open preview) has gone by
    requestAnimationFrame(() =>
      requestAnimationFrame(() => {
        showTip(el, headTip(SIGNALS_BY_ID[id]), true)
        setHover({ row: null, col: id })
      }),
    )
  }
  const [hover, setHover] = useState<Hover>(NO_HOVER)
  // roving tabindex: one signal cell is in the tab order, arrow keys move between cells
  const [active, setActive] = useState({ r: 0, c: 0 })
  const ar = Math.min(active.r, Math.max(runs.length - 1, 0))
  const ac = Math.min(active.c, signals.length - 1)

  // while the explainer is open, keep the crosshair on what opened it; while a row is dragged, on that row
  const hl: Hover = dragging ? { row: dragging, col: null } : open ? { row: open.runId ?? null, col: open.signal } : hover
  const lineCls = (row: string | null, col: string | null) => {
    const r = row !== null && row === hl.row
    const c = col !== null && col === hl.col
    return r && c ? 'cross' : r ? 'row' : c ? 'col' : undefined
  }

  // One delegated handler for mouse and keyboard focus: every highlightable cell carries data-r / data-c.
  const track = (e: React.SyntheticEvent) => {
    // a tap's emulated mouseover: taps set the crosshair themselves (and iOS swallows the click if a
    // mouseover makes something appear, like the compact column label)
    if (e.type === 'mouseover' && pointer.current !== 'mouse') return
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

  const Frame = sheet ? SheetFrame : CardFrame
  return (
    <>
      {tip && (
        <CellTip
          tip={tip}
          onGone={() => setTip(null)}
          // touch previews are tappable: a cell's or header's opens it (as a second tap would), a category's lists signals to jump to
          onTap={tip.touch && !tip.list ? (tip.body ? () => setTip(null) : () => tip.anchor?.click()) : undefined}
          onPick={tip.touch && tip.list ? pickSignal : undefined}
        />
      )}
      <SignalDialog
        def={open ? SIGNALS_BY_ID[open.signal] : null}
        observed={open?.observed}
        onClose={() => {
          setOpen(null)
          if (pointer.current !== 'mouse') setHover(NO_HOVER)
        }}
      />
      <Frame>
        <table
          ref={tableRef}
          data-matrix
          className={`border-separate border-spacing-0 text-sm ${compact && !sheet ? 'lg:w-full' : ''}`}
          onPointerDown={(e) => {
            pointer.current = e.pointerType
          }}
          onMouseOver={track}
          onMouseLeave={clear}
          onFocus={track}
          onBlur={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node | null)) clear()
          }}
        >
          <thead className={`select-none [-webkit-touch-callout:none] ${sheet ? 'sticky top-0 z-30' : ''}`}>
            <tr>
              <th data-matrix-run-col className={`w-44 min-w-44 bg-ink-900 border-r border-b border-ink-700 sm:sticky sm:left-0 sm:z-20 ${sheet ? 'sticky left-0 z-20' : ''} ${compact ? 'sm:w-54 sm:min-w-54' : 'sm:w-[280px] sm:min-w-[280px]'}`} rowSpan={2}>
                <div className="px-3 py-3 text-left text-xs sm:px-4 font-semibold uppercase tracking-wider text-ink-400">Run</div>
              </th>
              <th
                className="cursor-default border-b border-ink-700 bg-ink-900 px-1.5 text-xs font-semibold uppercase tracking-wider text-ink-400 hover:text-ink-200"
                rowSpan={2}
                data-result-header
                {...hoverTip(RESULT_HEAD_TIP)}
                onClick={(e) => {
                  // touch: tap shows the explanation, tap again hides it
                  if (touched(e) && !preview(e, RESULT_HEAD_TIP, NO_HOVER)) setTip(null)
                }}
              >
                {/* two lines, so the column stays as narrow as the number under it */}
                <span className="block leading-tight">Stealth</span>
                <span className="block leading-tight">score</span>
              </th>
              {cats.map((c) => {
                const on = c.signals.some((s) => s.id === hl.col)
                const band = { key: `cat:${c.category}`, name: c.label, summary: c.blurb, list: c.signals.map((s) => ({ id: s.id, name: s.name })) }
                return (
                  <th
                    key={c.category}
                    colSpan={c.signals.length}
                    data-category-band={c.category}
                    className={`cursor-default border-b border-l border-ink-700 bg-ink-900 py-2 text-center text-[11px] font-semibold uppercase tracking-wider whitespace-nowrap transition-colors ${compact ? 'px-1.5' : 'px-2'} ${on ? 'text-ink-100' : 'text-ink-300 hover:text-ink-100'}`}
                    {...hoverTip(band)}
                    onClick={(e) => {
                      // touch: tap shows the list, tap again hides it
                      if (touched(e) && !preview(e, band, NO_HOVER)) setTip(null)
                    }}
                  >
                    {compact ? (SHORT_CATEGORY[c.category] ?? c.label) : c.label}
                  </th>
                )
              })}
            </tr>
            <tr>
              {cats.flatMap((c) =>
                c.signals.map((s, i) => {
                  const on = hl.col === s.id
                  const ci = signals.indexOf(s)
                  const head = headTip(s)
                  // compact: while a cell is hovered or open, name its column above the tick
                  const label = compact && on && hl.row !== null
                  const edge = ci < 4 ? 'left-0' : ci > signals.length - 5 ? 'right-0' : 'left-1/2 -translate-x-1/2'
                  return (
                    <th
                      key={s.id}
                      data-c={s.id}
                      data-hl={on ? 'col' : undefined}
                      className={`relative border-b border-ink-700 align-bottom p-0 ${i === 0 ? 'border-l' : ''} ${on ? `${HL.line} shadow-[inset_0_-2px_0_var(--color-signal)]` : 'bg-ink-900'}`}
                    >
                      {label && (
                        <span
                          className={`pointer-events-none absolute bottom-full z-10 mb-1 rounded bg-ink-700 px-1.5 py-0.5 text-[10px] font-medium whitespace-nowrap text-ink-100 shadow-md shadow-black/40 ${edge}`}
                          data-column-label
                        >
                          {s.name}
                        </span>
                      )}
                      <button
                        type="button"
                        data-signal-header={s.id}
                        aria-haspopup="dialog"
                        aria-label={`${s.name}: what this signal means`}
                        onClick={(e) => {
                          if (preview(e, head, { row: null, col: s.id })) return
                          setTip(null)
                          setOpen({ signal: s.id })
                        }}
                        {...hoverTip(head)}
                        onKeyDown={(e) => onHeaderKey(e, ci)}
                        className={
                          compact
                            ? 'group/sig mx-auto grid h-6 w-full min-w-[14px] cursor-pointer place-items-center focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-signal'
                            : `group/sig mx-auto flex w-7 cursor-pointer ${sheet ? 'min-h-40' : 'h-40'} flex-col items-center justify-end gap-1 overflow-hidden pb-2 focus-visible:text-signal focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-signal ${on ? 'text-signal' : 'text-ink-400 hover:text-ink-200'}`
                        }
                      >
                        {compact ? (
                          <span className={`h-2.5 w-1 rounded-full transition-colors ${on ? 'bg-signal' : 'bg-ink-600 group-hover/sig:bg-ink-300'}`} aria-hidden />
                        ) : (
                          <>
                            <span className={`[writing-mode:vertical-rl] rotate-180 ${sheet ? '' : 'max-h-32'} overflow-hidden text-ellipsis whitespace-nowrap text-[11px] font-normal underline decoration-dotted underline-offset-2 ${on ? 'decoration-signal' : 'decoration-ink-500'}`}>
                              {s.name}
                            </span>
                            <InfoIcon />
                          </>
                        )}
                      </button>
                    </th>
                  )
                }),
              )}
            </tr>
          </thead>
          <tbody>
            {runs.map((run, ri) => {
              const date = runDate(run)
              const runLabel = `${RUN_STATE_LABEL[run.analysis.progress.state]} · ${timeAgo(date.iso)}`
              const byId = new Map(run.analysis.signals.map((s) => [s.id, s]))
              const rowOn = hl.row === run.id
              const title = run.title
              const resultTip = { key: `result:${run.id}`, name: 'Stealth score', summary: run.analysis.verdict.label, wide: true, body: <ResultCellBody verdict={run.analysis.verdict} waiting={run.analysis.progress.state === 'waiting'} /> }
              return (
                <tr key={run.id} data-run-row={run.id} data-dragging={dragging === run.id || undefined} className="group/row">
                  <td
                    data-r={run.id}
                    data-hl={rowOn ? 'row' : undefined}
                    className={`group/cell w-44 max-w-44 border-r border-b border-r-ink-700 border-b-ink-800 px-3 py-2.5 align-top break-words sm:sticky sm:left-0 sm:z-10 sm:w-auto sm:max-w-none sm:px-4 ${sheet ? 'sticky left-0 z-10' : 'relative'} ${rowOn ? `${HL.line} shadow-[inset_2px_0_0_var(--color-signal)]` : 'bg-ink-900'}`}
                  >
                    {grip(run)}
                    {/* fixed width: long titles wrap onto more lines instead of widening the column */}
                    <div className={inner}>
                    <RunHead run={run} fresh={fresh.has(run.id)} onChanged={() => router.invalidate()} />
                    <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-400">
                      {/* a finished run needs no pill: its result says it all */}
                      {run.analysis.progress.state !== 'completed' && <RunStatusBadge progress={run.analysis.progress} />}
                      {/* completed, else started, else created; relative time differs between the server render and hydration */}
                      <span className="whitespace-nowrap" data-run-date={date.what.toLowerCase()} suppressHydrationWarning>
                        {runTime(date.iso)}
                      </span>
                    </div>
                    {run.analysis.progress.state === 'waiting' && <CopyPromptButton prompt={run.prompt} runId={run.id} />}
                    </div>
                  </td>
                  <td
                    data-r={run.id}
                    data-hl={rowOn ? 'row' : undefined}
                    data-result-cell
                    className={`cursor-default border-b border-ink-800 px-1.5 text-center align-middle ${rowOn ? HL.line : ''}`}
                    {...hoverTip(resultTip)}
                    onClick={(e) => {
                      if (touched(e) && !preview(e, resultTip, { row: run.id, col: null })) setTip(null)
                    }}
                  >
                    {/* no result until the run is over: an empty box, as the pill beside the title says why */}
                    <ResultBadge verdict={run.analysis.verdict.pending ? { ...run.analysis.verdict, pending: false } : run.analysis.verdict} nativeTitle={false} />
                  </td>
                  {cats.flatMap((c) =>
                    c.signals.map((s, i) => {
                      const r = byId.get(s.id)
                      // info results are context, not a verdict: quiet grey in the grid so red and yellow stand out
                      const st = r?.status === 'info' ? { ...STATUS_STYLE.info, ...QUIET_INFO } : STATUS_STYLE[r?.status ?? 'na']
                      const ci = signals.indexOf(s)
                      const line = lineCls(run.id, s.id)
                      const name = SIGNALS_BY_ID[s.id].name
                      const cellTip = { key: `${run.id}:${s.id}`, name, status: r?.status ?? 'na', summary: r?.summary ?? 'Not observed yet' }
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
                            {...hoverTip(cellTip)}
                            onClick={(e) => {
                              if (preview(e, cellTip, { row: run.id, col: s.id })) return
                              setTip(null)
                              setOpen({
                                signal: s.id,
                                runId: run.id,
                                observed: { runTitle: title, runLabel, runId: run.id, result: r },
                              })
                            }}
                            onFocus={() => setActive({ r: ri, c: ci })}
                            onKeyDown={(e) => onCellKey(e, ri, ci)}
                            className={`mx-auto grid cursor-pointer touch-manipulation place-items-center select-none [-webkit-touch-callout:none] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-signal ${compact ? 'h-8 w-full min-w-[14px]' : 'h-8 w-7'}`}
                          >
                            <span className={`grid place-items-center font-bold ${compact ? 'h-3 w-3 rounded-[3px] text-[8px]' : 'h-6 w-6 rounded-md text-[11px]'} ${st.bg} ${st.text}`} aria-hidden>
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
            {onAdd && <AddRow span={signals.length + 1} onAdd={onAdd} inner={inner} />}
          </tbody>
        </table>
      </Frame>
    </>
  )
}

const QUIET_INFO = { bg: 'bg-ink-700/70', text: 'text-ink-400' }

/**
 * A cell tooltip's verdict, shown above the signal's name. Many names state what a human does ("Mouse button
 * press is physical"), so read first they sound like the finding; with the verdict ahead of them they read
 * as the check: "Failed check: mouse button press is physical", then what was seen.
 */
const TIP_VERDICT: Record<SignalStatus, string> = {
  pass: 'Passed check',
  warn: 'Warning',
  fail: 'Failed check',
  info: 'Info only, not scored',
  na: 'Not observed',
}

function CardFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="card overflow-hidden">
      <ScrollX>{children}</ScrollX>
    </div>
  )
}

/** Full-page sheet: no scroll box of its own, so the page scrolls and sticky cells stick to the window. */
function SheetFrame({ children }: { children: React.ReactNode }) {
  return <div className="w-max border border-ink-700 bg-ink-900" data-matrix-sheet>{children}</div>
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
      // the run column is sticky from sm up (and in landscape); on narrow phones it scrolls away, so the fade starts at the edge
      const sticky = runCol && getComputedStyle(runCol).position === 'sticky'
      const inset = sticky ? Math.max(0, runCol.getBoundingClientRect().right - el.getBoundingClientRect().left) : 0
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
    'pointer-events-auto mt-12 grid h-8 w-8 place-items-center rounded-full border border-ink-600 bg-ink-800 text-ink-200 shadow-lg shadow-black/40 hover:border-signal hover:text-signal'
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
function CopyPromptButton({ prompt, runId }: { prompt: string; runId: string }) {
  const [copied, setCopied] = useState<'idle' | 'copied' | 'failed'>('idle')
  return (
    <button
      type="button"
      className={`mt-2 inline-flex cursor-pointer items-center gap-1.5 rounded-md border px-2 py-1 text-xs focus-visible:outline-2 focus-visible:outline-signal ${copied === 'failed' ? 'border-fail/40 text-fail' : copied === 'copied' ? 'border-pass/40 text-pass' : 'border-ink-700 text-ink-300 hover:border-ink-500 hover:text-ink-100'}`}
      data-copy-row-prompt
      onClick={async () => {
        const ok = await copyText(prompt)
        if (ok) noteCopied(runId)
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



/** The run cell's first line: title, notes icon, and the ⋯ menu (shown on hover). */
function RunHead({
  run,
  fresh,
  onChanged,
}: {
  run: { id: string; title: string; notes: string | null }
  fresh: boolean
  onChanged: () => unknown
}) {
  const [editing, setEditing] = useState(false)
  const setArchived = useServerFn(setRunArchived)
  const { open: openDelete, dialog } = useDeleteRun(run, async () => void (await onChanged()))
  const archive = async () => {
    try {
      await setArchived({ data: { runId: run.id, archived: true } })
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
          { label: 'Archive', onSelect: () => void archive(), data: 'data-archive-run' },
          { label: 'Delete run…', onSelect: openDelete, danger: true, data: 'data-delete-run' },
        ]}
      />
      {dialog}
    </div>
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
  run: { id: string; title: string; notes: string | null }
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
  // the notes icon is glued to the title's last word, so it never wraps onto a line by itself
  // (unless that word is very long: nowrap would push it out of the cell)
  const lastSpace = run.title.trimEnd().lastIndexOf(' ') + 1
  const cut = run.title.length - lastSpace > 14 ? run.title.length : lastSpace
  return (
    <div className={`min-w-0 font-medium leading-snug [overflow-wrap:anywhere] ${fresh ? 'rounded text-signal motion-safe:animate-flash' : ''}`} data-row-title data-fresh={fresh || undefined}>
      {run.notes ? (
        <>
          <Link to="/runs/$runId" params={{ runId: run.id }} className="hover:text-signal">
            {run.title.slice(0, cut)}
            <span className="whitespace-nowrap">{run.title.slice(cut)}</span>
          </Link>
          <span className="whitespace-nowrap">
            {'\u2060'}
            <NotesHint notes={run.notes} />
          </span>
        </>
      ) : (
        <Link to="/runs/$runId" params={{ runId: run.id }} className="hover:text-signal">
          {run.title}
        </Link>
      )}
    </div>
  )
}

/** Category names short enough for a band over two narrow columns. */
const SHORT_CATEGORY: Partial<Record<string, string>> = {
  identity: 'Identity',
  network: 'Net',
  javascript: 'JS',
  automation: 'Automation',
}

/** Categories the compact view does not show. Every signal in them must be unscored (weight 0). */
const COMPACT_LEAVES_OUT: SignalCategory[] = ['fingerprint']

interface CellTipData {
  /** what it belongs to, so a second tap on the same thing opens it */
  key: string
  rect: DOMRect
  /** shown by a tap rather than hover */
  touch?: boolean
  /** what was hovered or tapped */
  anchor?: HTMLElement
  name: string
  /** absent for a column header */
  status?: SignalStatus
  summary: string
  /** a category band: the signals under it */
  list?: { id: string; name: string }[]
  /** custom content instead of `summary` (the result cards) */
  body?: React.ReactNode
  /** a little wider, for the result cards */
  wide?: boolean
}

/** The result column header's card: what the column says, then the four results. */
function ResultHeadBody() {
  return (
    <div data-result-explainer>
      <p className="mt-0.5 text-ink-300">How well each run passed for a person, from 0 to 100, higher being better. It estimates how sites would treat the run, from the checks it failed: the range says who could tell, and the place in it how much was flagged.</p>
      <div className="mt-2">
        <ResultScale />
      </div>
      <p className="mt-2 text-ink-500">A flagged check counts for the level of bot protection that runs one like it and every stricter level. Passed checks never offset it.</p>
    </div>
  )
}

/** A run's result cell card: its level, what that means, and the tells that put it there. */
function ResultCellBody({ verdict, waiting }: { verdict: Verdict; waiting?: boolean }) {
  if (waiting) return <p className="mt-0.5 text-ink-300">No result yet: nobody has opened the link.</p>
  if (verdict.pending)
    return (
      <div data-result-detail="pending">
        <p className="mt-0.5 text-ink-300">This run is still in progress. {verdict.meaning}</p>
        {verdict.flags.length > 0 && (
          <>
            <div className="mt-2 text-[10px] font-medium uppercase tracking-wider text-ink-500">Flagged so far</div>
            <ul className="mt-0.5 space-y-0.5">
              {verdict.flags.slice(0, 4).map((c) => (
                <li key={c.id} className="flex justify-between gap-3">
                  <span className="text-ink-200">{c.name}</span>
                  <span className={`shrink-0 font-mono ${STATUS_STYLE[c.status].text}`}>{c.status}</span>
                </li>
              ))}
              {verdict.flags.length > 4 && <li className="text-ink-500">and {verdict.flags.length - 4} more</li>}
            </ul>
          </>
        )}
      </div>
    )
  if (verdict.level === null) return <p className="mt-0.5 text-ink-300">{verdict.label === RESULT_UNFINISHED ? verdict.meaning : 'No result yet: nothing has been observed for this run.'}</p>
  const tone = TONE_STYLE[verdictTone(verdict)]
  const top = (verdict.deciding.length ? verdict.deciding : verdict.flags).slice(0, 4)
  const more = (verdict.deciding.length ? verdict.deciding : verdict.flags).length - top.length
  return (
    <div data-result-detail>
      <p className="mt-0.5 flex items-center gap-2">
        <ResultMeter verdict={verdict} className="flex w-11 shrink-0" />
        <span className={`font-mono font-semibold ${tone.text}`}>{verdict.score}</span>
        <span className={`font-medium ${tone.text}`}>{verdict.label}</span>
      </p>
      <p className="mt-0.5 text-ink-300">{verdict.meaning}</p>
      <p className="mt-2 text-ink-400">{resultReason(verdict)}</p>
      {top.length > 0 && (
        <>
          <div className="mt-2 text-[10px] font-medium uppercase tracking-wider text-ink-500">{verdict.deciding.length ? 'What decided it' : 'Small tells'}</div>
          <ul className="mt-0.5 space-y-0.5">
            {top.map((c) => (
              <li key={c.id} className="flex justify-between gap-3">
                <span className="text-ink-200">{c.name}</span>
                <span className={`shrink-0 font-mono ${STATUS_STYLE[c.status].text}`}>{c.status}</span>
              </li>
            ))}
            {more > 0 && <li className="text-ink-500">and {more} more</li>}
          </ul>
        </>
      )}
    </div>
  )
}

const RESULT_HEAD_TIP = { key: 'result:head', name: 'Stealth score', summary: 'How other sites would likely treat each run', wide: true, body: <ResultHeadBody /> }

/**
 * Hover card for a matrix cell, shown at once (no native title delay): the signal, this run's verdict and
 * summary, and a hint that the cell opens the full explanation. Portaled and position: fixed so neither the
 * matrix's scroll box nor the sticky run column can clip or cover it; any scroll hides it.
 */
function CellTip({
  tip,
  onGone,
  onTap,
  onPick,
}: {
  tip: CellTipData
  onGone: () => void
  /** touch: tapping the card does what it describes */
  onTap?: () => void
  /** touch: a category's signals are buttons */
  onPick?: (id: string) => void
}) {
  // A touch preview catches taps (never passing them to what's underneath); a hover card never sees the pointer.
  const live = !!(onTap || onPick)
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const { width, height } = el.getBoundingClientRect()
    const gap = 6
    const vh = window.innerHeight
    const left = Math.min(Math.max(8, tip.rect.left + tip.rect.width / 2 - width / 2), window.innerWidth - width - 8)
    const below = tip.rect.bottom + gap
    const above = tip.rect.top - gap - height
    // below if it fits, else above, else as close as fits on screen (it scrolls inside if taller than the window)
    const top = below + height <= vh - 8 ? below : above >= 8 ? above : Math.max(8, Math.min(below, vh - 8 - height))
    setPos({ left, top })
  }, [tip])
  useEffect(() => {
    // any scroll hides it, except scrolling the card itself
    const gone = (e: Event) => {
      if (!ref.current?.contains(e.target as Node)) onGone()
    }
    window.addEventListener('scroll', gone, true)
    return () => window.removeEventListener('scroll', gone, true)
  }, [onGone])
  const st = tip.status ? STATUS_STYLE[tip.status] : null
  return createPortal(
    <div
      ref={ref}
      role={onTap ? 'button' : 'tooltip'}
      className={`fixed z-50 max-h-[calc(100dvh-1rem)] w-max ${tip.wide ? 'max-w-80' : 'max-w-72'} overflow-y-auto overscroll-contain rounded-lg border border-ink-700 bg-ink-850 px-3 py-2 text-left text-xs leading-relaxed text-ink-200 shadow-xl shadow-black/40 select-none [-webkit-touch-callout:none] ${live ? 'pointer-events-auto' : 'pointer-events-none'} ${onTap ? 'cursor-pointer active:border-ink-500 active:bg-ink-800' : ''}`}
      style={pos ?? { left: 0, top: 0, visibility: 'hidden' }}
      data-cell-tip
      data-tappable={onTap ? '' : undefined}
      onClick={onTap}
    >
      {tip.status && st && (
        <p className={`mb-0.5 flex items-center gap-1.5 text-[0.625rem] font-semibold uppercase tracking-wider ${st.text}`} data-tip-verdict={tip.status}>
          <StatusGlyph status={tip.status} />
          {TIP_VERDICT[tip.status]}
        </p>
      )}
      <p className="font-medium text-ink-100">{tip.name}</p>
      {tip.body ? (
        tip.body
      ) : tip.list ? (
        <>
          <p className="mt-0.5 text-ink-300">{tip.summary}</p>
          <ul className={`mt-1.5 text-ink-200 ${onPick ? '-mx-1.5' : 'space-y-0.5'}`} data-category-signals>
            {tip.list.map((s) => (
              <li key={s.id}>
                {onPick ? (
                  <button
                    type="button"
                    className="flex w-full cursor-pointer items-center justify-between gap-3 rounded-md px-1.5 py-1.5 text-left active:bg-ink-700"
                    data-pick-signal={s.id}
                    onClick={() => onPick(s.id)}
                  >
                    {s.name}
                    <span className="text-ink-500" aria-hidden>›</span>
                  </button>
                ) : (
                  <span className="flex gap-1.5">
                    <span className="text-ink-500" aria-hidden>·</span>
                    {s.name}
                  </span>
                )}
              </li>
            ))}
          </ul>
          {onPick && <p className="mt-1 text-ink-500">Tap one to find its column</p>}
        </>
      ) : st ? (
        <>
          <p className="mt-0.5 text-ink-300">
            {/* "Not observed" summaries say why nothing was seen, so they get no lead-in */}
            {tip.status !== 'na' && <span className="text-ink-500">Found: </span>}
            {tip.summary}
          </p>
          <p className={`mt-1.5 ${onTap ? 'font-medium text-signal' : 'text-ink-500'}`}>{onTap ? 'Tap for details ›' : 'Click for details'}</p>
        </>
      ) : (
        <p className={`mt-0.5 ${onTap ? 'font-medium text-signal' : 'text-ink-500'}`}>
          {onTap ? 'Tap for' : 'Click for'} {tip.summary.charAt(0).toLowerCase() + tip.summary.slice(1)}
          {onTap && ' ›'}
        </p>
      )}
    </div>,
    document.body,
  )
}

/**
 * An info icon after the title when the run has notes; hovering or focusing it shows them. The bubble is
 * position: fixed so the matrix's scroll box can't clip it.
 */
/** A note (Phosphor's "note" icon, MIT): marks a run that has notes, without looking like a warning. */
function NoteIcon({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 256 256" className={className} fill="currentColor" aria-hidden data-note-icon>
      <path d="M88 96a8 8 0 0 1 8-8h64a8 8 0 0 1 0 16H96a8 8 0 0 1-8-8m8 40h64a8 8 0 0 0 0-16H96a8 8 0 0 0 0 16m32 16H96a8 8 0 0 0 0 16h32a8 8 0 0 0 0-16m96-104v108.69a15.86 15.86 0 0 1-4.69 11.31L168 219.31a15.86 15.86 0 0 1-11.31 4.69H48a16 16 0 0 1-16-16V48a16 16 0 0 1 16-16h160a16 16 0 0 1 16 16M48 208h104v-48a8 8 0 0 1 8-8h48V48H48Zm120-40v28.7l28.69-28.7Z" />
    </svg>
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
        className="ml-0.5 inline-grid h-5 w-5 cursor-default place-items-center rounded align-middle -translate-y-0.5 text-ink-500 hover:text-signal focus-visible:outline-2 focus-visible:outline-signal"
        aria-label={`Notes: ${notes}`}
        data-row-notes
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
      >
        <NoteIcon className="h-3.5 w-3.5" />
      </button>
      {at &&
        createPortal(
        <div
          role="tooltip"
          className="pointer-events-none fixed z-50 max-h-64 w-max max-w-xs overflow-hidden rounded-lg border border-ink-700 bg-ink-850 px-3 py-2 text-xs font-normal leading-relaxed whitespace-pre-line text-ink-200 shadow-xl shadow-black/40"
          style={{ left: at.x, top: at.y }}
          data-notes-tooltip
        >
          <div className="mb-1 text-[10px] font-semibold tracking-wider text-ink-400" data-notes-tooltip-title>
            NOTES
          </div>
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
function AddRow({ span, onAdd, inner }: { span: number; onAdd: (title?: string) => Promise<string | null>; inner: string }) {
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
            <div className={inner}>
              <div className="font-medium [overflow-wrap:anywhere] text-ink-300">{p.title || 'New run'}</div>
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
              className={`relative ${inner}`}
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
                placeholder="Name it"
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
                // Safari never focuses a tapped button, so the field's blur would close this empty form
                // before the click lands. Keeping focus in the field lets the tap submit.
                onPointerDown={(e) => e.preventDefault()}
                onMouseDown={(e) => e.preventDefault()}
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

/** `runs` in the order of `ids`; any run not in `ids` (made meanwhile) keeps its place after them. */
function inOrder<T extends { id: string }>(runs: T[], ids: string[] | null): T[] {
  if (!ids) return runs
  const at = new Map(ids.map((id, i) => [id, i]))
  return [...runs].sort((a, b) => (at.get(a.id) ?? Infinity) - (at.get(b.id) ?? Infinity))
}

/** Within this many pixels of the window's top or bottom edge, a drag scrolls the page. */
const DRAG_EDGE = 56
/** How long a dropped row takes to glide into its place (the CSS transition in app.css matches it). */
const DROP_MS = 200

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches

/**
 * Drag to reorder the matrix rows. Each run cell has a grip on its left edge (shown on hover, always on
 * touch screens). Pressing it lifts the row; it follows the pointer (mouse, pen or finger) while the other
 * rows slide out of its way, and on release it glides into the gap, then the order is saved for the user,
 * so their other browsers get it too. Escape cancels: the row glides back. On the keyboard, arrow up and
 * down on the grip move the row one place. The new order shows at once and stays while it saves; if saving
 * fails, the rows go back.
 *
 * While a row is dragged, the rows stay where they are in the DOM and are only shifted with transforms
 * (set on the elements directly, so the matrix doesn't re-render on every pointer move); the new order is
 * rendered once, at the end.
 */
function useRowOrder(given: DashboardRun[], tableRef: React.RefObject<HTMLTableElement | null>, onStart: () => void) {
  const router = useRouter()
  const reorder = useServerFn(reorderRuns)
  // the order being saved, shown until the server sends it back
  const [saving, setSaving] = useState<string[] | null>(null)
  // the run being dragged (or gliding into place after a drop)
  const [dragging, setDragging] = useState<string | null>(null)
  const runs = inOrder(given, saving)
  const runsRef = useRef(runs)
  runsRef.current = runs
  // ends the current drag (or drop) at once
  const stop = useRef<(() => void) | null>(null)
  // false once unmounted: a drag cut short then only tidies up, with nothing left to render
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      stop.current?.()
    }
  }, [])

  const persist = async (order: string[]) => {
    try {
      await reorder({ data: { runIds: order } })
      await router.invalidate()
    } catch (e) {
      alert(e instanceof Error ? e.message : String(e))
    }
    setSaving((cur) => (cur === order ? null : cur))
  }
  const focusGrip = (id: string) =>
    requestAnimationFrame(() => tableRef.current?.querySelector<HTMLElement>(`[data-drag-handle="${id}"]`)?.focus({ preventScroll: true }))

  const start = (e: React.PointerEvent, id: string) => {
    const table = tableRef.current
    if (e.button !== 0 || !table || runsRef.current.length < 2) return
    // no text selection, no focus ring from the press
    e.preventDefault()
    stop.current?.()
    onStart()

    // the rows as laid out now, in page coordinates (so scrolling during the drag doesn't matter)
    const rows = [...table.querySelectorAll<HTMLElement>('[data-run-row]')]
    const ids = rows.map((el) => el.dataset.runRow!)
    const from = ids.indexOf(id)
    if (from < 0) return
    const tops = rows.map((el) => el.getBoundingClientRect().top + scrollY)
    const heights = rows.map((el) => el.getBoundingClientRect().height)
    const h = heights[from]
    const last = rows.length - 1
    const minDy = tops[0] - tops[from]
    const maxDy = tops[last] + heights[last] - (tops[from] + h)
    const startY = e.clientY + scrollY
    let y = e.clientY
    let to = from
    // edge scrolling waits for a real move, so pressing a grip near the edge doesn't scroll at once
    let moved = false

    const setDy = (el: HTMLElement, px: number) => el.style.setProperty('--row-dy', `${px}px`)
    /** Rows between where the dragged one was and where it would go make room for it. */
    const shift = () =>
      rows.forEach((el, i) => {
        if (i !== from) setDy(el, from < to && i > from && i <= to ? -h : to < from && i >= to && i < from ? h : 0)
      })
    const follow = () => {
      const dy = Math.max(minDy, Math.min(maxDy, y + scrollY - startY))
      setDy(rows[from], dy)
      // its place: it passes a row above once its top edge is above that row's middle, and a row below
      // once its bottom edge is below it (edges, not its own middle, so the first and last places can
      // always be reached, whatever the rows' heights)
      const top = tops[from] + dy
      const bottom = top + h
      const next = ids.reduce((n, _, j) => {
        const mid = tops[j] + heights[j] / 2
        return j < from && top < mid ? n - 1 : j > from && bottom > mid ? n + 1 : n
      }, from)
      if (next !== to) {
        to = next
        shift()
      }
    }

    table.dataset.sorting = ''
    setDy(rows[from], 0)
    setDragging(id)
    const move = (ev: PointerEvent) => {
      y = ev.clientY
      moved ||= Math.abs(y + scrollY - startY) > 8
      follow()
    }
    // near the window's top or bottom edge, scroll the page (a long matrix, or the full page one)
    let frame = requestAnimationFrame(function edge() {
      const d = !moved ? 0 : y < DRAG_EDGE ? -(DRAG_EDGE - y) : y > innerHeight - DRAG_EDGE ? y - (innerHeight - DRAG_EDGE) : 0
      if (d) {
        scrollBy(0, Math.max(-20, Math.min(20, d / 2)))
        follow()
      }
      frame = requestAnimationFrame(edge)
    })
    const root = document.documentElement
    const was = { cursor: root.style.cursor, select: root.style.userSelect }
    root.style.cursor = 'grabbing'
    root.style.userSelect = 'none'
    const listen = (on: boolean) => {
      const f = on ? document.addEventListener.bind(document) : document.removeEventListener.bind(document)
      f('pointermove', move)
      f('pointerup', up)
      f('pointercancel', cancel)
      f('keydown', key, true)
    }

    /** Glide the row into its gap (or back, when cancelled), then render the new order. */
    const drop = (keep: boolean) => {
      cancelAnimationFrame(frame)
      listen(false)
      root.style.cursor = was.cursor
      root.style.userSelect = was.select
      if (!keep) to = from
      const order = to === from ? ids : (() => {
        const o = ids.filter((x) => x !== id)
        o.splice(to, 0, id)
        return o
      })()
      // where its gap is: the rows it passed, added up
      const dy = to > from ? tops[to] + heights[to] - (tops[from] + h) : to < from ? tops[to] - tops[from] : 0
      shift()
      rows[from].dataset.dropping = ''
      setDy(rows[from], dy)
      let done = false
      const finish = () => {
        if (done) return
        done = true
        clearTimeout(timer)
        stop.current = null
        // render the new order and take the transforms off in the same frame, so nothing jumps
        if (alive.current)
          flushSync(() => {
            if (order !== ids) setSaving(order)
            setDragging(null)
          })
        for (const el of rows) {
          el.style.removeProperty('--row-dy')
          delete el.dataset.dropping
        }
        delete table.dataset.sorting
        if (order !== ids && alive.current) void persist(order)
      }
      const timer = setTimeout(finish, reducedMotion() ? 0 : DROP_MS)
      stop.current = finish
    }
    const up = () => drop(true)
    const cancel = () => drop(false)
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return
      ev.preventDefault()
      ev.stopPropagation()
      drop(false)
    }
    listen(true)
    stop.current = () => {
      drop(false)
      stop.current?.()
    }
  }

  const onKey = (e: React.KeyboardEvent, id: string) => {
    const d = e.key === 'ArrowUp' ? -1 : e.key === 'ArrowDown' ? 1 : 0
    if (!d || dragging) return
    e.preventDefault()
    const order = runsRef.current.map((r) => r.id)
    const i = order.indexOf(id)
    const j = i + d
    if (i < 0 || j < 0 || j >= order.length) return
    ;[order[i], order[j]] = [order[j], order[i]]
    setSaving(order)
    void persist(order)
    focusGrip(id)
  }

  const grip = (run: { id: string; title: string }) =>
    runs.length > 1 && (
      <button
        type="button"
        className={`absolute inset-y-0 left-0 flex w-3 cursor-grab touch-none justify-center pt-[15px] select-none focus-visible:opacity-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-signal sm:w-4 ${dragging === run.id ? 'cursor-grabbing text-signal opacity-100' : 'text-ink-500 opacity-0 pointer-coarse:opacity-100 group-hover/cell:opacity-100 hover:text-ink-200'}`}
        aria-label={`Move ${run.title}: drag, or use the arrow keys`}
        data-drag-handle={run.id}
        onPointerDown={(e) => start(e, run.id)}
        onKeyDown={(e) => onKey(e, run.id)}
        // the context menu a long press opens would end a touch drag
        onContextMenu={(e) => e.preventDefault()}
      >
        <GripIcon />
      </button>
    )

  return { runs, dragging, grip }
}

function GripIcon() {
  return (
    <svg viewBox="0 0 6 10" className="h-2.5 w-1.5" fill="currentColor" aria-hidden>
      <circle cx="1" cy="1" r="1" />
      <circle cx="5" cy="1" r="1" />
      <circle cx="1" cy="5" r="1" />
      <circle cx="5" cy="5" r="1" />
      <circle cx="1" cy="9" r="1" />
      <circle cx="5" cy="9" r="1" />
    </svg>
  )
}
