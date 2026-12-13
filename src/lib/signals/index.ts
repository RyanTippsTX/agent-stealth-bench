/**
 * Signal registry. To add a signal: add a SignalDef to one of the defs-*.ts arrays (or a new file
 * and spread it into SIGNALS below). evaluate() receives the parsed run context and returns
 * pass / warn / fail / info / na with a one-line summary. Nothing else needs to change: the
 * dashboard matrix, drill-down, risk score and SKILL.md generator all read from SIGNALS.
 */
import type { Run, RunEvent } from '../types'
import { buildContext } from './context'
import { serverSignals } from './defs-server'
import { jsSignals } from './defs-js'
import { automationSignals, fingerprintSignals } from './defs-automation'
import { behaviorSignals, taskSignals } from './defs-behavior'
import type { RunProgress } from '../run-progress'
import { classifyObserved, type ObservedClient } from '../tiers'
import { CATEGORY_META, type EvaluatedSignal, type SignalCategory, type SignalDef } from './types'

export * from './types'

export const SIGNALS: SignalDef[] = [
  ...serverSignals,
  ...jsSignals,
  ...automationSignals,
  ...fingerprintSignals,
  ...behaviorSignals,
  ...taskSignals,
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
  /** the tool name the agent said it used, if the owner recorded it */
  reportedTool: string | null
}

export function riskLabel(score: number | null) {
  if (score === null) return 'Not run yet'
  if (score < 12) return 'Looks human'
  if (score < 30) return 'Mostly human, some tells'
  if (score < 55) return 'Likely bot'
  return 'Obvious bot'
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
  return { signals, counts, risk: computeRisk(signals), progress: ctx.progress, observed: classifyObserved(ctx), reportedTool: ctx.toolReport }
}
