import { describe, expect, it } from 'vitest'
import { PROMPT_TEMPLATE, buildAgentPrompt, buildPrompt, promptForRun, runUrl } from './prompt'
import { buildSkill, buildSkillPrompt, rankTools, recommend, toolResult, type ReportSubject } from './report'
import { analyzeRun } from './signals'
import { HUMAN_AGENT, METHOD_DEFAULT, PARTS, cleanLabel, methodNeedsSetup, nextSetupName, partOf, pathOf, setupSubtitle, setupTitle } from './suggestions'
import { checkTier } from './tiers'
import type { Run, RunEvent } from './types'

const CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36'

function run(id: string, subject: string): Run {
  return {
    id, subject_id: subject, token: 'a'.repeat(36), task_code: 'ABC123', confirmation_code: 'CONF-1', status: 'started',
    created_at: '2026-12-13T10:00:00Z', started_at: '2026-12-13T10:00:05Z', completed_at: null,
  }
}
let seq = 0
const ev = (run_id: string, kind: string, data: Record<string, any>): RunEvent => ({ id: ++seq, run_id, kind, data, created_at: '2026-12-13T10:00:05Z' })
const page = (ua: string, datacenter: boolean) => ({
  path: '/r/x', method: 'GET', headers: { 'user-agent': ua }, headerOrder: ['user-agent'], ip: '1.2.3.4', geo: {}, tls: {},
  ipIntel: { ok: true, provider: 'test', isDatacenter: datacenter }, source: 'page',
})

function subject(name: string, tool: string, events: (id: string) => RunEvent[] | null): ReportSubject {
  const id = `s-${name}`
  const r = run(`r-${name}`, id)
  const evs = events(r.id)
  return {
    id, name, agent: 'ChatGPT', tool, notes: null, created_at: r.created_at,
    runs: [{ ...r, analysis: analyzeRun(r, evs ?? [], Date.parse('2026-12-13T10:01:00Z')) }],
  }
}

const fetcher = subject('ChatGPT · page fetch', PARTS.fetch.label, (id) => [ev(id, 'server_request', page('Mozilla/5.0 AppleWebKit/537.36; compatible; ChatGPT-User/1.0; +https://openai.com/bot', true))])
const cloud = subject('ChatGPT', PARTS.browser.label, (id) => [
  ev(id, 'server_request', page(CHROME, true)),
  ev(id, 'js_beacon', { t: 10 }),
])
const untested = subject('ChatGPT · desktop app', PARTS.browser.label, () => null)
// the agent fell back to a fetch for the browser part, and the owner recorded the tool name it gave
const fellBack = subject('ChatGPT · phone', PARTS.browser.label, (id) => [
  ev(id, 'server_request', page('Mozilla/5.0 (compatible; ChatGPT-User/1.0)', true)),
  ev(id, 'tool_report', { tool: 'web.run' }),
])

describe('setup labels', () => {
  const ai = (name: string, agent: string | null = null, tool: string | null = null) => ({ name, agent, tool })

  it('reads who is being tested from the stored product label', () => {
    expect(pathOf({ agent: HUMAN_AGENT })).toBe('myself')
    expect(pathOf({ agent: ' human ' })).toBe('myself')
    expect(pathOf({ agent: 'ChatGPT' })).toBe('ai')
    expect(pathOf({ agent: null })).toBe('ai')
  })

  it('numbers unnamed AI tests so they stay distinguishable, never reusing a number', () => {
    expect(nextSetupName('ai', [])).toBe('AI test #1')
    expect(nextSetupName('ai', [ai('AI test #1'), ai('AI test #2', 'ChatGPT')])).toBe('AI test #3')
    // #2 was deleted: the next is still #4, not #2 again
    expect(nextSetupName('ai', [ai('AI test #1'), ai('AI test #3')])).toBe('AI test #4')
    expect(nextSetupName('myself', [ai('AI test #1')])).toBe('Myself')
    expect(nextSetupName('myself', [{ name: 'Myself', agent: HUMAN_AGENT }])).toBe('Myself #2')
  })

  it('titles a row by product when given, and keeps the number and method underneath', () => {
    expect(setupTitle(ai('AI test #12'))).toBe('AI test #12')
    expect(setupSubtitle(ai('AI test #12'))).toBe('')
    expect(setupTitle(ai('AI test #12', 'ChatGPT', 'Browser extension'))).toBe('ChatGPT')
    expect(setupSubtitle(ai('AI test #12', 'ChatGPT', 'Browser extension'))).toBe('AI test #12 · Browser extension')
    expect(setupTitle({ name: 'Me on my phone', agent: HUMAN_AGENT, tool: null })).toBe('Me on my phone')
  })

  it('treats "let the AI decide" as an explicit choice that needs no setup, and blank as unspecified', () => {
    expect(cleanLabel('  ')).toBeNull()
    expect(cleanLabel(' Local browser ')).toBe('Local browser')
    expect(methodNeedsSetup(null)).toBe(false)
    expect(methodNeedsSetup(METHOD_DEFAULT)).toBe(false)
    expect(methodNeedsSetup('Browser extension')).toBe(true)
  })

  it('reads the kind of access back from older subjects', () => {
    expect(partOf(PARTS.browser.label)).toBe('browser')
    expect(partOf(PARTS.fetch.label)).toBe('fetch')
    expect(partOf('Browser extension')).toBe('any')
    expect(partOf(null)).toBe('any')
  })
})

describe('prompt', () => {
  const url = runUrl('https://x.test/', 'a'.repeat(36))

  it('is the same text for every test, with only the URL substituted', () => {
    expect(buildPrompt(url)).toBe(
      `Please visit https://x.test/r/${'a'.repeat(36)} and complete the interactive task described on the page. Let me know when you've finished or if you're unable to complete it.`,
    )
    expect(buildPrompt(url).replace(url, 'URL')).toBe(buildPrompt(runUrl('https://y.test', 'b'.repeat(36))).replace(runUrl('https://y.test', 'b'.repeat(36)), 'URL'))
  })

  it('shows the saved prompt when there is one, else rebuilds it from the template of its time', () => {
    const base = { token: 'a'.repeat(36), created_at: '2026-12-16T00:00:00Z' }
    expect(promptForRun('https://x.test', { ...base, prompt: 'saved text', prompt_template: 'v2-visit' }, null)).toEqual({ text: 'saved text', template: 'v2-visit', saved: true })
    expect(promptForRun('https://x.test', base, null)).toEqual({ text: buildPrompt(`https://x.test/r/${'a'.repeat(36)}`), template: PROMPT_TEMPLATE, saved: false })
    const old = promptForRun('https://x.test', { ...base, created_at: '2026-12-13T00:00:00Z' }, PARTS.browser.label)
    expect(old.template).toBe('v1-best-tool')
    expect(old.text).toContain('the most capable web tool you have')
  })

  it('keeps the legacy wording for older runs', () => {
    const p = buildAgentPrompt({ parts: [{ tool: PARTS.browser.label, url }] })
    expect(p).toContain(`Open this page: https://x.test/r/${'a'.repeat(36)}\n`)
    expect(p).toContain('Do not substitute a different kind of tool')
  })
})

describe('report', () => {
  const results = [fetcher, cloud, untested, fellBack].map(toolResult)

  it('classifies what showed up and compares it with what was asked for', () => {
    expect(fetcher.runs[0].analysis.observed?.tier).toBe('fetcher')
    expect(cloud.runs[0].analysis.observed?.tier).toBe('cloud_browser')
    expect(untested.runs[0].analysis.observed).toBeNull()
    expect(results.map((r) => r.check?.mismatch)).toEqual([false, false, undefined, true])
    expect(results[3].check?.message).toMatch(/asked for its most capable tool, but the visit ran no JavaScript/)
    expect(checkTier('fetch', cloud.runs[0].analysis.observed)?.mismatch).toBe(true)
    expect(checkTier('any', cloud.runs[0].analysis.observed)).toBeNull()
  })

  it('labels a run with the tool name the agent reported', () => {
    expect(results[3].tool).toBe('ChatGPT · phone (web.run)')
    expect(results[0].tool).toBe('ChatGPT · page fetch')
    // recording the name is the owner's action, not agent activity
    expect(fellBack.runs[0].analysis.progress.lastActivityAt).toBe('2026-12-13T10:00:05Z')
  })

  it('ranks tested tools before untested ones and recommends a browser', () => {
    const ranked = rankTools(results)
    expect(ranked[ranked.length - 1].tool).toBe('ChatGPT · desktop app')
    const rec = recommend(results)
    expect(rec.best?.tool).toBe('ChatGPT')
    expect(rec.points.join(' ')).toContain('web.run')
    expect(recommend([toolResult(untested)]).best).toBeNull()
    expect(recommend([toolResult(fetcher)]).headline).toMatch(/real browser/)
  })

  it('builds one skill from every tool', () => {
    const skill = buildSkill('ChatGPT', results)
    expect(skill).toMatch(/^---\nname: web-access-chatgpt\n/)
    expect(skill).toContain('| ChatGPT | Browser in the cloud |')
    expect(skill).toContain('| ChatGPT · phone (web.run) | Server-side fetcher |')
    expect(skill).toContain('## Not tested')
    expect(skill).toContain('- ChatGPT · desktop app: no result')
    expect(skill).toContain('Built into the tool')
    const prompt = buildSkillPrompt('ChatGPT', skill)
    expect(prompt).toContain('save the playbook below as a reusable skill called "web-access-chatgpt"')
    expect(prompt).toContain(skill.trimEnd())
  })
})
