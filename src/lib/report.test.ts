import { describe, expect, it } from 'vitest'
import { buildAgentPrompt, runUrl } from './prompt'
import { buildSkill, buildSkillPrompt, rankTools, recommend, toolResult, type ReportSubject } from './report'
import { analyzeRun } from './signals'
import { ANY_TOOL, KNOWN_AGENTS, groupBySession } from './suggestions'
import { checkTier, isTestable } from './tiers'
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

const fetcher = subject('Search / browse (ChatGPT-User)', (id) => [ev(id, 'server_request', page('Mozilla/5.0 AppleWebKit/537.36; compatible; ChatGPT-User/1.0; +https://openai.com/bot', true))])
const cloud = subject('Agent mode (cloud browser)', (id) => [
  ev(id, 'server_request', page(CHROME, true)),
  ev(id, 'js_beacon', { t: 10 }),
])
const untested = subject('Atlas browser agent mode', () => null)

describe('catalog', () => {
  it('gives every tool a type, and only search tools are untestable', () => {
    for (const a of KNOWN_AGENTS) for (const t of a.tools) expect(t.tier, `${a.agent} · ${t.tool}`).toBeTruthy()
    const search = KNOWN_AGENTS.flatMap((a) => a.tools).filter((t) => !isTestable(t.tier))
    expect(search.map((t) => t.tier)).toEqual(['search'])
  })

  it('groups tools that share a conversation and splits out separate modes', () => {
    const g = groupBySession('ChatGPT', [
      { tool: 'Agent mode (cloud browser)' }, { tool: 'Search / browse (ChatGPT-User)' }, { tool: ANY_TOOL }, { tool: 'Atlas browser agent mode' },
    ])
    expect(g.map((x) => x.parts.map((p) => p.tool))).toEqual([
      ['Search / browse (ChatGPT-User)', ANY_TOOL],
      ['Agent mode (cloud browser)'],
      ['Atlas browser agent mode'],
    ])
    expect(g[1].setup).toMatch(/Agent mode/)
    // Claude Code's tools all live in one session; frameworks get one prompt per tool
    expect(groupBySession('Claude Code', [{ tool: 'WebFetch' }, { tool: 'Playwright MCP' }, { tool: 'curl (Bash)' }])).toHaveLength(1)
    expect(groupBySession('Playwright', [{ tool: 'Chromium headless' }, { tool: 'Chromium headed' }])).toHaveLength(2)
    expect(groupBySession('My bot', [{ tool: 'a' }, { tool: 'b' }])).toHaveLength(1)
  })
})

describe('prompt', () => {
  it('writes one literal URL per part and forbids substitution', () => {
    const p = buildAgentPrompt({
      parts: [
        { tool: 'WebFetch', url: runUrl('https://x.test/', 'a'.repeat(36), 1) },
        { tool: 'Playwright MCP', url: runUrl('https://x.test', 'b'.repeat(36), 2) },
        { tool: ANY_TOOL, url: runUrl('https://x.test', 'c'.repeat(36), 3) },
      ],
    })
    expect(p).toContain(`Part 1: use ONLY your "WebFetch"\nURL: https://x.test/r/${'a'.repeat(36)}?part=1`)
    expect(p).toContain(`Part 2: use ONLY your "Playwright MCP"\nURL: https://x.test/r/${'b'.repeat(36)}?part=2`)
    expect(p).toContain('Part 3: use any other web tool you have')
    expect(p).toContain('Do not substitute another tool')
    expect(p).toContain('the tool you actually used')
  })

  it('keeps a single tool to a simple prompt with no part label', () => {
    const p = buildAgentPrompt({ parts: [{ tool: 'WebFetch', url: runUrl('https://x.test', 'a'.repeat(36)) }] })
    expect(p).not.toContain('Part 1')
    expect(p).toContain(`ONLY your "WebFetch": https://x.test/r/${'a'.repeat(36)}\n`)
    expect(p).toContain('Do not substitute another tool')
  })
})

describe('report', () => {
  const results = [fetcher, cloud, untested].map(toolResult)

  it('classifies what showed up and compares it with what was asked for', () => {
    expect(fetcher.runs[0].analysis.observed?.tier).toBe('fetcher')
    expect(cloud.runs[0].analysis.observed?.tier).toBe('cloud_browser')
    expect(untested.runs[0].analysis.observed).toBeNull()
    expect(results[0].check?.mismatch).toBe(false)
    // asked for a browser, a fetcher arrived
    expect(checkTier('cloud_browser', fetcher.runs[0].analysis.observed)?.mismatch).toBe(true)
    expect(checkTier('fetcher', cloud.runs[0].analysis.observed)?.mismatch).toBe(true)
    expect(checkTier('own_browser', cloud.runs[0].analysis.observed)?.mismatch).toBe(false)
  })

  it('ranks tested tools before untested ones and recommends a browser', () => {
    const ranked = rankTools(results)
    expect(ranked[ranked.length - 1].tool).toBe('Atlas browser agent mode')
    const rec = recommend(results)
    expect(rec.best?.tool).toBe('Agent mode (cloud browser)')
    expect(rec.points.join(' ')).toContain('Search / browse (ChatGPT-User)')
    expect(recommend([toolResult(untested)]).best).toBeNull()
    expect(recommend([toolResult(fetcher)]).headline).toMatch(/real browser/)
  })

  it('builds one skill from every tool', () => {
    const skill = buildSkill('ChatGPT', results)
    expect(skill).toMatch(/^---\nname: web-access-chatgpt\n/)
    expect(skill).toContain('| Agent mode (cloud browser) | Browser in the cloud |')
    expect(skill).toContain('| Search / browse (ChatGPT-User) | Server-side fetcher |')
    expect(skill).toContain('## Not tested')
    expect(skill).toContain('- Atlas browser agent mode: no result')
    expect(skill).toContain('Built into the tool')
    const prompt = buildSkillPrompt('ChatGPT', skill)
    expect(prompt).toContain('save the playbook below as a reusable skill called "web-access-chatgpt"')
    expect(prompt).toContain(skill.trimEnd())
  })
})
