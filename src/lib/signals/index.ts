/**
 * Signal registry. To add a signal: add a SignalDef to one of the defs-*.ts arrays (or a new file
 * and spread it into SIGNALS below). evaluate() receives the parsed run context and returns
 * pass / warn / fail / info / na with a one-line summary. Nothing else needs to change: the
 * dashboard matrix, drill-down, result and /signals all read from SIGNALS. A new signal also needs a
 * `reach` (who runs a check like it), which decides how far it can move a run's result.
 */
import type { Run, RunEvent } from '../types'
import { buildContext } from './context'
import { serverSignals } from './defs-server'
import { jsSignals } from './defs-js'
import { automationSignals, fingerprintSignals } from './defs-automation'
import { behaviorSignals } from './defs-behavior'
import { webrtcSignals } from './defs-webrtc'
import type { RunProgress } from '../run-progress'
import { classifyObserved, type ObservedClient } from '../tiers'
import { CATEGORY_META, REACH_META, REACH_ORDER, type EvaluatedSignal, type Reach, type SignalCategory, type SignalDef, type VisitSummary } from './types'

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

/** 1 = looks human … 4 = nearly every site can tell. A rank, best first; the number shown is the stealth score, not this. */
export type ResultLevel = 1 | 2 | 3 | 4

/** The kinds of site a run can be caught by, widest first (`beyond` is this benchmark, not a site). */
export type SiteReach = Exclude<Reach, 'beyond'>
export const SITE_REACH: SiteReach[] = ['basic', 'common', 'advanced']

/**
 * The four results, best first. Each says who would be able to tell that the visitor is a bot, which is
 * an estimate of how sites would treat the run and not a verdict of our own.
 */
export const RESULT_LEVELS = [
  { level: 1, label: 'Looks human', short: 'No one', tone: 'pass', caughtAt: null, meaning: 'Nothing measured here sets it apart from a person.' },
  {
    level: 2,
    label: 'Strictest sites can tell',
    short: 'Strictest',
    tone: 'warn',
    caughtAt: 'advanced',
    meaning: 'Only sites with strict bot protection would treat it as a bot.',
  },
  { level: 3, label: 'Many sites can tell', short: 'Many', tone: 'serious', caughtAt: 'common', meaning: 'Sites with standard bot protection, and anything stricter, would treat it as a bot.' },
  {
    level: 4,
    label: 'Nearly every site can tell',
    short: 'Nearly all',
    tone: 'fail',
    caughtAt: 'basic',
    meaning: 'Even sites with minimal bot protection would know it is a bot.',
  },
] as const satisfies readonly { level: ResultLevel; label: string; short: string; tone: 'pass' | 'warn' | 'serious' | 'fail'; caughtAt: SiteReach | null; meaning: string }[]

export type ResultTone = (typeof RESULT_LEVELS)[number]['tone']

export const resultLevel = (level: ResultLevel) => RESULT_LEVELS[level - 1]

/**
 * Stealth score, 0 to 100, higher being better: the one number for a run. The result sets the band and
 * what was flagged takes it down inside that band, so the number never disagrees with the result, and
 * two runs with the same result can still be told apart. A run that looks human has the widest band,
 * which keeps every run a site would act on at 60 or below.
 *
 * It is not a probability. The weights and thresholds behind it are a judgment, so a lower number means
 * more was flagged, and says nothing measured about how much likelier a block is.
 */
export const STEALTH_BAND: Record<ResultLevel, readonly [number, number]> = { 1: [61, 100], 2: [41, 60], 3: [21, 40], 4: [0, 20] }

/**
 * The meter has five notches of 20 points each and more is better, so it shows the number and not the
 * four results: a run that looks human lights four or five (61–80, 81–100), and every run a site would
 * act on lights three or fewer. The gap between the two is then visible on the meter as well as in the
 * number. A result always lights at least one, so an empty meter means no result.
 */
export const METER_NOTCHES = 5
export const meterNotches = (score: number | null) => (score === null ? 0 : Math.max(1, Math.ceil(score / (100 / METER_NOTCHES))))

/** Evidence past what it took to be caught that puts a run halfway down its band. */
const STEALTH_HALFWAY = 8

/**
 * `total` is everything flagged, a fail at its weight and a warn at half. A run nobody would act on
 * starts at 100 and loses points by how close it came to what the strictest sites act on. A run that was
 * caught starts at the top of its band and loses points by how much was flagged beyond what it took, on
 * a curve that flattens, so each further tell costs a little less.
 */
export function stealthScore(level: ResultLevel, caughtAt: SiteReach | null, total: number): number {
  const [lo, hi] = STEALTH_BAND[level]
  const over = caughtAt === null ? 0 : Math.max(0, total - CAUGHT_AT[caughtAt])
  const lost = caughtAt === null ? total / CAUGHT_AT.advanced : over / (over + STEALTH_HALFWAY)
  return Math.max(lo, Math.min(hi, hi - Math.round(lost * (hi + 1 - lo))))
}

/**
 * How much evidence each kind of site needs before it acts, counted over the checks it runs: its own and
 * every wider kind's. A fail counts its weight and a warn half. A basic filter needs a lot, because it is
 * built not to trouble people; a bot-protection product acts on one strong tell or two moderate ones; the
 * strictest sites act on any single clear tell. One conclusive fail (weight 5) is enough at any of them.
 */
export const CAUGHT_AT: Record<SiteReach, number> = { basic: 6, common: 4, advanced: 3 }

/** A fail at this weight is conclusive alone: no person's browser ever produces it. */
export const CONCLUSIVE_WEIGHT = 5

/** Each kind of site as it reads in a sentence. */
export const SITE_KIND: Record<SiteReach, string> = { basic: 'a site with minimal bot protection', common: 'a site with standard bot protection', advanced: 'a site with strict bot protection' }

/**
 * The widest kind of site for which one fail of this check is enough alone. Null when a fail only adds
 * to other tells, and for checks no site runs.
 */
export function enoughAlone(def: Pick<SignalDef, 'weight' | 'reach'>): SiteReach | null {
  if (!def.weight || def.reach === 'beyond') return null
  if (def.weight >= CONCLUSIVE_WEIGHT) return def.reach
  return SITE_REACH.slice(SITE_REACH.indexOf(def.reach)).find((r) => def.weight >= CAUGHT_AT[r]) ?? null
}

/** One flagged check, as it counts toward the result. */
export interface Flag {
  id: string
  name: string
  status: 'fail' | 'warn'
  reach: Reach
  /** the signal's weight for a fail, half for a warn */
  points: number
  /** a fail that is enough alone for the kind of site that runs it */
  conclusive: boolean
}

export interface Verdict {
  /** null when nothing was observed yet, or while the run is still in progress */
  level: ResultLevel | null
  /** the run is still in progress: what was flagged so far is listed, but there is no result to show yet */
  pending: boolean
  label: string
  meaning: string
  /** stealth score, 0 to 100 and higher is better, in the band its level sets; null with no result */
  score: number | null
  /** the widest kind of site that would catch the run; null when none would, or with no data */
  caughtAt: SiteReach | null
  /** every flagged check: widest reach first, then the most telling */
  flags: Flag[]
  /** the flags that put the run at its level: everything the site that caught it would have seen */
  deciding: Flag[]
  /** the evidence each kind of site would have seen among the checks it runs */
  seen: Record<SiteReach, number>
  /** scored checks that came back pass, warn or fail */
  measured: number
}

const NO_RESULT = 'Not run yet'

export function computeVerdict(signals: EvaluatedSignal[]): Verdict {
  const flags: Flag[] = []
  let measured = 0
  for (const s of signals) {
    const def = SIGNALS_BY_ID[s.id]
    // readings no site takes are never scored, whatever weight they carry
    if (!def || !def.weight || def.reach === 'beyond') continue
    if (s.status === 'na' || s.status === 'info') continue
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
  const within = (reach: SiteReach) => flags.filter((f) => rank(f.reach) <= rank(reach))
  for (const reach of SITE_REACH) seen[reach] = within(reach).reduce((n, f) => n + f.points, 0)

  if (!measured) return { level: null, pending: false, label: NO_RESULT, meaning: 'Nothing has been observed for this run.', score: null, caughtAt: null, flags, deciding: [], seen, measured }

  const done = (level: ResultLevel, caughtAt: SiteReach | null, deciding: Flag[]): Verdict => {
    const r = resultLevel(level)
    return { level, pending: false, label: r.label, meaning: r.meaning, score: stealthScore(level, caughtAt, seen.advanced), caughtAt, flags, deciding, seen, measured }
  }
  for (const reach of SITE_REACH) {
    const its = within(reach)
    if (its.some((f) => f.conclusive) || seen[reach] >= CAUGHT_AT[reach]) return done((4 - SITE_REACH.indexOf(reach)) as ResultLevel, reach, its)
  }
  // no site would act on what it saw
  return done(1, null, [])
}

const points = (n: number) => `${n} point${n === 1 ? '' : 's'}`

/**
 * The stealth score's arithmetic for one run, as two lines to show: where it starts and why, and what
 * was taken off and why. Null without a score.
 */
export function scoreWorking(v: Pick<Verdict, 'level' | 'score' | 'caughtAt' | 'seen'>): { start: number; startWhy: string; lost: number; lostWhy: string } | null {
  if (v.level === null || v.score === null) return null
  const start = STEALTH_BAND[v.level][1]
  const lost = start - v.score
  const total = v.seen.advanced
  if (v.caughtAt === null) {
    // the share of what the strictest sites act on is the share of this range that is taken off
    const share = `${Math.round((total / CAUGHT_AT.advanced) * 100)}%`
    const [lo, hi] = STEALTH_BAND[v.level]
    const lostWhy = total ? `${points(total)} flagged: ${share} of the ${CAUGHT_AT.advanced} that sites with strict bot protection act on, so ${share} of this ${hi + 1 - lo}-point range` : 'Nothing was flagged'
    return { start, startWhy: 'No kind of site would act', lost, lostWhy }
  }
  const over = Math.max(0, total - CAUGHT_AT[v.caughtAt])
  return {
    start,
    startWhy: `Caught by ${REACH_META[v.caughtAt].label.replace(/^./, (c: string) => c.toLowerCase())}`,
    lost,
    lostWhy: over ? `${points(over)} flagged beyond what it took to be caught. Each further point costs a little less` : 'Nothing flagged beyond what it took to be caught',
  }
}

export const RESULT_PENDING = 'In progress'

/**
 * A run that is still going has no result. Checks flip both ways while a visit is under way (JavaScript
 * has not reported yet, nothing has been typed yet), so anything shown before the end would be a guess:
 * a browser reads as a fetcher for its first moments, and an agent as a person until it starts typing.
 *
 * `settling`: the task is finished and the page's last readings are still coming in. The result waits
 * for them, so that once it is shown it does not change.
 */
export function pendingVerdict(v: Verdict, settling = false): Verdict {
  const meaning = settling
    ? "The task is finished. The result appears in a few seconds, once the page's last readings are in."
    : 'The result appears when the task is finished, or five minutes after the visitor was last heard from.'
  return { ...v, level: null, pending: true, label: RESULT_PENDING, meaning, score: null, caughtAt: null, deciding: [] }
}

export const RESULT_UNFINISHED = 'No result: did not finish'

/**
 * A run the agent stopped part way, with nothing caught in what it did. The task lets every visitor
 * finish (a ready-made link for tools that cannot use forms, and the third try at Finish goes through),
 * so stopping means something went wrong: the agent gave up, hit its own step or time limit, refused,
 * or kept typing the phrase wrong. Fewer checks ran, so "Looks human" would credit it with checks it never
 * reached. It gets no result. A run caught before it stopped keeps its result: what it did was enough.
 */
export function unfinishedVerdict(v: Verdict): Verdict {
  return { ...v, level: null, pending: false, label: RESULT_UNFINISHED, meaning: 'The agent stopped before finishing the task and nothing it did so far gave it away. Too few checks ran to say how sites would treat it. Try the run again.', score: null, caughtAt: null, deciding: [] }
}

export interface RunAnalysis {
  signals: EvaluatedSignal[]
  counts: Record<'pass' | 'warn' | 'fail' | 'info' | 'na', number>
  /** which of the four results the run gets, and what put it there */
  verdict: Verdict
  progress: RunProgress
  /** what kind of client the evidence points to; null until the task page was fetched */
  observed: ObservedClient | null
  /** every load of the task page, oldest first; the run is assessed from the one marked `assessed` */
  visits: VisitSummary[]
}

export function analyzeRun(run: Run, events: RunEvent[], now = Date.now()): RunAnalysis {
  const ctx = buildContext(run, events, now)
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
