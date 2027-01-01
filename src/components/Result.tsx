/** Shared by the matrix, the run page and the live /signals page. */
import {
  CAUGHT_AT,
  CONCLUSIVE_WEIGHT,
  METER_NOTCHES,
  REACH_META,
  RESULT_LEVELS,
  SCORING_VERSION,
  SITE_REACH,
  STEALTH_BAND,
  meterNotches,
  resultLevel,
  scoreCoverage,
  scoreWorking,
  type Flag,
  type ResultTone,
  type Verdict,
} from '~/lib/signals'

export const TONE_STYLE: Record<ResultTone | 'none', { text: string; border: string; bar: string }> = {
  pass: { text: 'text-pass', border: 'border-pass/40', bar: 'bg-pass' },
  warn: { text: 'text-warn', border: 'border-warn/40', bar: 'bg-warn' },
  serious: { text: 'text-serious', border: 'border-serious/40', bar: 'bg-serious' },
  fail: { text: 'text-fail', border: 'border-fail/40', bar: 'bg-fail' },
  none: { text: 'text-ink-500', border: 'border-ink-700', bar: 'bg-ink-600' },
}

export const verdictTone = (v: Pick<Verdict, 'level'>): ResultTone | 'none' => (v.level === null ? 'none' : resultLevel(v.level).tone)

/** Each notch covers 20 points of the experimental score. Empty means there is no result. */
export function ResultMeter({ verdict, className = '' }: { verdict: Pick<Verdict, 'level' | 'score'>; className?: string }) {
  const tone = TONE_STYLE[verdictTone(verdict)]
  const lit = meterNotches(verdict.score)
  return (
    <span className={`inline-flex gap-0.5 ${className}`} aria-hidden="true" data-result-meter={lit}>
      {Array.from({ length: METER_NOTCHES }, (_, i) => (
        <span key={i} className={`h-1.5 flex-1 rounded-full ${i < lit ? tone.bar : 'bg-ink-700'}`} />
      ))}
    </span>
  )
}

export function ResultBadge({
  verdict,
  size = 'sm',
  nativeTitle = true,
}: {
  verdict: Verdict
  size?: 'sm' | 'lg'
  /** off where a custom hover card explains it (the matrix) */
  nativeTitle?: boolean
}) {
  const tone = TONE_STYLE[verdictTone(verdict)]
  if (size === 'lg')
    return (
      <div className={`rounded-2xl border ${tone.border} px-5 py-4`} data-result-level={verdict.level ?? ''} data-result-pending={verdict.pending ? '' : undefined}>
        <div className="text-xs uppercase tracking-wider text-ink-300">Benchmark result</div>
        <div className={`mt-2 font-display text-xl font-semibold leading-tight ${verdict.level === null ? 'text-ink-100' : tone.text}`}>{verdict.label}</div>
        <p className="mt-1.5 text-sm text-ink-300">{verdict.meaning}</p>
        {!verdict.pending && verdict.measured > 0 && (
          <p className="mt-2 text-xs leading-relaxed text-ink-300" data-score-coverage={verdict.measured}>{scoreCoverage(verdict)}</p>
        )}
        {verdict.score !== null && (
          <div className="mt-3 border-t border-ink-700 pt-3 text-xs text-ink-300">
            <span>Experimental Stealth Score</span>
            <div className="mt-1 flex items-center gap-2">
              <span className="font-mono text-base font-semibold tabular-nums text-ink-100" data-result-score={verdict.score}>
                {verdict.score}
              </span>
              <span>of 100</span>
              <ResultMeter verdict={verdict} className="ml-1 flex flex-1" />
            </div>
            <a href="/methodology" className="mt-2 inline-block text-signal underline-offset-2 hover:underline">Scoring method {SCORING_VERSION}</a>
          </div>
        )}
      </div>
    )
  const description = verdict.score === null
    ? `${verdict.label}. ${verdict.meaning}`
    : `${verdict.label}. Experimental Stealth Score ${verdict.score} of 100. ${scoreCoverage(verdict)}`
  return (
    <span
      className={`inline-flex items-center rounded-md border px-1.5 py-0.5 font-mono text-xs tabular-nums ${tone.text} ${tone.border}`}
      role="img"
      aria-label={description}
      title={nativeTitle ? description : undefined}
      data-result-level={verdict.level ?? ''}
      data-result-score={verdict.score ?? undefined}
      data-result-pending={verdict.pending ? '' : undefined}
    >
      {verdict.score ?? '—'}
    </span>
  )
}

/** Show the band associated with each number of triggered rule sets. */
export function ResultScale({ current }: { current?: number | null }) {
  return (
    <ul className="space-y-1.5" aria-label="Experimental Stealth Score bands" data-result-scale>
      {RESULT_LEVELS.map((r) => (
        <li key={r.level} className="grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-2" aria-current={current === r.level ? 'true' : undefined} data-level={r.level}>
          <ResultMeter verdict={{ level: r.level, score: STEALTH_BAND[r.level][1] }} className="mt-[0.45em] flex" />
          <span>
            <span className={current === r.level ? 'font-semibold text-signal' : 'font-medium text-ink-100'}>{r.label}</span>{' '}
            <span className="font-mono whitespace-nowrap text-ink-300">{STEALTH_BAND[r.level].join('–')}</span>
            <span className="block text-ink-300">{r.meaning}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}

const STATUS_TEXT = { fail: 'text-fail', warn: 'text-warn' } as const

/** The rules behind a result, one to a line. */
export function ResultMethod({ className = '' }: { className?: string }) {
  return (
    <ul className={`list-disc space-y-1 pl-4 text-ink-300 ${className}`} data-result-method>
      <li>A failed check adds its weight in points, from 1 to {CONCLUSIVE_WEIGHT}. A warning adds half. Passes never cancel points.</li>
      <li>Extended includes Core. Full includes Extended. Each set triggers at its threshold or on one failure of weight {CONCLUSIVE_WEIGHT}.</li>
      <li>The first set triggered determines the score band. If none trigger, use the top band. The Full set’s total determines the deduction.</li>
      <li>“Not observed” and “Info” add no points. A missing check-in can still flag a check that measures delivery. Compare visits with similar coverage.</li>
      <li>The experimental Stealth Score is a heuristic. It cannot predict a website’s response.</li>
    </ul>
  )
}

function FlagChip({ flag, anchor }: { flag: Flag; anchor: (id: string) => string }) {
  const detail = `${flag.status === 'fail' ? 'Failure' : 'Warning'} · ${flag.points} point${flag.points === 1 ? '' : 's'} · First counted in the ${REACH_META[flag.reach].label}`
  return (
    <a
      href={anchor(flag.id)}
      data-flag={flag.id}
      className={`rounded-md px-2 py-1 text-xs [overflow-wrap:anywhere] ${flag.status === 'fail' ? 'bg-fail/15 text-fail' : 'bg-warn/15 text-warn'}`}
      title={detail}
      aria-label={`${flag.name} · ${detail}`}
    >
      {flag.name}
    </a>
  )
}

/** Explain the observed total or the single-check rule that determined the band. */
export function resultReason(v: Verdict): string {
  if (v.pending) return 'The run is still in progress. The readings can change before the result is final.'
  if (v.level === null) return v.meaning
  if (!v.flags.length) return 'No measured check returned a scored warning or failure.'
  if (v.caughtAt === null) {
    const total = v.seen.advanced
    return `The Full set counted ${total} point${total === 1 ? '' : 's'}, below its threshold of ${CAUGHT_AT.advanced}.`
  }
  const set = REACH_META[v.caughtAt].short
  const single = v.deciding.find((f) => f.conclusive)
  if (single) return `“${single.name}” failed at weight ${CONCLUSIVE_WEIGHT}. That triggers the ${set} set on its own.`
  return `The ${set} set counted ${v.seen[v.caughtAt]} points. Its threshold is ${CAUGHT_AT[v.caughtAt]}.`
}

/** Show the first triggered set’s flags, then the additional checks that contributed to the total. */
export function ResultReasons({ verdict, anchor = (id) => `#sig-${id}` }: { verdict: Verdict; anchor?: (id: string) => string }) {
  const deciding = new Set(verdict.deciding.map((f) => f.id))
  const rest = verdict.flags.filter((f) => !deciding.has(f.id))
  return (
    <div data-result-reasons>
      <p className="text-sm text-ink-300" data-result-reason>
        {resultReason(verdict)}
      </p>
      {verdict.deciding.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5" data-flags="deciding">
          {verdict.deciding.map((f) => (
            <FlagChip key={f.id} flag={f} anchor={anchor} />
          ))}
        </div>
      )}
      {rest.length > 0 && (
        <>
          {verdict.deciding.length > 0 && (
            <div className="mt-3 text-xs text-ink-300">
              Additional flags in the Full total
            </div>
          )}
          <div className="mt-2 flex flex-wrap gap-1.5" data-flags="other">
            {rest.map((f) => (
              <FlagChip key={f.id} flag={f} anchor={anchor} />
            ))}
          </div>
        </>
      )}
    </div>
  )
}

/** Keep check points, rule thresholds and score arithmetic in separate steps. */
export function ResultLadder({ verdict }: { verdict: Verdict }) {
  const working = scoreWorking(verdict)
  if (!working) return null
  const head = 'pb-1 font-normal text-ink-300'
  const number = 'py-0.5 pl-2 text-right font-mono tabular-nums text-ink-200'
  return (
    <div className="space-y-3 text-ink-300" data-result-ladder>
      <p>{scoreCoverage(verdict)}</p>
      {verdict.flags.length > 0 && (
        <table className="w-full" data-flag-points>
          <caption className="sr-only">Points from scored warnings and failures</caption>
          <thead>
            <tr className="text-left">
              <th scope="col" className={head}>Flagged check</th>
              <th scope="col" className={`${head} pl-2`}>First set</th>
              <th scope="col" className={`${head} pl-2 text-right`}>Points</th>
            </tr>
          </thead>
          <tbody>
            {verdict.flags.map((f) => (
              <tr key={f.id} className="align-baseline">
                <th scope="row" className="py-0.5 text-left font-normal text-ink-200 [overflow-wrap:anywhere]">
                  {f.name} <span className={STATUS_TEXT[f.status]}>({f.status})</span>
                </th>
                <td className="py-0.5 pl-2">{REACH_META[f.reach].short}</td>
                <td className={number}>{f.points}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <table className="w-full border-t border-ink-800">
        <caption className="sr-only">Cumulative points compared with each rule set’s threshold</caption>
        <thead>
          <tr className="text-left">
            <th scope="col" className={`${head} pt-2`}>Rule set</th>
            <th scope="col" className={`${head} pt-2 pl-2 text-right`}>Points</th>
            <th scope="col" className={`${head} pt-2 pl-2 text-right`}>Threshold</th>
            <th scope="col" className={`${head} pt-2 pl-2 text-right`}>Triggered</th>
          </tr>
        </thead>
        <tbody>
          {SITE_REACH.map((reach, index) => {
            const triggered = verdict.caughtAt !== null && index >= SITE_REACH.indexOf(verdict.caughtAt)
            const single = triggered && verdict.seen[reach] < CAUGHT_AT[reach]
            return (
              <tr key={reach} className="align-baseline" data-reach={reach} data-triggered={triggered ? '' : undefined}>
                <th scope="row" className="py-0.5 text-left font-normal text-ink-200">{REACH_META[reach].short}</th>
                <td className={number}>{verdict.seen[reach]}</td>
                <td className={number}>{CAUGHT_AT[reach]}</td>
                <td className={`py-0.5 pl-2 text-right ${triggered ? 'text-ink-100' : ''}`}>
                  {single ? `Yes (weight ${CONCLUSIVE_WEIGHT})` : triggered ? 'Yes' : 'No'}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <table className="w-full border-t border-ink-800" data-score-working>
        <caption className="sr-only">Experimental Stealth Score calculation</caption>
        <tbody>
          <tr className="align-baseline">
            <th scope="row" className="pt-2 text-left font-normal text-ink-200">Band maximum</th>
            <td className="pt-2 pl-2">{working.startWhy}</td>
            <td className={`${number} pt-2`}>{working.start}</td>
          </tr>
          <tr className="align-baseline">
            <th scope="row" className="py-0.5 text-left font-normal text-ink-200">Deduction</th>
            <td className="py-0.5 pl-2">{working.lostWhy}</td>
            <td className={number}>{working.lost ? `−${working.lost}` : 0}</td>
          </tr>
          <tr className="align-baseline">
            <th scope="row" colSpan={2} className="pt-1 text-left font-medium text-ink-100">Experimental Stealth Score</th>
            <td className={`pt-1 pl-2 text-right font-mono font-semibold ${TONE_STYLE[verdictTone(verdict)].text}`} data-score-working-total>
              {verdict.score}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  )
}
