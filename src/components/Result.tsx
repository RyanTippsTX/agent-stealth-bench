/**
 * A run's result: which of the four it got, and what put it there. Shared by the matrix, the
 * run page and the live /signals page, so the same words explain it everywhere.
 */
import { CAUGHT_AT, CONCLUSIVE_WEIGHT, METER_NOTCHES, RESULT_UNFINISHED, REACH_META, RESULT_LEVELS, STEALTH_BAND, SITE_REACH, meterNotches, resultLevel, scoreWorking, type Flag, type ResultTone, type SiteReach, type Verdict } from '~/lib/signals'

export const TONE_STYLE: Record<ResultTone | 'none', { text: string; border: string; bar: string }> = {
  pass: { text: 'text-pass', border: 'border-pass/40', bar: 'bg-pass' },
  warn: { text: 'text-warn', border: 'border-warn/40', bar: 'bg-warn' },
  serious: { text: 'text-serious', border: 'border-serious/40', bar: 'bg-serious' },
  fail: { text: 'text-fail', border: 'border-fail/40', bar: 'bg-fail' },
  none: { text: 'text-ink-500', border: 'border-ink-700', bar: 'bg-ink-600' },
}

export const verdictTone = (v: Pick<Verdict, 'level'>): ResultTone | 'none' => (v.level === null ? 'none' : resultLevel(v.level).tone)

/**
 * The stealth score as five notches of 20 points each, and more is better. The number fills it, and the
 * result colors it: a run that looks human lights four or five notches in green, and a run a site would
 * act on three (amber), two (orange) or one (red). None lit means there is no result yet.
 */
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
        <div className="text-xs uppercase tracking-wider text-ink-400">Stealth score</div>
        <div className="mt-1 flex items-baseline gap-1.5">
          <span className={`font-display text-4xl leading-none font-semibold tabular-nums ${tone.text}`} data-result-score={verdict.score ?? ''}>
            {verdict.score ?? '—'}
          </span>
          {verdict.score !== null && <span className="text-sm text-ink-500">of 100</span>}
        </div>
        <ResultMeter verdict={verdict} className="mt-3 flex w-full" />
        <div className={`mt-3 font-medium ${tone.text}`}>{verdict.label}</div>
        <div className="mt-1 text-sm text-ink-300">{verdict.meaning}</div>
      </div>
    )
  // the number alone, in its result's color; with no result an empty box, and the pill beside the title says why
  return (
    <span
      className={`inline-flex items-center rounded-md border px-1.5 py-0.5 font-mono text-xs tabular-nums ${tone.text} ${tone.border}`}
      title={nativeTitle ? (verdict.score === null ? verdict.label : `Stealth score ${verdict.score} of 100: ${verdict.label}`) : undefined}
      data-result-level={verdict.level ?? ''}
      data-result-score={verdict.score ?? undefined}
      data-result-pending={verdict.pending ? '' : undefined}
    >
      {verdict.score ?? '—'}
    </span>
  )
}

/** The four results, best first, each with its range of scores: the matrix column's legend and the "how is this worked out" lists. */
export function ResultScale({ current }: { current?: number | null }) {
  return (
    <ul className="space-y-1.5" data-result-scale>
      {RESULT_LEVELS.map((r) => (
        <li key={r.level} className={`grid grid-cols-[2.25rem_minmax(0,1fr)] gap-x-2 ${current != null && current !== r.level ? 'opacity-60' : ''}`} data-level={r.level}>
          {/* the legend shows each range at its top: five notches for "Looks human", down to one */}
          <ResultMeter verdict={{ level: r.level, score: STEALTH_BAND[r.level][1] }} className="mt-[0.45em] flex" />
          <span>
            <span className="font-medium text-ink-100">{r.label}</span> <span className="font-mono text-ink-500">{STEALTH_BAND[r.level].join('–')}</span>
            <span className="block text-ink-400">{r.meaning}</span>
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
    <ul className={`list-disc space-y-1 pl-4 ${className}`} data-result-method>
      <li>A failed check flags its weight in points, from 1 to {CONCLUSIVE_WEIGHT}. A warn flags half. These are not points of the stealth score.</li>
      <li>Points count for the level of bot protection that runs a check like it, and for every stricter level.</li>
      <li>A level acts once the points flagged reach what it needs, or on any one fail of weight {CONCLUSIVE_WEIGHT}.</li>
      <li>The lowest level that would act sets the range of the stealth score, and the points flagged take the score down inside that range.</li>
      <li>Passed checks never offset a failed one, and readings no site takes are not scored.</li>
    </ul>
  )
}

function FlagChip({ flag, anchor }: { flag: Flag; anchor: (id: string) => string }) {
  return (
    <a
      href={anchor(flag.id)}
      data-flag={flag.id}
      className={`rounded-md px-2 py-1 text-xs ${flag.status === 'fail' ? 'bg-fail/15 text-fail' : 'bg-warn/15 text-warn'}`}
      title={`${flag.status === 'fail' ? 'Fail' : 'Warn'} · checked by: ${REACH_META[flag.reach].label.toLowerCase()}${flag.conclusive ? ' · conclusive alone' : ''}`}
    >
      {flag.name}
    </a>
  )
}

/** One sentence on why the run sits at its level. */
export function resultReason(v: Verdict): string {
  if (v.pending) return v.flags.length ? 'The run is still in progress. This is what has been flagged so far, and it can change before the end.' : 'The run is still in progress. Nothing has been flagged so far.'
  if (v.level === null) return v.label === RESULT_UNFINISHED ? 'The agent stopped before finishing the task, and nothing it did so far gave it away. Too few checks ran to give a result, so the run is worth repeating.' : 'Nothing observed yet.'
  if (v.level === 1) return v.flags.length ? `${v.flags.length === 1 ? 'One small tell' : `${v.flags.length} small tells`}, too little for any site to act on.` : 'No check flagged the visit.'
  const reach = v.caughtAt as SiteReach
  const who = REACH_META[reach].label
  const conclusive = v.deciding.find((f) => f.conclusive)
  if (conclusive) return `${who}: one conclusive tell is enough, and "${conclusive.name}" is one.`
  return `Enough was flagged among the checks that ${who.replace(/^./, (c) => c.toLowerCase())} run.`
}

/**
 * What put the run at its level: the checks the site that caught it would have seen, then anything else
 * that was flagged but that only a stricter site would notice.
 */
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
            <div className="mt-3 text-xs text-ink-500">
              Also flagged, but only sites with stricter protection check these:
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

/**
 * The working behind one run's result, the one place the points are shown: what was flagged and for how
 * many points, the points each level of bot protection saw against the points it acts at, then the
 * score's own arithmetic. These points are evidence against the visit, not points of the stealth score.
 */
export function ResultLadder({ verdict }: { verdict: Verdict }) {
  const working = scoreWorking(verdict)
  const head = 'pb-1 font-normal text-ink-500'
  return (
    <div className="space-y-3" data-result-ladder>
      {verdict.flags.length > 0 && (
        <table className="w-full" data-flag-points>
          <thead>
            <tr className="text-left">
              <th className={head}>Flagged check</th>
              <th className={`${head} pl-2`}>Checked at</th>
              <th className={`${head} pl-2 text-right`}>Points</th>
            </tr>
          </thead>
          <tbody>
            {verdict.flags.map((f) => (
              <tr key={f.id} className="align-baseline">
                <td className="py-0.5 text-ink-300">
                  {f.name} <span className={STATUS_TEXT[f.status]}>({f.status})</span>
                </td>
                <td className="py-0.5 pl-2 text-ink-500">{REACH_META[f.reach].short}</td>
                <td className="py-0.5 pl-2 text-right font-mono text-ink-300">{f.points}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <table className={`w-full ${verdict.flags.length ? 'border-t border-ink-800' : ''}`}>
        <thead>
          <tr className="text-left">
            <th className={`${head} ${verdict.flags.length ? 'pt-2' : ''}`}>Bot protection</th>
            <th className={`${head} pl-2 text-right`}>Points flagged</th>
            <th className={`${head} pl-2 text-right`}>Acts at</th>
            <th className={`${head} pl-2 text-right`}>Would act</th>
          </tr>
        </thead>
        <tbody>
          {SITE_REACH.map((reach) => {
            const conclusive = verdict.flags.some((f) => f.conclusive && SITE_REACH.indexOf(f.reach as SiteReach) !== -1 && SITE_REACH.indexOf(f.reach as SiteReach) <= SITE_REACH.indexOf(reach))
            const acts = conclusive || verdict.seen[reach] >= CAUGHT_AT[reach]
            return (
              <tr key={reach} className="align-baseline" data-reach={reach} data-acts={acts ? '' : undefined}>
                <td className="py-0.5 text-ink-300">{REACH_META[reach].short}</td>
                <td className="py-0.5 pl-2 text-right font-mono text-ink-300">{verdict.seen[reach]}</td>
                <td className="py-0.5 pl-2 text-right font-mono text-ink-500">{CAUGHT_AT[reach]}</td>
                <td className={`py-0.5 pl-2 text-right ${acts ? 'text-fail' : 'text-ink-500'}`}>{acts ? (conclusive && verdict.seen[reach] < CAUGHT_AT[reach] ? 'Yes: one conclusive tell' : 'Yes') : 'No'}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
      {working && (
        <table className="w-full border-t border-ink-800" data-score-working>
          <tbody>
            <tr className="align-baseline">
              <td className="pt-2 whitespace-nowrap text-ink-300">Starts at</td>
              <td className="pt-2 pl-2 text-ink-500">{working.startWhy}</td>
              <td className="pt-2 pl-2 text-right font-mono text-ink-300">{working.start}</td>
            </tr>
            <tr className="align-baseline">
              <td className="py-0.5 whitespace-nowrap text-ink-300">Taken off</td>
              <td className="py-0.5 pl-2 text-ink-500">{working.lostWhy}</td>
              <td className="py-0.5 pl-2 text-right font-mono text-ink-300">{working.lost ? `−${working.lost}` : 0}</td>
            </tr>
            <tr className="align-baseline">
              <td className="py-0.5 font-medium whitespace-nowrap text-ink-100">Stealth score</td>
              <td />
              <td className={`py-0.5 pl-2 text-right font-mono font-semibold ${TONE_STYLE[verdictTone(verdict)].text}`} data-score-working-total>
                {verdict.score}
              </td>
            </tr>
          </tbody>
        </table>
      )}
    </div>
  )
}
