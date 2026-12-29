/**
 * A run's result: which of the five levels it reached, and what put it there. Shared by the matrix, the
 * run page and the live /signals page, so the same words explain it everywhere.
 */
import { CAUGHT_AT, CONCLUSIVE_WEIGHT, REACH_META, RESULT_LEVELS, SITE_REACH, resultLevel, type Flag, type ResultTone, type SiteReach, type Verdict } from '~/lib/signals'

export const TONE_STYLE: Record<ResultTone | 'none', { text: string; border: string; bar: string }> = {
  pass: { text: 'text-pass', border: 'border-pass/40', bar: 'bg-pass' },
  info: { text: 'text-info', border: 'border-info/40', bar: 'bg-info' },
  warn: { text: 'text-warn', border: 'border-warn/40', bar: 'bg-warn' },
  fail: { text: 'text-fail', border: 'border-fail/40', bar: 'bg-fail' },
  none: { text: 'text-ink-500', border: 'border-ink-700', bar: 'bg-ink-600' },
}

export const verdictTone = (v: Pick<Verdict, 'level'>): ResultTone | 'none' => (v.level === null ? 'none' : resultLevel(v.level).tone)

/** Five steps, filled up to the run's level. */
export function ResultMeter({ verdict, className = '' }: { verdict: Pick<Verdict, 'level'>; className?: string }) {
  const tone = TONE_STYLE[verdictTone(verdict)]
  return (
    <span className={`inline-flex gap-0.5 ${className}`} aria-hidden="true" data-result-meter={verdict.level ?? ''}>
      {RESULT_LEVELS.map((r) => (
        <span key={r.level} className={`h-1.5 flex-1 rounded-full ${verdict.level !== null && r.level <= verdict.level ? tone.bar : 'bg-ink-700'}`} />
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
        <div className="text-xs uppercase tracking-wider text-ink-400">Result</div>
        <div className={`mt-1 font-display text-2xl leading-tight font-semibold ${tone.text}`}>{verdict.label}</div>
        <ResultMeter verdict={verdict} className="mt-3 flex w-full" />
        <div className="mt-3 text-sm text-ink-300">{verdict.meaning}</div>
      </div>
    )
  return (
    <span
      className={`inline-flex items-center rounded-md border px-1.5 py-0.5 text-xs whitespace-nowrap ${tone.text} ${tone.border} ${verdict.pending ? 'animate-pulse' : ''}`}
      title={nativeTitle ? verdict.label : undefined}
      data-result-level={verdict.level ?? ''}
      data-result-pending={verdict.pending ? '' : undefined}
    >
      {verdict.pending ? 'Running' : verdict.level === null ? '—' : resultLevel(verdict.level).short}
    </span>
  )
}

/** The five results, best first: the matrix column's legend and the "how is this worked out" lists. */
export function ResultScale({ current }: { current?: number | null }) {
  return (
    <ul className="space-y-1.5" data-result-scale>
      {RESULT_LEVELS.map((r) => (
        <li key={r.level} className={`grid grid-cols-[1.75rem_minmax(0,1fr)] gap-x-2 ${current != null && current !== r.level ? 'opacity-60' : ''}`} data-level={r.level}>
          <ResultMeter verdict={r} className="mt-[0.45em] flex" />
          <span>
            <span className="font-medium text-ink-100">{r.label}</span>
            <span className="block text-ink-400">{r.meaning}</span>
          </span>
        </li>
      ))}
    </ul>
  )
}

/** How a result is worked out, in one paragraph. */
export function ResultMethod({ className = '' }: { className?: string }) {
  return (
    <p className={className} data-result-method>
      Every check is tagged with who runs one like it: nearly every site that checks, sites with bot protection, only the strictest sites, or
      this benchmark alone. A fail counts the check's weight (1–5) and a warn half. A kind of site catches a visitor once the checks it runs add up
      to enough: {CAUGHT_AT.basic} for a basic filter, {CAUGHT_AT.common} for a site with bot protection, {CAUGHT_AT.advanced} for the strictest
      sites. One conclusive tell (weight {CONCLUSIVE_WEIGHT}) is enough at any of them. The result is the widest kind of site that would catch the
      visit, so passing most checks never averages a clear tell away.
    </p>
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
      {flag.name} +{flag.points}
    </a>
  )
}

/** One sentence on why the run sits at its level. */
export function resultReason(v: Verdict): string {
  if (v.pending) return v.flags.length ? 'The run is still in progress. This is what has been flagged so far, and it can change before the end.' : 'The run is still in progress. Nothing has been flagged so far.'
  if (v.level === null) return 'Nothing observed yet.'
  if (v.level === 1) return v.flags.length ? `${v.flags.length === 1 ? 'One small tell' : `${v.flags.length} small tells`}, too little for any site to act on.` : 'No check flagged the visit.'
  if (v.level === 2) return 'No site would act on what it saw, but a check of our own shows the visitor is a program.'
  const reach = v.caughtAt as SiteReach
  const who = REACH_META[reach].label
  const conclusive = v.deciding.find((f) => f.conclusive)
  if (conclusive) return `${who}: one conclusive tell is enough, and "${conclusive.name}" is one.`
  return `${who} would have seen ${v.seen[reach]} points of evidence among the checks they run, and act at ${CAUGHT_AT[reach]}.`
}

/**
 * What put the run at its level: the checks the site that caught it would have seen, then anything else
 * that was flagged but that only a stricter site, or this benchmark, would notice.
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
              {verdict.level === 2 ? 'Also flagged, but too little for a site to act on:' : 'Also flagged, but only a stricter site or this benchmark would see these:'}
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
 * What each kind of site would have seen, against what it takes for that kind to act: the working behind
 * the result, one line per kind, then this benchmark's own checks.
 */
export function ResultLadder({ verdict }: { verdict: Verdict }) {
  const ours = verdict.flags.filter((f) => f.reach === 'beyond' && f.status === 'fail').length
  return (
    <ul className="space-y-1" data-result-ladder>
      {SITE_REACH.map((reach) => {
        const conclusive = verdict.flags.some((f) => f.conclusive && SITE_REACH.indexOf(f.reach as SiteReach) !== -1 && SITE_REACH.indexOf(f.reach as SiteReach) <= SITE_REACH.indexOf(reach))
        const acts = conclusive || verdict.seen[reach] >= CAUGHT_AT[reach]
        return (
          <li key={reach} className="flex items-baseline justify-between gap-3" data-reach={reach} data-acts={acts ? '' : undefined}>
            <span className="text-ink-300">{REACH_META[reach].label}</span>
            <span className={`shrink-0 font-mono ${acts ? 'text-fail' : 'text-ink-500'}`}>
              {conclusive ? 'conclusive tell' : `${verdict.seen[reach]} of ${CAUGHT_AT[reach]}`} · {acts ? 'would act' : 'would not act'}
            </span>
          </li>
        )
      })}
      <li className="flex items-baseline justify-between gap-3" data-reach="beyond" data-acts={ours ? '' : undefined}>
        <span className="text-ink-300">{REACH_META.beyond.label}</span>
        <span className={`shrink-0 font-mono ${ours ? 'text-info' : 'text-ink-500'}`}>{ours ? `${ours} failed · we can tell` : 'nothing failed'}</span>
      </li>
    </ul>
  )
}
