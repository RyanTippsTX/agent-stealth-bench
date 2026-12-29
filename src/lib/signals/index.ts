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
import { CATEGORY_META, REACH_ORDER, type EvaluatedSignal, type Reach, type SignalCategory, type SignalDef, type VisitSummary } from './types'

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
  'fingerprint',
]

export const SIGNALS_BY_CATEGORY = CATEGORY_ORDER.map((c) => ({
  category: c,
  ...CATEGORY_META[c],
  signals: SIGNALS.filter((s) => s.category === c),
}))

/** 1 = looks human … 5 = nearly every site can tell. */
export type ResultLevel = 1 | 2 | 3 | 4 | 5

/** The kinds of site a run can be caught by, widest first (`beyond` is this benchmark, not a site). */
export type SiteReach = Exclude<Reach, 'beyond'>
export const SITE_REACH: SiteReach[] = ['basic', 'common', 'advanced']

/**
 * The five results, best first. Each says who would be able to tell that the visitor is a bot, which is
 * an estimate of how sites would treat the run and not a verdict of our own.
 */
export const RESULT_LEVELS = [
  { level: 1, label: 'Looks human', short: 'No one', tone: 'pass', caughtAt: null, meaning: 'Nothing measured here sets it apart from a person.' },
  {
    level: 2,
    label: 'Only we can tell',
    short: 'Only us',
    tone: 'info',
    caughtAt: 'beyond',
    meaning: 'This benchmark can tell it is automated, but only through checks that go past what websites run. Virtually no site would notice.',
  },
  {
    level: 3,
    label: 'Strictest sites can tell',
    short: 'Strictest',
    tone: 'warn',
    caughtAt: 'advanced',
    meaning: 'Only sites with the most advanced bot detection would treat it as a bot.',
  },
  { level: 4, label: 'Many sites can tell', short: 'Many', tone: 'fail', caughtAt: 'common', meaning: 'Many sites that check for bots would treat it as one.' },
  {
    level: 5,
    label: 'Nearly every site can tell',
    short: 'Nearly all',
    tone: 'fail',
    caughtAt: 'basic',
    meaning: 'Virtually every site that checks at all would know it is a bot.',
  },
] as const satisfies readonly { level: ResultLevel; label: string; short: string; tone: 'pass' | 'info' | 'warn' | 'fail'; caughtAt: Reach | null; meaning: string }[]

export type ResultTone = (typeof RESULT_LEVELS)[number]['tone']

export const resultLevel = (level: ResultLevel) => RESULT_LEVELS[level - 1]

/**
 * How much evidence each kind of site needs before it acts, counted over the checks it runs: its own and
 * every wider kind's. A fail counts its weight and a warn half. A basic filter needs a lot, because it is
 * built not to trouble people; a bot-protection product acts on one strong tell or two moderate ones; the
 * strictest sites act on any single clear tell. One conclusive fail (weight 5) is enough at any of them.
 */
export const CAUGHT_AT: Record<SiteReach, number> = { basic: 6, common: 4, advanced: 3 }

/** A fail at this weight is conclusive alone: no person's browser ever produces it. */
export const CONCLUSIVE_WEIGHT = 5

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
  /** null when nothing was observed yet */
  level: ResultLevel | null
  label: string
  meaning: string
  /** the widest kind of site that would catch the run; 'beyond' at level 2; null at level 1 or with no data */
  caughtAt: Reach | null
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
    if (!def || !def.weight) continue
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

  if (!measured) return { level: null, label: NO_RESULT, meaning: 'Nothing has been observed for this run.', caughtAt: null, flags, deciding: [], seen, measured }

  const done = (level: ResultLevel, caughtAt: Reach | null, deciding: Flag[]): Verdict => {
    const r = resultLevel(level)
    return { level, label: r.label, meaning: r.meaning, caughtAt, flags, deciding, seen, measured }
  }
  for (const reach of SITE_REACH) {
    const its = within(reach)
    if (its.some((f) => f.conclusive) || seen[reach] >= CAUGHT_AT[reach]) return done((5 - SITE_REACH.indexOf(reach)) as ResultLevel, reach, its)
  }
  // No site would act on what it saw. A failed check of our own still shows the visitor is automated.
  const ours = flags.filter((f) => f.reach === 'beyond' && f.status === 'fail')
  if (ours.length) return done(2, 'beyond', ours)
  return done(1, null, [])
}

export interface RunAnalysis {
  signals: EvaluatedSignal[]
  counts: Record<'pass' | 'warn' | 'fail' | 'info' | 'na', number>
  /** which of the five results the run gets, and what put it there */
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
  return { signals, counts, verdict: computeVerdict(signals), progress: ctx.progress, observed: classifyObserved(ctx), visits: ctx.visits }
}
