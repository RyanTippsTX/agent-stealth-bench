import { Link } from '@tanstack/react-router'
import { useEffect, useRef } from 'react'
import { CATEGORY_META, CONCLUSIVE_WEIGHT, REACH_META, SITE_KIND, enoughAlone, isScoredCheck, type EvaluatedSignal, type SignalDef } from '~/lib/signals'
import { SIGNAL_BASIS } from '~/lib/signals/basis'
import { EvidenceBox } from './Evidence'
import { ExplainerSection } from './ExplainerSection'
import { HoverTip } from './HoverTip'
import { ObservedLabel, VerdictLabel } from './Status'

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
 * What the run found for this signal, right under the title: the one-line result, then which run it was.
 * The verdict itself goes above the title (VerdictLabel), as in the cell's tooltip: a pill in front of
 * this line read as if the line were what the check wanted and the run had failed to do it.
 */
function Observed({ observed }: { observed: ObservedSignal }) {
  const { result } = observed
  return (
    <section data-observed className="mt-2 mb-4 [overflow-wrap:anywhere]">
      <p className="text-sm leading-relaxed text-ink-300" data-observed-summary>
        {result && result.status !== 'na' && <ObservedLabel />}
        {result?.summary ?? 'This run has no reading yet.'}
      </p>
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

// Some checks can issue only one kind of flag. Keep this list with the explanatory
// copy so that, for example, the WebRTC panel never predicts a full-weight failure.
const warningsOnly = new Set([
  'hdr_accept_encoding', 'timezone_vs_ip', 'locale_consistency', 'http_version',
  'cdp_detected', 'plugins', 'hardware', 'media_devices', 'fp_fonts',
  'webrtc_address', 'focus_visibility',
])
const failuresOnly = new Set([
  'ua_headless', 'js_executes', 'ua_js_vs_http', 'platform_consistency',
  'tz_offset', 'js_engine', 'gpu_vs_os', 'headless_js', 'automation_globals',
  'native_tamper', 'languages_empty', 'window_chrome', 'permissions_quirk',
  'scope_consistency', 'event_trust', 'press_and_hold', 'honeypot_field',
])

/** Weights describe this benchmark’s rules. They do not measure confidence in an attribution. */
export function weightTier(def: Pick<SignalDef, 'weight' | 'reach'> & { id?: string }): { tier: string; detail: string } {
  const id = def.id ?? ''
  if (!isScoredCheck(def)) return { tier: 'Not scored', detail: 'This reading provides context and adds no points.' }
  const w = def.weight
  const warningOnly = warningsOnly.has(id)
  const alone = warningOnly ? null : enoughAlone(def)
  const effect = alone
    ? `A failure alone triggers ${SITE_KIND[alone]}${alone === 'advanced' ? '' : ' and all sets that include it'}.`
    : 'This check needs other flags to trigger a rule set.'
  const points = (n: number) => `${n} point${n === 1 ? '' : 's'}`
  const details = [
    !warningOnly && `A failure adds ${points(w)}.`,
    !failuresOnly.has(id) && `A warning adds ${points(w / 2)}.`,
    effect,
  ]
  return {
    tier: `Weight ${w} of ${CONCLUSIVE_WEIGHT}`,
    detail: details.filter(Boolean).join(' '),
  }
}

/** Five small bars, filled up to the signal's weight. */
function WeightMeter({ weight }: { weight: number }) {
  return (
    <span className="mr-2 inline-flex translate-y-[-1px] gap-0.5 align-middle" aria-hidden="true">
      {Array.from({ length: CONCLUSIVE_WEIGHT }, (_, i) => (
        <span key={i} className={`h-2.5 w-1 rounded-[1px] ${i < weight ? 'bg-ink-300' : 'bg-ink-700'}`} />
      ))}
    </span>
  )
}

function HowMuch({ def }: { def: SignalDef }) {
  const t = weightTier(def)
  const scored = isScoredCheck(def)
  return (
    <ExplainerSection label="How much it counts" data-how-much={t.tier}>
      <p className="leading-relaxed text-ink-300" data-reach={def.reach}>
        {scored && <WeightMeter weight={def.weight} />}
        <span className="font-medium text-ink-100">{t.tier}</span>
        {scored && <span> · First counted in {REACH_META[def.reach].short}</span>}
      </p>
      <p className="mt-1 leading-relaxed text-ink-400">{t.detail}</p>
    </ExplainerSection>
  )
}

export function WeightTag({ def, className = '' }: { def: SignalDef; className?: string }) {
  const t = weightTier(def)
  const scored = isScoredCheck(def)
  const reach = REACH_META[def.reach]
  return (
    <HoverTip
      className={`shrink-0 cursor-help font-mono text-xs whitespace-nowrap text-ink-500 ${className}`}
      tip={scored ? `First counted in the ${reach.label}. ${t.tier}. ${t.detail}` : t.detail}
    >
      <span data-weight={def.weight} data-reach={def.reach}>
        {scored ? reach.short : t.tier}
      </span>
    </HoverTip>
  )
}

/** Research about this check is distinct from the raw evidence in this visit. */
function Basis({ id }: { id: string }) {
  const { kind, note, reference } = SIGNAL_BASIS[id]
  return (
    <ExplainerSection label="Basis for this check" data-basis={kind}>
      <p className="leading-relaxed text-ink-300">
        <span className="mr-1.5 inline-block rounded bg-ink-800 px-1.5 py-0.5 text-xs font-medium text-ink-200">{kind}</span>
        {note}
      </p>
      <a
        data-basis-source
        href={reference.url}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-1 inline-block text-xs text-signal underline underline-offset-2 hover:text-ink-100"
      >
        {reference.label} <span aria-hidden="true">↗</span>
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
    </ExplainerSection>
  )
}

/** Shared by live signals, run details and the matrix dialog. */
export function SignalExplainer({
  def,
  headingLevel = 3,
  showTitle = true,
  beforeTitle,
  afterTitle,
  evidence,
}: {
  def: SignalDef
  headingLevel?: 2 | 3
  /** off on /signals and the run page, where the signal's row already shows its name */
  showTitle?: boolean
  /** shown right above the title (the matrix dialog's verdict for the run) */
  beforeTitle?: React.ReactNode
  /** shown right under the title (the matrix dialog's result for the run) */
  afterTitle?: React.ReactNode
  /** the raw-data box (an EvidenceBox), placed after "What this is" so the data means something by then */
  evidence?: React.ReactNode
}) {
  const H = `h${headingLevel}` as 'h2' | 'h3'
  // one text size of its own, so it reads the same wherever it is placed
  return (
    <div className="min-w-0 text-sm [overflow-wrap:anywhere]">
      {showTitle && beforeTitle}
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
        <span className="mb-1 flex items-center gap-1.5 font-medium text-signal">
          <svg viewBox="0 0 16 16" aria-hidden="true" className="size-3.5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
            <circle cx="8" cy="8" r="6.25" />
            <path d="M8 7.25v4" />
            <circle cx="8" cy="4.9" r="0.4" fill="currentColor" />
          </svg>
          What this is
        </span>
        {def.how}
      </p>
      {evidence}
      <ExplainerSection label="What else could cause this?" data-other-causes="">
        <p className="leading-relaxed text-ink-300">{def.otherCauses}</p>
      </ExplainerSection>
      <Basis id={def.id} />
      <HowMuch def={def} />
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
              beforeTitle={observed && <VerdictLabel status={observed.result?.status ?? 'na'} className="mb-1 text-xs" />}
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
