import { Link } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'
import { CATEGORY_META, CAUGHT_AT, CONCLUSIVE_WEIGHT, REACH_META, SITE_KIND, enoughAlone, type EvaluatedSignal, type SignalDef } from '~/lib/signals'
import { EvidenceBox } from './Evidence'
import { ExplainerSection } from './ExplainerSection'
import { HoverTip } from './HoverTip'
import { StatusPill } from './Status'

/** One matrix cell's outcome, shown under the signal's title when the dialog is opened from a cell. */
export interface ObservedSignal {
  runTitle: string
  /** e.g. "Run 3 · Completed · 2h ago" */
  runLabel: string
  runId: string
  /** undefined when the run has no result for this signal yet */
  result: EvaluatedSignal | undefined
}

/**
 * The run's verdict for this signal, right under the title: pill + one-line result, then which run it
 * was. No card around it, so it reads like the signal's row on the run page.
 */
function Observed({ observed }: { observed: ObservedSignal }) {
  const { result } = observed
  return (
    <section data-observed className="mt-2 mb-4 [overflow-wrap:anywhere]">
      <div className="flex items-start gap-2.5">
        <span className="shrink-0" data-observed-status={result?.status ?? 'na'}>
          <StatusPill status={result?.status ?? 'na'} />
        </span>
        <p className="pt-px text-sm leading-relaxed text-ink-200" data-observed-summary>
          {result?.summary ?? 'No result yet: this run has not been visited.'}
        </p>
      </div>
      <p className="mt-1 text-xs text-ink-500">
        <span className="text-ink-400" data-observed-run>{observed.runTitle}</span>
        <span className="mx-1.5 text-ink-600">·</span>
        {observed.runLabel}
      </p>
    </section>
  )
}

/** Anchor id of a signal's row on /signals (used by "See all signals" links). */
export const signalAnchor = (id: string) => `sig-${id}`

/**
 * How much one result of a signal proves: a word, then what its points do. The points only mean something
 * against what it takes for a kind of site to act, so the sentence says which sites one fail is enough for.
 */
export function weightTier(def: Pick<SignalDef, 'weight' | 'reach'>): { tier: string; detail: string } {
  const w = def.weight
  if (!w || def.reach === 'beyond') return { tier: 'Not scored', detail: 'Recorded for information. It never changes the stealth score.' }
  const tier = w >= CONCLUSIVE_WEIGHT ? 'Conclusive' : w >= 3 ? 'Strong' : 'Minor'
  const pts = `A fail flags ${w} point${w === 1 ? '' : 's'} and a warn ${w / 2}, which lower the stealth score.`
  const stricter = (r: keyof typeof SITE_KIND) => (r === 'advanced' ? '' : ' and anything stricter')
  const alone = enoughAlone(def)
  if (alone === def.reach) return { tier, detail: `${pts} One fail is enough alone for ${SITE_KIND[alone]}${stricter(alone)} to act.` }
  // the kind of site that runs this check needs more than one fail of it
  const kind = SITE_KIND[def.reach]
  const needs = `${kind.replace(/^./, (c) => c.toUpperCase())} ${def.reach === 'advanced' ? 'act' : 'acts'} at ${CAUGHT_AT[def.reach]} points`
  if (alone) return { tier, detail: `${pts} ${needs}, so one fail is enough alone only for ${SITE_KIND[alone]}${stricter(alone)}.` }
  return { tier, detail: `${pts} ${needs}, so one fail is never enough alone.` }
}

/** A small robot head, for "How agents get around it". */
function BotIcon() {
  return (
    <svg
      viewBox="0 0 16 16"
      aria-hidden="true"
      className="mr-1.5 inline-block size-3.5 -translate-y-px align-middle text-warn"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M8 1.75v2" />
      <rect x="2.75" y="3.75" width="10.5" height="9" rx="2.25" />
      <path d="M1 7.5v2.5M15 7.5v2.5M6.25 10.25h3.5" />
      <circle cx="6" cy="7.25" r="0.6" fill="currentColor" />
      <circle cx="10" cy="7.25" r="0.6" fill="currentColor" />
    </svg>
  )
}

/** Five small bars, filled up to the signal's weight. */
function WeightMeter({ weight }: { weight: number }) {
  return (
    <span className="mr-2 inline-flex translate-y-[-1px] gap-0.5 align-middle" aria-hidden="true">
      {[1, 2, 3, 4, 5].map((i) => (
        <span key={i} className={`h-2.5 w-1 rounded-[1px] ${i <= weight ? 'bg-ink-300' : 'bg-ink-700'}`} />
      ))}
    </span>
  )
}

/** "How much it counts": who runs a check like it, and how much one result proves. */
function HowMuch({ def }: { def: SignalDef }) {
  const t = weightTier(def)
  const reach = REACH_META[def.reach]
  return (
    <ExplainerSection label="How much it counts" data-how-much={t.tier}>
      <p className="leading-relaxed text-ink-400" data-reach={def.reach}>
        <span className="font-medium text-ink-200">Checked by: {reach.label.toLowerCase()}.</span> {reach.who}
      </p>
      <p className="mt-1.5 leading-relaxed text-ink-400">
        <WeightMeter weight={def.weight} />
        <span className="font-medium text-ink-200">{t.tier}.</span> {t.detail}
      </p>
    </ExplainerSection>
  )
}

/** Who runs a check like this one and its points ("Common · 3 pts"; "info" when it is not scored), explained on hover. */
export function WeightTag({ def, className = '' }: { def: SignalDef; className?: string }) {
  const reach = REACH_META[def.reach]
  const t = weightTier(def)
  return (
    <HoverTip
      className={`shrink-0 cursor-help font-mono text-xs whitespace-nowrap text-ink-500 ${className}`}
      tip={def.weight ? `Checked by: ${reach.label.toLowerCase()}. ${t.tier}. ${t.detail}` : 'Not scored: recorded for information. It never changes the stealth score.'}
    >
      <span data-weight={def.weight} data-reach={def.reach}>
        {!def.weight ? 'info' : `${reach.short} · ${def.weight} pt${def.weight === 1 ? '' : 's'}`}
      </span>
    </HoverTip>
  )
}

/**
 * The explanation of one signal, the same everywhere it appears (/signals, the run page, the matrix
 * dialog), read top to bottom:
 *   1. What this is: what the signal is and why it gives a bot away, in plain words
 *   2. the raw data observed (passed in as `evidence`, shown only when there is some)
 *   3. How much it counts: who runs a check like it, and its weight
 *   4. How agents get around it
 * The text lives in the signal definitions.
 */
export function SignalExplainer({
  def,
  headingLevel = 3,
  showTitle = true,
  afterTitle,
  evidence,
}: {
  def: SignalDef
  headingLevel?: 2 | 3
  /** off on /signals and the run page, where the signal's row already shows its name */
  showTitle?: boolean
  /** shown right under the title (the matrix dialog's verdict for the run) */
  afterTitle?: React.ReactNode
  /** the raw-data box (an EvidenceBox), placed after "What this is" so the data means something by then */
  evidence?: React.ReactNode
}) {
  const H = `h${headingLevel}` as 'h2' | 'h3'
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
      {/* docs-style callout: the takeaway of the whole explanation, so it gets the one frame */}
      <p
        className="rounded-md border-l-2 border-signal/70 bg-signal/[0.07] px-3 py-2.5 leading-relaxed text-ink-300 first:mt-0 [&:not(:first-child)]:mt-3"
        data-what-this-is
      >
        <svg
          viewBox="0 0 16 16"
          aria-hidden="true"
          className="mr-1.5 inline-block size-3.5 -translate-y-px align-middle text-signal"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
        >
          <circle cx="8" cy="8" r="6.25" />
          <path d="M8 7.25v4" />
          <circle cx="8" cy="4.9" r="0.4" fill="currentColor" />
        </svg>
        <span className="font-medium text-signal">What this is: </span>
        {def.how}
      </p>
      {evidence}
      <HowMuch def={def} />
      {def.evade !== '—' && (
        // the lighter partner of the "What this is" callout: amber bar + bot icon, no fill, so the cyan one still leads
        <p className="mt-4 border-l-2 border-warn/60 py-0.5 pl-3 leading-relaxed text-ink-300" data-workaround>
          <BotIcon />
          <span className="font-medium text-warn">How agents get around it: </span>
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
            <SignalExplainer
              def={def}
              headingLevel={2}
              afterTitle={observed && <Observed observed={observed} />}
              evidence={observed && <EvidenceBox label="Observed in this run" evidence={observed.result?.evidence} />}
            />
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-ink-800 px-5 py-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {/* From a cell the next step is that run; from a column header, the signal on /signals. */}
            {observed ? (
              <Link
                to="/runs/$runId"
                params={{ runId: observed.runId }}
                hash={`sig-${def.id}`}
                className="text-sm text-signal hover:underline"
                data-observed-run-link
              >
                Open in run details →
              </Link>
            ) : (
              // Plain <a>: /signals scores the page request itself, so it must be a real document navigation.
              <a href={`/signals#${signalAnchor(def.id)}`} className="text-sm text-signal hover:underline" data-see-all-signals>
                See all signals →
              </a>
            )}
            <button type="button" className="btn-ghost py-1.5" onClick={() => ref.current?.close()}>
              Done
            </button>
          </div>
        </div>
      )}
    </dialog>
  )
}
