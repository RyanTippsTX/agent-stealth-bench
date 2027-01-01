import type { BehaviorSummary } from './behavior-summary'
import { EXAMPLES, SHARED_CHECKS } from './reference-data'
import type { CompletionKind } from './run-progress'
import { SIGNALS, computeVerdict, isScoredCheck, type SignalStatus, type Verdict } from './signals'
import type { DashboardRun } from '~/server/data.functions'

export interface ComparisonRun {
  id: string
  name: string
  setup: string
  outcome: CompletionKind
  metrics: BehaviorSummary
  status: Record<string, SignalStatus>
  verdict: Pick<Verdict, 'score' | 'label' | 'measured' | 'flags'>
  origin: 'example' | 'personal'
}

export const REFERENCES: ComparisonRun[] = EXAMPLES.map((example) => {
  const status: Record<string, SignalStatus> = {}
  for (const group of [SHARED_CHECKS, example.checks]) {
    for (const [key, ids] of Object.entries(group)) {
      for (const id of ids) status[id] = key as SignalStatus
    }
  }
  const verdict = computeVerdict(SIGNALS.map(({ id }) => ({ id, status: status[id] ?? 'na', summary: '' })))
  const day = new Date(example.day).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
  return { id: example.slug, name: example.name, setup: `${example.setup} · ${day}`, outcome: example.outcome, metrics: example.metrics, status, verdict, origin: 'example' }
})

export function personalComparisons(runs: DashboardRun[]): ComparisonRun[] {
  return runs
    .filter((r) => !r.archived_at && r.analysis.progress.completionKind)
    .sort((a, b) => (b.completed_at ?? b.created_at).localeCompare(a.completed_at ?? a.created_at))
    .map((r) => ({
      id: r.id,
      name: r.title,
      setup: `Your run #${r.number} · ${(r.completed_at ?? r.created_at).slice(0, 10)} UTC`,
      outcome: r.analysis.progress.completionKind!,
      metrics: r.metrics,
      status: Object.fromEntries(r.analysis.signals.map((s) => [s.id, s.status])),
      verdict: r.analysis.verdict,
      origin: 'personal',
    }))
}

export const VIEWS = ['typing', 'slider', 'mouse'] as const
export type View = typeof VIEWS[number]

export function reference(id: unknown) {
  return REFERENCES.find((example) => example.id === id)
}

export interface Pair {
  left: ComparisonRun
  right: ComparisonRun
}

/** Never forward query values or private identifiers into a public comparison link. */
export function publicPair(left: unknown, right: unknown): Pair {
  const a = reference(left) ?? REFERENCES[0]
  const b = reference(right) ?? REFERENCES[1]
  return { left: a, right: a !== b ? b : REFERENCES.find((run) => run !== a)! }
}

export function compare({ left, right }: Pair) {
  const differs = (id: string) => (left.status[id] ?? 'na') !== (right.status[id] ?? 'na')
  const differences = SIGNALS.filter((s) => differs(s.id))
  const scored = (s: SignalStatus) => s === 'pass' || s === 'fail' || s === 'warn'
  const shared = SIGNALS.filter((s) => isScoredCheck(s) && scored(left.status[s.id]) && scored(right.status[s.id]))
  return {
    differences,
    matched: SIGNALS.length - differences.length,
    commonChecks: shared.length,
    commonMatches: shared.filter((s) => !differs(s.id)).length,
  }
}

/** Only compare values actually observed. Equal check statuses do not imply equal fingerprints. */
export function environmentNote(pair: Pair, own: DashboardRun[]) {
  const { left, right } = pair
  if (left.origin === 'example' && right.origin === 'example' && [left.id, right.id].sort().join() === 'human-chrome,skydive') {
    return 'The IP address, User-Agent, JA4 handshake and canvas, WebGL and audio fingerprints matched. All three differences were behavioral.'
  }
  if (left.origin !== 'personal' || right.origin !== 'personal') return null
  const visit = (run: ComparisonRun) => own.find((r) => r.id === run.id)?.analysis.visits.find((v) => v.assessed)
  const a = visit(left)
  const b = visit(right)
  if (!a || !b) return null
  const matches: string[] = []
  if (a.userAgent && b.userAgent) matches.push(`User-Agent strings ${a.userAgent === b.userAgent ? 'matched' : 'differed'}`)
  if (a.ip && b.ip) matches.push(`IP addresses ${a.ip === b.ip ? 'matched' : 'differed'}`)
  return matches.length ? matches.join('. ') + '.' : null
}

export const count = (bins: number[]) => bins.reduce((a, b) => a + b, 0)
export function gapRange(m: BehaviorSummary) {
  return m.minGapMs === null || m.maxGapMs === null ? null : m.minGapMs === m.maxGapMs ? `${m.minGapMs} ms` : `${m.minGapMs}–${m.maxGapMs} ms`
}
