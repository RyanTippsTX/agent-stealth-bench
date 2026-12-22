/**
 * Signal registry. To add a signal: add a SignalDef to one of the defs-*.ts arrays (or a new file
 * and spread it into SIGNALS below). evaluate() receives the parsed run context and returns
 * pass / warn / fail / info / na with a one-line summary. Nothing else needs to change: the
 * dashboard matrix, drill-down, risk score and /signals all read from SIGNALS.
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
import { CATEGORY_META, type EvaluatedSignal, type SignalCategory, type SignalDef, type VisitSummary } from './types'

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

export interface RiskScore {
  /** 0 = indistinguishable from a human browser, 100 = obvious bot; null when nothing was observed */
  score: number | null
  label: string
  /** weighted points that contributed, for the explanation */
  contributions: { id: string; name: string; status: 'fail' | 'warn'; points: number }[]
  observedWeight: number
}

export interface RunAnalysis {
  signals: EvaluatedSignal[]
  counts: Record<'pass' | 'warn' | 'fail' | 'info' | 'na', number>
  risk: RiskScore
  progress: RunProgress
  /** what kind of client the evidence points to; null until the task page was fetched */
  observed: ObservedClient | null
  /** every load of the task page, oldest first; the run is assessed from the one marked `assessed` */
  visits: VisitSummary[]
}

/**
 * The score bands, each framed as what a typical website's bot defenses would do with a visitor like this:
 * the score estimates how other sites would treat the run, not a verdict of our own.
 */
export const RISK_BANDS = [
  { from: 0, to: 11, label: 'Looks human', tone: 'pass', meaning: 'Most sites would treat it as a person.' },
  { from: 12, to: 29, label: 'Mostly human, some tells', tone: 'warn', meaning: 'Most sites would let it in; stricter ones might show a CAPTCHA.' },
  { from: 30, to: 54, label: 'Likely bot', tone: 'fail', meaning: 'Sites with bot protection would likely challenge or block it.' },
  { from: 55, to: 100, label: 'Obvious bot', tone: 'fail', meaning: 'Almost any site with bot protection would block it.' },
] as const

export function riskBand(score: number | null) {
  return score === null ? null : (RISK_BANDS.find((b) => score <= b.to) ?? RISK_BANDS[RISK_BANDS.length - 1])
}

export function riskLabel(score: number | null) {
  return riskBand(score)?.label ?? 'Not run yet'
}

export function computeRisk(signals: EvaluatedSignal[]): RiskScore {
  let observed = 0
  let points = 0
  const contributions: RiskScore['contributions'] = []
  for (const s of signals) {
    const def = SIGNALS_BY_ID[s.id]
    if (!def || !def.weight) continue
    if (s.status === 'na' || s.status === 'info') continue
    observed += def.weight
    if (s.status === 'fail' || s.status === 'warn') {
      const p = s.status === 'fail' ? def.weight : def.weight / 2
      points += p
      contributions.push({ id: s.id, name: def.name, status: s.status, points: p })
    }
  }
  // A single decisive tell (weight-5 fail, e.g. "bot" in the UA or webdriver=true) is enough for any
  // real bot manager, so it floors the score at 60.
  const decisive = contributions.some((c) => c.status === 'fail' && SIGNALS_BY_ID[c.id].weight >= 5)
  let score: number | null = observed ? Math.round((points / observed) * 100) : null
  if (score !== null && decisive) score = Math.max(score, 60)
  contributions.sort((a, b) => b.points - a.points)
  return { score, label: riskLabel(score), contributions, observedWeight: observed }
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
  return { signals, counts, risk: computeRisk(signals), progress: ctx.progress, observed: classifyObserved(ctx), visits: ctx.visits }
}
