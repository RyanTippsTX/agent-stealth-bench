import { describe, expect, it } from 'vitest'
import { buildAgentPrompt, runUrl } from './prompt'
import { buildSkill, buildSkillPrompt, rankTools, recommend, toolResult, type ReportSubject } from './report'
import { analyzeRun } from './signals'
import { EXTRA_BROWSER, KNOWN_AGENTS, PARTS, defaultParts, partOf } from './suggestions'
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

function subject(tool: string, events: (id: string) => RunEvent[] | null): ReportSubject {
  const id = `s-${tool}`
  const r = run(`r-${tool}`, id)
  const evs = events(r.id)
  return {
    id, name: `ChatGPT · ${tool}`, agent: 'ChatGPT', tool, notes: null, created_at: r.created_at,
    runs: [{ ...r, analysis: analyzeRun(r, evs ?? [], Date.parse('2026-12-13T10:01:00Z')) }],
  }
}

const fetcher = subject(PARTS.fetch.label, (id) => [ev(id, 'server_request', page('Mozilla/5.0 AppleWebKit/537.36; compatible; ChatGPT-User/1.0; +https://openai.com/bot', true))])
const cloud = subject(PARTS.browser.label, (id) => [
  ev(id, 'server_request', page(CHROME, true)),
  ev(id, 'js_beacon', { t: 10 }),
])
const untested = subject(EXTRA_BROWSER, () => null)
// the agent fell back to a fetch for the browser part, and the owner recorded the tool name it gave
const fellBack = subject(`${EXTRA_BROWSER} 2`, (id) => [
  ev(id, 'server_request', page('Mozilla/5.0 (compatible; ChatGPT-User/1.0)', true)),
  ev(id, 'tool_report', { tool: 'web.run' }),
])

describe('catalog', () => {
  it('lists products only, each with the parts to test', () => {
    expect(new Set(KNOWN_AGENTS.map((a) => a.agent)).size).toBe(KNOWN_AGENTS.length)
    for (const a of KNOWN_AGENTS) expect(a.parts.length, a.agent).toBeGreaterThan(0)
    expect(defaultParts('ChatGPT')).toEqual(['fetch', 'browser'])
    expect(defaultParts('Perplexity Comet')).toEqual(['browser'])
    expect(defaultParts('Human')).toEqual(['any'])
    expect(defaultParts('Some product nobody listed')).toEqual(['fetch', 'browser'])
  })

  it('reads the kind of access back from a stored subject', () => {
    expect(partOf(PARTS.fetch.label)).toBe('fetch')
    expect(partOf(PARTS.browser.label)).toBe('browser')
    expect(partOf(`${EXTRA_BROWSER} 3`)).toBe('browser')
    // subjects created before this change keep their tool names and carry no expectation
    expect(partOf('Agent mode (cloud browser)')).toBe('any')
    expect(partOf(null)).toBe('any')
  })
})

describe('prompt', () => {
  it('asks for kinds of access, never for a named tool', () => {
    const p = buildAgentPrompt({
      parts: [
        { tool: PARTS.fetch.label, url: runUrl('https://x.test/', 'a'.repeat(36), 1) },
        { tool: PARTS.browser.label, url: runUrl('https://x.test', 'b'.repeat(36), 2) },
      ],
    })
    expect(p).toContain(`Part 1: a plain page fetch.`)
    expect(p).toContain(`URL: https://x.test/r/${'a'.repeat(36)}?part=1`)
    expect(p).toContain('Part 2: a real browser.')
    expect(p).toContain(`URL: https://x.test/r/${'b'.repeat(36)}?part=2`)
    expect(p).toContain('prefer a browser on my own computer')
    expect(p).toContain('Do not substitute a different kind of tool')
    expect(p).toContain('the exact name of the tool you used')
    expect(p).not.toMatch(/Agent mode|Atlas|WebFetch|Playwright/)
  })

  it('keeps a single part to a simple prompt with no part label', () => {
    const p = buildAgentPrompt({ parts: [{ tool: EXTRA_BROWSER, url: runUrl('https://x.test', 'a'.repeat(36)) }] })
    expect(p).not.toContain('Part 1')
    expect(p).toContain(`Open this page: https://x.test/r/${'a'.repeat(36)}\n`)
    expect(p).toContain('This test is for a real browser.')
    expect(buildAgentPrompt({ parts: [{ tool: 'curl', url: 'https://x.test/r/x' }] })).toContain('whichever single web tool you would normally use')
  })
})

describe('report', () => {
  const results = [fetcher, cloud, untested, fellBack].map(toolResult)

  it('classifies what showed up and compares it with what was asked for', () => {
    expect(fetcher.runs[0].analysis.observed?.tier).toBe('fetcher')
    expect(cloud.runs[0].analysis.observed?.tier).toBe('cloud_browser')
    expect(untested.runs[0].analysis.observed).toBeNull()
    expect(results.map((r) => r.check?.mismatch)).toEqual([false, false, undefined, true])
    expect(results[3].check?.message).toMatch(/A browser was asked for, but the visit ran no JavaScript/)
    expect(checkTier('fetch', cloud.runs[0].analysis.observed)?.mismatch).toBe(true)
    expect(checkTier('any', cloud.runs[0].analysis.observed)).toBeNull()
  })

  it('labels a run with the tool name the agent reported', () => {
    expect(results[3].tool).toBe('web.run')
    expect(results[0].tool).toBe(PARTS.fetch.label)
    // recording the name is the owner's action, not agent activity
    expect(fellBack.runs[0].analysis.progress.lastActivityAt).toBe('2026-12-13T10:00:05Z')
  })

  it('ranks tested tools before untested ones and recommends a browser', () => {
    const ranked = rankTools(results)
    expect(ranked[ranked.length - 1].tool).toBe(EXTRA_BROWSER)
    const rec = recommend(results)
    expect(rec.best?.tool).toBe(PARTS.browser.label)
    expect(rec.points.join(' ')).toContain('web.run')
    expect(recommend([toolResult(untested)]).best).toBeNull()
    expect(recommend([toolResult(fetcher)]).headline).toMatch(/real browser/)
  })

  it('builds one skill from every tool', () => {
    const skill = buildSkill('ChatGPT', results)
    expect(skill).toMatch(/^---\nname: web-access-chatgpt\n/)
    expect(skill).toContain(`| ${PARTS.browser.label} | Browser in the cloud |`)
    expect(skill).toContain('| web.run | Server-side fetcher |')
    expect(skill).toContain('## Not tested')
    expect(skill).toContain(`- ${EXTRA_BROWSER}: no result`)
    expect(skill).toContain('Built into the tool')
    const prompt = buildSkillPrompt('ChatGPT', skill)
    expect(prompt).toContain('save the playbook below as a reusable skill called "web-access-chatgpt"')
    expect(prompt).toContain(skill.trimEnd())
  })
})
