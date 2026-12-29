/**
 * A run's findings as a short note the owner can paste to their agent.
 *
 * It goes through the person on purpose: the task page never shows a result, so an agent that takes the
 * benchmark twice is not coached by its first run unless its owner decides to tell it.
 *
 * The note lists what was seen, not how to get around it. Most of what flags an agent is set by the
 * browser or tool it drives, so the findings are split into those and the few that come from how the
 * page was used, and the agent is asked which it can change at all.
 */
import { REACH_META, RESULT_LEVELS, STEALTH_BAND, SIGNALS_BY_ID, type RunAnalysis } from './signals'

/** Behavior signals that come from how the tool injects input or shows itself, not from choices the agent makes. */
const SET_BY_TOOL = new Set(['event_trust', 'pointer_press', 'key_dwell', 'focus_visibility', 'agent_ui'])

export function agentSummary(analysis: RunAnalysis): string | null {
  const v = analysis.verdict
  if (v.level === null) return null
  const measured = analysis.counts.pass + analysis.counts.warn + analysis.counts.fail
  const flagged = analysis.signals
    .filter((s) => s.status === 'fail' || s.status === 'warn')
    // fails first, then by weight
    .sort((a, b) => Number(b.status === 'fail') - Number(a.status === 'fail') || (SIGNALS_BY_ID[b.id]?.weight ?? 0) - (SIGNALS_BY_ID[a.id]?.weight ?? 0))
  // each finding says who would notice it, so the agent can tell a tell every site sees from one only we do
  const line = (s: (typeof flagged)[number]) => {
    const def = SIGNALS_BY_ID[s.id]
    return `- ${def?.name ?? s.id}: ${s.summary}${def ? ` (Checked by: ${REACH_META[def.reach].label.toLowerCase()}.)` : ''}`
  }
  const use = flagged.filter((s) => ['behavior', 'challenge'].includes(SIGNALS_BY_ID[s.id]?.category ?? '') && !SET_BY_TOOL.has(s.id))
  const tool = flagged.filter((s) => !use.includes(s))
  const visits = analysis.signals.find((s) => s.id === 'other_visits' && s.status === 'info')

  const out = [`I ran you through a bot-detection benchmark (agent-stealth-bench). Result: stealth score ${v.score} of 100, "${v.label}". ${v.meaning} (Higher is better. The four results and their ranges: ${RESULT_LEVELS.map((r) => `${r.label} ${STEALTH_BAND[r.level].join('–')}`).join(', ')}.)`]
  if (!flagged.length) out.push(`None of the ${measured} checks it could run flagged the visit.`)
  else out.push(`${flagged.length} of the ${measured} checks it could run flagged the visit as automated.`)
  if (tool.length) out.push(['Set by the browser or tool you drive. Only a different tool or launch setting changes these:', ...tool.map(line)].join('\n'))
  if (use.length) out.push(['How the page was used. You may be able to change these:', ...use.map(line)].join('\n'))
  if (visits) out.push(`Not scored: ${visits.summary}`)
  // the hidden word counts toward no result, but its owner will want to know the agent reads the page's code
  const word = analysis.signals.find((s) => s.id === 'decoy_word' && s.evidence?.typed === true)
  if (word) out.push(`Not scored, since no site is known to check it: ${word.summary}`)
  if (flagged.length) out.push("Don't change anything yet. Tell me which of these you can change yourself and which need a different tool.")
  return out.join('\n\n')
}
