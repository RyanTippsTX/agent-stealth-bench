import { Link } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'
import { CATEGORY_META, STATUS_MEANING, type EvaluatedSignal, type SignalDef, type SignalStatus } from '~/lib/signals'
import { HoverTip } from './HoverTip'
import { STATUS_STYLE, StatusGlyph, StatusPill } from './Status'

/** One matrix cell's outcome, shown under the signal's title when the dialog is opened from a cell. */
export interface ObservedSignal {
  runTitle: string
  /** e.g. "Run 3 · Completed · 2h ago" */
  runLabel: string
  runId: string
  /** undefined when the run has no result for this signal yet */
  result: EvaluatedSignal | undefined
}

function Observed({ observed, signalId }: { observed: ObservedSignal; signalId: string }) {
  const { result } = observed
  const evidence = result?.evidence && Object.keys(result.evidence).length ? result.evidence : null
  return (
    <section data-observed className="mt-3 mb-4 rounded-xl border border-ink-700 bg-ink-950/70 p-3.5 [overflow-wrap:anywhere]">
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-semibold uppercase tracking-wider text-ink-300">This run</span>
        <span data-observed-status={result?.status ?? 'na'}>
          <StatusPill status={result?.status ?? 'na'} />
        </span>
      </div>
      <div className="mt-1 text-xs text-ink-400">
        <span className="text-ink-200" data-observed-run>{observed.runTitle}</span>
        <span className="mx-1.5 text-ink-600">·</span>
        {observed.runLabel}
      </div>
      <p className="mt-2 text-sm leading-relaxed text-ink-200" data-observed-summary>
        {result?.summary ?? 'No result yet: this run has not been visited.'}
      </p>
      {evidence && (
        <details className="mt-2">
          <summary className="cursor-pointer select-none text-xs text-ink-400 hover:text-ink-200">Raw evidence</summary>
          <pre className="mt-2 max-h-48 overflow-auto rounded-lg border border-ink-800 bg-ink-950 p-2.5 text-[11px] leading-snug text-ink-300 [overflow-wrap:normal]">
            {JSON.stringify(evidence, null, 2)}
          </pre>
        </details>
      )}
      <Link
        to="/runs/$runId"
        params={{ runId: observed.runId }}
        hash={`sig-${signalId}`}
        className="mt-2 inline-block text-xs text-signal hover:underline"
        data-observed-run-link
      >
        Open in run details →
      </Link>
    </section>
  )
}

/** Anchor id of a signal's row on /signals (used by "See all signals" links). */
export const signalAnchor = (id: string) => `sig-${id}`

function OutcomeRow({ k, text }: { k: SignalStatus; text: string }) {
  return (
    <li className="flex items-start gap-2 text-ink-300 leading-relaxed" data-outcome={k}>
      <span className={`mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded text-[9px] font-bold ${STATUS_STYLE[k].bg} ${STATUS_STYLE[k].text}`} aria-hidden>
        <StatusGlyph status={k} />
      </span>
      <span>
        <span className={`font-medium ${STATUS_STYLE[k].text}`}>{STATUS_STYLE[k].label}: </span>
        {text}
      </span>
    </li>
  )
}

function Outcomes({ def }: { def: SignalDef }) {
  if (!def.weight) {
    return (
      <ul className="grid gap-1.5">
        <OutcomeRow k="info" text={`${STATUS_MEANING.info} It doesn't count toward the bot risk score.`} />
      </ul>
    )
  }
  const points = (n: number) => `${n} risk point${n === 1 ? '' : 's'}`
  const rows = [
    { k: 'pass' as const, extra: '' },
    { k: 'warn' as const, extra: `Adds ${points(def.weight / 2)}.` },
    {
      k: 'fail' as const,
      extra: `Adds ${points(def.weight)}.${def.weight >= 5 ? ' Decisive on its own: the score is floored at 60.' : ''}`,
    },
  ]
  return (
    <ul className="grid gap-1.5">
      {rows.map(({ k, extra }) => (
        <OutcomeRow key={k} k={k} text={`${STATUS_MEANING[k]} ${extra}`.trim()} />
      ))}
    </ul>
  )
}

/** The signal's weight in the risk score ("w3", or "info" when it doesn't count), explained on hover. */
export function WeightTag({ def, className = '' }: { def: SignalDef; className?: string }) {
  return (
    <HoverTip
      className={`shrink-0 cursor-help font-mono text-xs text-ink-500 ${className}`}
      tip={def.weight ? `Weight ${def.weight} of 5 in the risk score: a fail adds ${def.weight} points, a warn ${def.weight / 2}` : "Informational: doesn't count toward the risk score"}
    >
      <span data-weight={def.weight}>{def.weight ? `w${def.weight}` : 'info'}</span>
    </HoverTip>
  )
}

/**
 * The explanation of one signal: what it checks, how a site knows, what each verdict means and what
 * agents do about it. Shared by the live /signals page and the dashboard matrix popover so the text lives
 * only in the signal definitions.
 */
export function SignalExplainer({
  def,
  headingLevel = 3,
  showCategory = true,
  showTitle = true,
  afterTitle,
}: {
  def: SignalDef
  headingLevel?: 2 | 3
  /** off where the card already sits under its category heading */
  showCategory?: boolean
  /** off on /signals, where the signal's row already shows its name */
  showTitle?: boolean
  /** shown right under the title (the matrix dialog's "This run" card) */
  afterTitle?: React.ReactNode
}) {
  const H = `h${headingLevel}` as 'h2' | 'h3'
  const cat = CATEGORY_META[def.category]
  // one text size of its own, so it reads the same wherever it is placed
  return (
    <div className="min-w-0 text-sm [overflow-wrap:anywhere]">
      {showTitle && (
        <div className="flex items-baseline justify-between gap-3">
          <H className="font-display text-lg font-semibold" data-signal-title>{def.name}</H>
          <WeightTag def={def} />
        </div>
      )}
      {afterTitle}
      {showCategory && (
        <p className="mt-1 text-ink-400 leading-relaxed">
          <span className="text-ink-200 font-medium">What it checks: </span>
          {cat.label} · {cat.blurb}
        </p>
      )}
      <p className="mt-3 text-ink-300 leading-relaxed">
        <span className="text-signal font-medium">How a site knows: </span>
        {def.how}
      </p>
      <div className="mt-3">
        <div className="mb-1.5 font-medium text-ink-200">What the result means</div>
        <Outcomes def={def} />
      </div>
      {def.evade !== '—' && (
        <p className="mt-3 text-ink-400 leading-relaxed">
          <span className="text-warn font-medium">What agents do: </span>
          {def.evade}
        </p>
      )}
    </div>
  )
}

/**
 * Modal explanation of one signal. A native <dialog> (top layer, so the matrix's overflow clipping
 * doesn't matter; Esc closes it and focus returns to the opener). Bottom sheet on phones, centred
 * card on larger screens. Clicking the backdrop closes it.
 */
export function SignalDialog({
  def,
  observed,
  onClose,
}: {
  def: SignalDef | null
  /** set when opened from a matrix cell: that run's outcome is shown under the title */
  observed?: ObservedSignal | null
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const d = ref.current
    if (!d) return
    if (def && !d.open) d.showModal()
    if (!def && d.open) d.close()
  }, [def])
  return (
    <dialog
      ref={ref}
      aria-label={def ? `About the “${def.name}” signal` : undefined}
      onClose={onClose}
      onClick={(e) => {
        // a click on the dialog element itself (not its content) is a click on the backdrop
        if (e.target === e.currentTarget) e.currentTarget.close()
      }}
      className="m-0 mt-auto w-full max-w-none max-h-[85dvh] rounded-t-2xl border border-ink-700 bg-ink-900 p-0 text-ink-100 shadow-2xl backdrop:bg-ink-950/70 backdrop:backdrop-blur-sm sm:m-auto sm:max-w-lg sm:rounded-2xl"
    >
      {def && (
        <div className="flex max-h-[85dvh] flex-col">
          <div className="flex items-center justify-between gap-3 border-b border-ink-800 px-5 py-3">
            <span className="text-xs font-semibold uppercase tracking-wider text-ink-400">
              Signal · {CATEGORY_META[def.category].label}
            </span>
            <button
              type="button"
              className="btn-danger -mr-2 h-9 w-9 p-0"
              aria-label="Close"
              onClick={() => ref.current?.close()}
              autoFocus
            >
              ✕
            </button>
          </div>
          <div className="overflow-y-auto overscroll-contain px-5 py-4">
            <SignalExplainer def={def} headingLevel={2} afterTitle={observed && <Observed observed={observed} signalId={def.id} />} />
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-ink-800 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {/* Plain <a>: /signals scores the page request itself, so it must be a real document navigation. */}
            <a href={`/signals#${signalAnchor(def.id)}`} className="text-sm text-signal hover:underline" data-see-all-signals>
              See all signals →
            </a>
            <button type="button" className="btn-ghost py-1.5" onClick={() => ref.current?.close()}>
              Done
            </button>
          </div>
        </div>
      )}
    </dialog>
  )
}
