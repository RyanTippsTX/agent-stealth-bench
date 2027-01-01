/**
 * A short note the owner can choose to share. Use check names and numeric results,
 * since request headers, form contents and other raw readings can contain private
 * information or instructions supplied by a visitor.
 */
import { REACH_META, SCORING_VERSION, scoreCoverage, type RunAnalysis } from './signals'
import { COMPLETION_LABEL } from './run-progress'

export function agentSummary(analysis: RunAnalysis): string | null {
  const { verdict: v, progress } = analysis
  if (v.level === null || v.score === null || v.pending || progress.state === 'waiting' || progress.state === 'in_progress') return null

  const out = [
    `Agent Stealth Bench · ${SCORING_VERSION} · ${progress.completionKind ? COMPLETION_LABEL[progress.completionKind] : 'Task ended'}`,
    `${v.label}. ${v.meaning} ${scoreCoverage(v)}`,
    `Experimental Stealth Score ${v.score} of 100. This heuristic describes the benchmark’s flags. It cannot establish who operated the client or predict how a website will respond.`,
  ]

  if (v.flags.length) {
    const lines = v.flags.map((f) => `- ${f.name} — ${f.status}, ${f.points} point${f.points === 1 ? '' : 's'}, starting in ${REACH_META[f.reach].short}`)
    out.push(['Scored warnings and failures', ...lines].join('\n'))
  } else {
    out.push('No measured check returned a scored warning or failure.')
  }

  const context: string[] = []
  const identity = analysis.signals.find((s) => s.id === 'web_bot_auth' && s.status === 'info')?.evidence
  if (identity?.agent) {
    context.push('The request declared an agent identity. The benchmark did not verify the signature or operator.')
  }
  if (analysis.visits.length > 1) context.push(`The task page was opened ${analysis.visits.length} times. Only one visit was assessed.`)
  if (analysis.signals.some((s) => s.id === 'decoy_word' && s.evidence?.typed === true)) context.push('An entry included the hidden word.')
  if (context.length) out.push(`Unscored observations · ${context.join(' ')}`)
  return out.join('\n\n')
}
