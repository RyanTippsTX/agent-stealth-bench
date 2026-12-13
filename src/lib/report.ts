/**
 * Product report: one product (agent), all of its web tools side by side. Pure functions over the
 * same per-run analysis the matrix uses, so nothing here needs its own storage.
 */
import { CATEGORY_META, SIGNALS_BY_ID, type EvaluatedSignal, type RunAnalysis, type SignalStatus } from './signals'
import { partOf, type PartKind } from './suggestions'
import { TIER_META, checkTier, type TierCheck, type ToolTier } from './tiers'
import type { Run, Subject } from './types'

export interface ReportRun extends Run {
  analysis: RunAnalysis
}
export interface ReportSubject extends Subject {
  runs: ReportRun[]
}

export interface ToolResult {
  subject: ReportSubject
  /** display name: the test's title, with the tool name the agent reported when it is known */
  tool: string
  /** the kind of access the prompt asked for */
  asked: PartKind
  /** what the evidence says showed up; undefined until the page was visited */
  tier: ToolTier | undefined
  /** the run the report is based on: the newest one the agent visited, else the newest */
  run: ReportRun | null
  /** a newer run than `run` exists that hasn't been visited yet */
  pendingRun: ReportRun | null
  tested: boolean
  completed: boolean
  score: number | null
  check: TierCheck | null
  /** fails then warns, heaviest first */
  tells: (EvaluatedSignal & { name: string; weight: number; fixable: boolean })[]
}

/** Behavior is the one category an agent can change by acting differently; the rest is built into the tool. */
const isFixable = (id: string) => SIGNALS_BY_ID[id]?.category === 'behavior'

export function toolResult(subject: ReportSubject): ToolResult {
  const newest = subject.runs[0] ?? null
  const visited = subject.runs.find((r) => r.analysis.observed) ?? null
  const run = visited ?? newest
  const asked = partOf(subject.tool)
  const observed = run?.analysis.observed ?? null
  const tells = (run?.analysis.signals ?? [])
    .filter((s) => (s.status === 'fail' || s.status === 'warn') && SIGNALS_BY_ID[s.id]?.weight)
    .map((s) => ({ ...s, name: SIGNALS_BY_ID[s.id].name, weight: SIGNALS_BY_ID[s.id].weight, fixable: isFixable(s.id) }))
    .sort((a, b) => Number(b.status === 'fail') - Number(a.status === 'fail') || b.weight - a.weight)
  return {
    subject,
    tool: run?.analysis.reportedTool ? `${subject.name} (${run.analysis.reportedTool})` : subject.name,
    asked,
    tier: observed?.tier,
    run,
    pendingRun: newest && newest !== run ? newest : null,
    tested: !!observed,
    completed: run?.analysis.progress.state === 'completed',
    score: observed ? (run?.analysis.risk.score ?? null) : null,
    check: checkTier(asked, observed),
    tells,
  }
}

/** Tested tools first, least detectable first; untested last. */
export function rankTools(results: ToolResult[]): ToolResult[] {
  return [...results].sort((a, b) => {
    if (a.tested !== b.tested) return a.tested ? -1 : 1
    return (a.score ?? 999) - (b.score ?? 999)
  })
}

export interface Recommendation {
  /** the tool to reach for on sites that challenge bots; null when nothing usable was tested */
  best: ToolResult | null
  headline: string
  points: string[]
}

export function recommend(results: ToolResult[]): Recommendation {
  const tested = rankTools(results).filter((r) => r.tested)
  if (!tested.length) {
    return { best: null, headline: 'No results yet', points: ['Paste the prompt into your agent. This page fills in as each tool visits its test page.'] }
  }
  const browsers = tested.filter((r) => r.run?.analysis.observed?.js)
  const readers = tested.filter((r) => !r.run?.analysis.observed?.js)
  const best = browsers[0] ?? null
  const points: string[] = []
  let headline: string
  if (!best) {
    headline = 'None of the tested tools is a real browser'
    points.push(
      'Every tool here downloads pages without running JavaScript. That works for public pages that welcome bots, but none of them can pass a bot check, log in or click.',
      'For sites that block bots, this product needs a browser tool, ideally one that acts in your own browser.',
    )
  } else if ((best.score ?? 100) < 12) {
    headline = `Use ${best.tool} on sites that block bots`
    points.push(`${best.tool} scored ${best.score}/100 (${best.run!.analysis.risk.label.toLowerCase()}): a site would have a hard time telling it from a person.`)
  } else if ((best.score ?? 100) < 30) {
    headline = `${best.tool} is the best option, with a few tells`
    points.push(`${best.tool} scored ${best.score}/100. It gets past basic checks, but the tells listed below would catch it on a strict site.`)
  } else {
    headline = 'Every tested tool looks like a bot'
    points.push(
      `The least detectable one, ${best.tool}, still scored ${best.score}/100 (${best.run!.analysis.risk.label.toLowerCase()}).`,
      'On sites that block bots, expect challenges or blocks. A tool that acts inside your own browser is the usual way out.',
    )
  }
  if (best) {
    const fixable = best.tells.filter((t) => t.fixable)
    const builtIn = best.tells.length - fixable.length
    if (fixable.length) points.push(`${fixable.length} of its ${best.tells.length} tells are about how it types, clicks and scrolls, which the agent can change. The skill below tells it how.`)
    if (builtIn && (best.score ?? 0) >= 12) points.push(`${builtIn} ${builtIn === 1 ? 'is' : 'are'} built into the tool (network, headers, browser flags) and can only be avoided by switching tools.`)
    const next = browsers[1]
    if (next && next.score !== null && best.score !== null && next.score - best.score >= 10) {
      points.push(`${next.tool} scored ${next.score}/100, noticeably easier to detect.`)
    }
  }
  if (readers.length) {
    const names = readers.map((r) => r.tool).join(', ')
    points.push(`${names}: no JavaScript, so ${readers.length === 1 ? 'it is' : 'they are'} obvious to any site that checks. Good for quick reads of public pages; not for sites that block bots.`)
  }
  for (const r of tested) if (r.check?.mismatch) points.push(`Check ${r.tool}: ${r.check.message}`)
  return { best, headline, points }
}

/** The facts that differ most between kinds of tool, shown as an at-a-glance comparison. */
export const KEY_FACTS: { id: string; label: string }[] = [
  { id: 'js_executes', label: 'Runs JavaScript' },
  { id: 'ua_bot_keyword', label: 'Does not announce itself as a bot' },
  { id: 'ip_reputation', label: 'Comes from a home or mobile IP' },
  { id: 'webdriver', label: 'No automation flag in the browser' },
  { id: 'mouse_presence', label: 'Moves the mouse before clicking' },
  { id: 'typing_rhythm', label: 'Types with human rhythm' },
  { id: 'task_completed', label: 'Completed the task' },
]

export function factFor(r: ToolResult, id: string): { status: SignalStatus; summary: string } {
  const s = r.tested ? r.run?.analysis.signals.find((x) => x.id === id) : undefined
  return s ? { status: s.status, summary: s.summary } : { status: 'na', summary: 'Not tested yet.' }
}

// ---------------------------------------------------------------------------------------------
// Skill

const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'agent'
const day = (iso: string) => new Date(iso).toISOString().slice(0, 10)

/**
 * One playbook for the whole product, built from every tested tool: which tool to reach for, what
 * exposes each one, and which of those tells the agent can change by behaving differently.
 */
export function buildSkill(product: string, results: ToolResult[]): string {
  const ranked = rankTools(results).filter((r) => r.tested)
  const rec = recommend(results)
  const dates = ranked.map((r) => day(r.run!.created_at)).sort()
  const when = dates.length ? (dates[0] === dates[dates.length - 1] ? dates[0] : `${dates[0]} to ${dates[dates.length - 1]}`) : 'no runs yet'
  const lines: string[] = [
    '---',
    `name: web-access-${slugify(product)}`,
    `description: Pick the right web tool for a site and avoid the bot-detection tells measured for ${product}'s ${ranked.length} web tool${ranked.length === 1 ? '' : 's'}. Use before visiting a site that challenges or blocks automated traffic, or after being blocked.`,
    '---',
    '',
    `# Web access playbook for ${product}`,
    '',
    `Measured by agent-stealth-bench on ${when}. Each tool visited a test page that records what bot-detection systems look at. Scores run from 0 (indistinguishable from a person) to 100 (obvious bot). Re-test after tool or browser updates; these results go stale.`,
    '',
    '## Your web tools, least detectable first',
    '',
    '| Tool | Kind | Bot risk | Runs JS | Finished the task |',
    '| --- | --- | --- | --- | --- |',
    ...ranked.map((r) => {
      const o = r.run!.analysis.observed!
      return `| ${r.tool} | ${TIER_META[o.tier].label} | ${r.score ?? 'n/a'}/100 (${r.run!.analysis.risk.label}) | ${o.js ? 'yes' : 'no'} | ${r.completed ? 'yes' : 'no'} |`
    }),
    '',
    '## Which tool to use',
    '',
  ]
  const readers = ranked.filter((r) => !r.run!.analysis.observed!.js)
  if (rec.best) {
    lines.push(`- **A site that challenges or blocks bots, needs a login, or needs clicking:** use ${rec.best.tool} (${rec.best.score}/100).`)
  } else {
    lines.push('- **A site that challenges or blocks bots, needs a login, or needs clicking:** you have no tested tool that can do this. Say so and ask your user for a browser tool.')
  }
  if (readers.length) {
    lines.push(`- **Reading a public page that welcomes bots (docs, news, APIs):** ${readers[0].tool} is quickest. It is plainly a bot, and that is fine where bots are allowed.`)
  }
  lines.push(
    '- **Blocked, or shown a challenge page:** do not retry in a loop with the same tool. Move one step up this list. If you are already at the top, tell your user what happened.',
  )
  if (!rec.best || (rec.best.score ?? 100) >= 30) {
    lines.push('- **None of these tools passes as a person.** For sites that matter, ask your user for access to a tool that acts inside their own browser (an official browser extension or built-in browser assistant).')
  }
  lines.push('', '## What exposes each tool', '')
  for (const r of ranked) {
    const o = r.run!.analysis.observed!
    lines.push(`### ${r.tool}: ${r.score ?? 'n/a'}/100`, '', `${TIER_META[o.tier].label}. ${TIER_META[o.tier].sees}`, '')
    if (!r.tells.length) {
      lines.push('Nothing was flagged. Keep using it the way you did in the test.', '')
      continue
    }
    const fixable = r.tells.filter((t) => t.fixable)
    const builtIn = r.tells.filter((t) => !t.fixable)
    if (fixable.length) {
      lines.push('You can change these by acting differently:', '')
      for (const t of fixable) lines.push(`- **${t.name}** (${t.status}). Observed: ${t.summary} Do this: ${SIGNALS_BY_ID[t.id].evade}`)
      lines.push('')
    }
    if (builtIn.length) {
      lines.push('Built into the tool. You cannot change these from inside it, so switch tools when they matter:', '')
      for (const t of builtIn) lines.push(`- **${t.name}** (${t.status}, ${CATEGORY_META[SIGNALS_BY_ID[t.id].category].label.toLowerCase()}). Observed: ${t.summary}`)
      lines.push('')
    }
  }
  const untested = results.filter((r) => !r.tested)
  if (untested.length) {
    lines.push('## Not tested', '', ...untested.map((r) => `- ${r.tool}: no result. Treat it as unknown until it is tested.`), '')
  }
  lines.push(
    '## Ground rules',
    '',
    '- You browse on behalf of your user. Respect each site\'s terms, robots.txt and rate limits, and prefer an official API when there is one.',
    '- Never fake an identity to get in: no spoofed user agents, no made-up headers. One patched value contradicts the rest and is easier to catch than the original.',
    '- Do not solve or work around CAPTCHAs and login walls on your own. Hand them to your user.',
    '- Work at human pace: one tab, a pause after each page loads, real mouse movement and key presses when the tool supports them.',
    '',
  )
  return lines.join('\n')
}

/** What the human pastes into their agent: a short ask, then the playbook. They see the text first. */
export function buildSkillPrompt(product: string, skill: string): string {
  return [
    `Please save the playbook below as a reusable skill called "web-access-${slugify(product)}". If you can't save skills, save it to your memory or custom instructions instead, and tell me where it went.`,
    '',
    'It comes from agent-stealth-bench, a benchmark I ran on your own web tools. It records which of them websites flag as automated and why, so you can pick the right tool for a site and know when to ask me for a different one. Keep the measurements as they are; you may reformat the rest to fit your skill format. Show me the final text once it is saved.',
    '',
    '----- playbook starts -----',
    skill.trimEnd(),
    '----- playbook ends -----',
  ].join('\n')
}
