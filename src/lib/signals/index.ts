/**
 * The registry supplies the same checks to the dashboard, run details and /signals.
 * A check's reach selects the first rule set that includes it. Weight zero is for context only.
 */
import type { Run, RunEvent } from '../types'
import { STALE_AFTER_MS, type RunProgress } from '../run-progress'
import { classifyObserved, type ObservedClient } from '../tiers'
import { buildContext } from './context'
import { serverSignals } from './defs-server'
import { jsSignals } from './defs-js'
import { automationSignals, fingerprintSignals } from './defs-automation'
import { behaviorSignals } from './defs-behavior'
import { webrtcSignals } from './defs-webrtc'
import {
  CATEGORY_META,
  REACH_META,
  REACH_ORDER,
  type EvaluatedSignal,
  type Reach,
  type SignalCategory,
  type SignalContext,
  type SignalDef,
  type VisitSummary,
} from './types'

export * from './types'

export const SIGNALS: SignalDef[] = [
  ...serverSignals,
  ...jsSignals,
  ...automationSignals,
  ...webrtcSignals,
  ...fingerprintSignals,
  ...behaviorSignals,
]

export const SIGNALS_BY_ID = Object.fromEntries(SIGNALS.map((s) => [s.id, s])) as Record<string, SignalDef>

export const CATEGORY_ORDER: SignalCategory[] = [
  'identity',
  'network',
  'javascript',
  'automation',
  'consistency',
  'behavior',
  'challenge',
  'fingerprint',
]

export const SIGNALS_BY_CATEGORY = CATEGORY_ORDER.map((c) => ({
  category: c,
  ...CATEGORY_META[c],
  signals: SIGNALS.filter((s) => s.category === c),
}))

/** Version of the rules applied at read time, including to older visits. */
export const SCORING_VERSION = 'v2'

/** Legacy API names refer to our three nested rule sets throughout. */
export type SiteReach = Exclude<Reach, 'beyond'>
export const SITE_REACH: SiteReach[] = REACH_ORDER.filter((r) => r !== 'beyond')
export const SITE_KIND: Record<SiteReach, string> = {
  basic: `the ${REACH_META.basic.label}`,
  common: `the ${REACH_META.common.label}`,
  advanced: `the ${REACH_META.advanced.label}`,
}

type Check = Pick<SignalDef, 'weight' | 'reach'>

export function isScoredCheck(def: Check): def is Check & { reach: SiteReach } {
  return def.weight > 0 && def.reach !== 'beyond'
}

export const SCORED_SIGNAL_COUNT = SIGNALS.filter(isScoredCheck).length

/** A set triggers at its point threshold or on a single failure with weight 5. */
export const CAUGHT_AT: Record<SiteReach, number> = { basic: 6, common: 4, advanced: 3 }
export const CONCLUSIVE_WEIGHT = 5

/** First set a single failure would trigger. A check can fall short in its own set. */
export function enoughAlone(def: Check): SiteReach | null {
  if (!isScoredCheck(def)) return null
  if (def.weight >= CONCLUSIVE_WEIGHT) return def.reach
  return SITE_REACH.slice(SITE_REACH.indexOf(def.reach)).find((r) => def.weight >= CAUGHT_AT[r]) ?? null
}

/** Level is one plus the number of triggered rule sets. */
export type ResultLevel = 1 | 2 | 3 | 4

export const RESULT_LEVELS = [
  {
    level: 1,
    label: 'No rule sets triggered',
    short: '0 of 3',
    tone: 'pass',
    caughtAt: null,
    meaning: 'The measured checks stayed below all three thresholds.',
  },
  {
    level: 2,
    label: '1 rule set triggered',
    short: '1 of 3',
    tone: 'warn',
    caughtAt: 'advanced',
    meaning: 'Only the Full set triggered. It includes every scored check.',
  },
  {
    level: 3,
    label: '2 rule sets triggered',
    short: '2 of 3',
    tone: 'serious',
    caughtAt: 'common',
    meaning: 'Extended and Full triggered. Core stayed below its threshold.',
  },
  {
    level: 4,
    label: '3 rule sets triggered',
    short: '3 of 3',
    tone: 'fail',
    caughtAt: 'basic',
    meaning: 'Core triggered, so Extended and Full did too.',
  },
] as const satisfies readonly {
  level: ResultLevel
  label: string
  short: string
  tone: 'pass' | 'warn' | 'serious' | 'fail'
  caughtAt: SiteReach | null
  meaning: string
}[]

export type ResultTone = (typeof RESULT_LEVELS)[number]['tone']

export const resultLevel = (level: ResultLevel) => RESULT_LEVELS[level - 1]

/** The experimental score stays within the band selected by the rule sets. */
export const STEALTH_BAND: Record<ResultLevel, readonly [number, number]> = {
  1: [61, 100],
  2: [41, 60],
  3: [21, 40],
  4: [0, 20],
}

export const METER_NOTCHES = 5
export const meterNotches = (score: number | null) => (score === null ? 0 : Math.max(1, Math.ceil(score / (100 / METER_NOTCHES))))

/** Model choices, shared with the published method. */
export const UNTRIGGERED_FACTOR = 2
export const STEALTH_HALFWAY = 8

/**
 * Below all thresholds a small flag has a modest cost, increasing as points accumulate.
 * In other bands the deduction uses all points over the first triggered set's threshold.
 * At eight extra points the deduction is half the size of the band, before rounding.
 */
export function stealthScore(level: ResultLevel, caughtAt: SiteReach | null, total: number): number {
  const [lo, hi] = STEALTH_BAND[level]
  const over = caughtAt === null ? 0 : Math.max(0, total - CAUGHT_AT[caughtAt])
  const deduction = caughtAt === null ? UNTRIGGERED_FACTOR * total ** 2 : ((hi + 1 - lo) * over) / (over + STEALTH_HALFWAY)
  return Math.max(lo, hi - Math.round(deduction))
}

export interface Flag {
  id: string
  name: string
  status: 'fail' | 'warn'
  reach: Reach
  /** Full weight for a failure, half for a warning. */
  points: number
  /** A weight-5 failure triggers any rule set that includes it. */
  conclusive: boolean
}

export interface Verdict {
  /** Null until there is a final result. */
  level: ResultLevel | null
  /** An active task can show observations, but no result or score. */
  pending: boolean
  label: string
  meaning: string
  score: number | null
  /** First rule set triggered, if any. */
  caughtAt: SiteReach | null
  /** All scored warnings and failures, ordered by set and then by points. */
  flags: Flag[]
  /** Flags included in the first set triggered. */
  deciding: Flag[]
  /** Cumulative point totals. Full includes every scored flag exactly once. */
  seen: Record<SiteReach, number>
  /** Scored checks with a pass, warning or failure. */
  measured: number
}

export function scoreCoverage({ measured }: Pick<Verdict, 'measured'>): string {
  const missing = SCORED_SIGNAL_COUNT - measured
  const coverage = `Measured ${measured} of ${SCORED_SIGNAL_COUNT} scored checks.`
  return missing ? `${coverage} ${missing} ${missing === 1 ? 'was' : 'were'} missing, inapplicable or informational.` : coverage
}

export function computeVerdict(signals: EvaluatedSignal[]): Verdict {
  const flags: Flag[] = []
  let measured = 0
  for (const s of signals) {
    const def = SIGNALS_BY_ID[s.id]
    if (!def || !isScoredCheck(def) || s.status === 'na' || s.status === 'info') continue
    measured++
    if (s.status === 'pass') continue
    flags.push({
      id: s.id,
      name: def.name,
      status: s.status,
      reach: def.reach,
      points: s.status === 'fail' ? def.weight : def.weight / 2,
      conclusive: s.status === 'fail' && def.weight >= CONCLUSIVE_WEIGHT,
    })
  }
  const rank = (r: Reach) => REACH_ORDER.indexOf(r)
  flags.sort((a, b) => rank(a.reach) - rank(b.reach) || b.points - a.points)

  const seen = { basic: 0, common: 0, advanced: 0 }
  let caughtAt: SiteReach | null = null
  let deciding: Flag[] = []
  for (const reach of SITE_REACH) {
    const included = flags.filter((f) => rank(f.reach) <= rank(reach))
    seen[reach] = included.reduce((n, f) => n + f.points, 0)
    if (caughtAt === null && (seen[reach] >= CAUGHT_AT[reach] || included.some((f) => f.conclusive))) {
      caughtAt = reach
      deciding = included
    }
  }
  if (!measured) {
    return {
      level: null, pending: false, label: 'No scored readings', meaning: 'No scored check has a pass, warning or failure.',
      score: null, caughtAt, flags, deciding, seen, measured,
    }
  }

  const { level, label, meaning } = RESULT_LEVELS.find((result) => result.caughtAt === caughtAt)!
  const score = stealthScore(level, caughtAt, seen.advanced)
  return { level, pending: false, label, meaning, score, caughtAt, flags, deciding, seen, measured }
}

/** The first triggered set selects the band. The Full point total determines the deduction. */
export function scoreWorking(v: Pick<Verdict, 'level' | 'score' | 'caughtAt' | 'seen'>): { start: number; startWhy: string; lost: number; lostWhy: string } | null {
  if (v.level === null || v.score === null) return null
  const [lo, start] = STEALTH_BAND[v.level]
  const lost = start - v.score
  const total = v.seen.advanced
  if (v.caughtAt === null) {
    const lostWhy = total ? `${UNTRIGGERED_FACTOR} × ${total}², rounded to the nearest integer.` : 'No scored warnings or failures.'
    return { start, startWhy: resultLevel(v.level).label, lost, lostWhy }
  }
  const threshold = CAUGHT_AT[v.caughtAt]
  const extra = Math.max(0, total - threshold)
  return {
    start,
    startWhy: `${REACH_META[v.caughtAt].short} was the first set triggered.`,
    lost,
    lostWhy: extra
      ? `${total} total − ${threshold} = ${extra} extra. Round ${start + 1 - lo} × ${extra} ÷ (${extra} + ${STEALTH_HALFWAY}) and cap at ${start - lo}.`
      : `${total} total points, none above the threshold of ${threshold}.`,
  }
}

export const RESULT_PENDING = 'In progress'

/** Keep provisional readings visible while the task is active or the last reports are arriving. */
export function pendingVerdict(v: Verdict, settling = false): Verdict {
  const meaning = settling
    ? 'Task submitted. The benchmark is waiting for the last readings.'
    : `Results appear after submission or ${STALE_AFTER_MS / 60000} minutes without activity. A timed-out run only gets a score if a rule set triggered.`
  return { ...v, level: null, pending: true, label: RESULT_PENDING, meaning, score: null, caughtAt: null, deciding: [] }
}

export const RESULT_UNFINISHED = 'No result: did not finish'

/** A timeout below all thresholds provides too little evidence for a final score. */
export function unfinishedVerdict(v: Verdict): Verdict {
  const meaning = 'The task timed out before submission. No rule set triggered on the available readings, so this run has no score.'
  return { ...v, level: null, pending: false, label: RESULT_UNFINISHED, meaning, score: null, caughtAt: null, deciding: [] }
}

export interface RunAnalysis {
  signals: EvaluatedSignal[]
  counts: Record<'pass' | 'warn' | 'fail' | 'info' | 'na', number>
  verdict: Verdict
  progress: RunProgress
  /** A description of the observed client, available once the task page has been requested. */
  observed: ObservedClient | null
  /** Every load of the task page, oldest first. The one marked `assessed` supplies the readings. */
  visits: VisitSummary[]
}

export function analyzeRun(run: Run, events: RunEvent[], now = Date.now()): RunAnalysis {
  return analyzeContext(buildContext(run, events, now))
}

/** Reuse the same assessed visit when computing comparisons and scoring a run. */
export function analyzeContext(ctx: SignalContext): RunAnalysis {
  const signals: EvaluatedSignal[] = SIGNALS.map((def) => {
    try {
      const r = def.evaluate(ctx)
      return { id: def.id, ...r }
    } catch (e) {
      return { id: def.id, status: 'na' as const, summary: `Could not evaluate: ${(e as Error).message}` }
    }
  })
  const counts = { pass: 0, warn: 0, fail: 0, info: 0, na: 0 }
  for (const s of signals) counts[s.status]++
  const verdict = computeVerdict(signals)
  const state = ctx.progress.state
  const shown = state === 'in_progress' ? pendingVerdict(verdict, ctx.progress.settling) : state === 'not_completed' && verdict.level === 1 ? unfinishedVerdict(verdict) : verdict
  return { signals, counts, verdict: shown, progress: ctx.progress, observed: classifyObserved(ctx), visits: ctx.visits }
}
