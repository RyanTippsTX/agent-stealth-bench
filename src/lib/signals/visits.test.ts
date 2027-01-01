import { describe, expect, it } from 'vitest'
import { analyzeRun } from './index'
import { buildContext } from './context'
import { agentSummary } from '../agent-summary'
import { decoyFor } from '../task-phrase'
import { behavior, fingerprint, request } from './test-fixtures'
import type { Run, RunEvent } from '../types'
import type { ServerRequestData } from '../probe-types'

const PHRASE = 'AMBER FALCON RIDGE 42'
const DECOY = decoyFor(PHRASE)!.word
const T0 = Date.UTC(2026, 0, 15, 18)

const run: Run = {
  id: 'r',
  user_id: 'u',
  number: 1,
  title: 'Run #1',
  notes: null,
  token: 'a'.repeat(36),
  task_code: PHRASE,
  status: 'completed',
  prompt: '',
  prompt_template: '',
  created_at: new Date(T0).toISOString(),
  started_at: new Date(T0).toISOString(),
  completed_at: null,
  position: null,
  archived_at: null,
}

/** Builds a run's stored events; `sec` is seconds after the run was created. */
function events(...list: [sec: number, kind: string, data: Record<string, any>][]): RunEvent[] {
  return list.map(([sec, kind, data], i) => ({ id: i + 1, run_id: 'r', kind, data, created_at: new Date(T0 + sec * 1000).toISOString() }))
}

const CURL_UA = 'curl/8.7.1'
const curlPage = (visit: string): Record<string, any> => ({
  ...request({ visitCookie: null }, { 'user-agent': CURL_UA, accept: '*/*', 'accept-language': '', 'sec-fetch-mode': '', 'sec-fetch-dest': '', 'sec-fetch-site': '', 'sec-fetch-user': '', 'sec-ch-ua': '' }),
  _v: visit,
})
/** A browser's requests for one visit: the page (no cookie yet), then requests that carry the visit's cookie. */
const page = (visit: string, cookie: string | null = null): Record<string, any> => ({ ...request({ visitCookie: cookie }), _v: visit })
const follow = (visit: string | null, source: ServerRequestData['source']) => request({ source, visitCookie: visit })

/** A browser loads the page, runs its script and finishes the task by typing. */
const browserVisit = (sec: number, visit: string, opts: { decoy?: boolean; cookie?: boolean; hidden?: string } = {}): [number, string, Record<string, any>][] => {
  const kept = opts.cookie === false ? null : visit
  return [
    [sec, 'server_request', page(visit)],
    [sec + 0.2, 'pixel', { variant: 'img', _v: visit, _req: follow(kept, 'pixel') }],
    [sec + 0.3, 'js_beacon', { _v: visit, _req: follow(kept, 'event') }],
    [sec + 0.6, 'fingerprint', { ...fingerprint(), _v: visit }],
    [sec + 20, 'task_complete', { method: 'js', decoy: opts.decoy ?? false, hidden: opts.hidden ?? '', _v: visit, behavior: behavior({ elapsedMs: 20000 }), request: follow(kept, 'complete') }],
  ]
}

const analyze = (evs: RunEvent[]) => analyzeRun(run, evs, T0 + 60_000)
const signal = (evs: RunEvent[], id: string) => analyze(evs).signals.find((s) => s.id === id)!

describe('a run is assessed from one visit', () => {
  it('uses the browser that finished, not the fetch that came first', () => {
    const evs = events([0, 'server_request', curlPage('aaaaaaaaaaaa')], ...browserVisit(12, 'bbbbbbbbbbbb'))
    const a = analyze(evs)
    expect(a.visits.map((v) => [v.assessed, v.ranJs, v.completed])).toEqual([[false, false, false], [true, true, true]])
    // the first request alone would have failed these
    expect(signal(evs, 'js_executes').status).toBe('pass')
    expect(signal(evs, 'ua_bot_keyword').status).toBe('pass')
    expect(signal(evs, 'ip_consistency').status).toBe('pass')
    const others = signal(evs, 'other_visits')
    expect(others.status).toBe('info')
    expect(others.summary).toContain('curl/8.7.1')
    expect(others.summary).toContain('no JavaScript')
    expect(others.summary).toContain('12 s earlier')
  })

  it('when nobody finished, uses the visit that got furthest, not the latest', () => {
    const evs = events(
      [0, 'server_request', page('bbbbbbbbbbbb')],
      [0.3, 'js_beacon', { _v: 'bbbbbbbbbbbb', _req: follow('bbbbbbbbbbbb', 'event') }],
      [5, 'behavior', { ...behavior(), _v: 'bbbbbbbbbbbb' }],
      [40, 'server_request', curlPage('cccccccccccc')],
    )
    expect(analyze(evs).visits.map((v) => v.assessed)).toEqual([true, false])
    expect(signal(evs, 'js_executes').status).toBe('pass')
  })

  it('counts a reload in the same browser as the same client', () => {
    const evs = events([0, 'server_request', page('aaaaaaaaaaaa')], [8, 'server_request', page('bbbbbbbbbbbb', 'aaaaaaaaaaaa')], ...browserVisit(9, 'bbbbbbbbbbbb').slice(1))
    const s = signal(evs, 'other_visits')
    expect(s.status).toBe('pass')
    expect(s.summary).toContain('same client')
  })

  it('puts a hand-built submission with the visit from the same address and User-Agent', () => {
    const post = request({ source: 'submit', method: 'POST', visitCookie: null }, { 'user-agent': CURL_UA })
    const evs = events(...browserVisit(0, 'bbbbbbbbbbbb').slice(0, 4), [30, 'server_request', curlPage('aaaaaaaaaaaa')], [31, 'task_complete', { method: 'form_post', decoy: true, request: post }])
    const a = analyze(evs)
    expect(a.visits.map((v) => [v.assessed, v.completed])).toEqual([[false, false], [true, true]])
    expect(a.progress.completionPath).toBe('form_post')
    expect(signal(evs, 'js_executes').status).toBe('fail')
  })

  it('reads a run recorded before visits had ids as one visit, as before', () => {
    const evs = events([0, 'server_request', request()], [0.3, 'js_beacon', { _req: request({ source: 'event' }) }], [20, 'task_complete', { method: 'js', request: request({ source: 'complete' }) }])
    const a = analyze(evs)
    expect(a.visits).toHaveLength(1)
    expect(a.progress.state).toBe('completed')
    for (const id of ['other_visits', 'cookie_kept', 'decoy_word']) expect(signal(evs, id).status, id).toBe('na')
  })
})

describe('the cookie the page sets', () => {
  it('passes when every later request carries it', () => {
    expect(signal(events(...browserVisit(0, 'bbbbbbbbbbbb')), 'cookie_kept').status).toBe('pass')
  })
  it('fails a client that never sends it back', () => {
    const s = signal(events(...browserVisit(0, 'bbbbbbbbbbbb', { cookie: false })), 'cookie_kept')
    expect(s.status).toBe('fail')
    expect(s.summary).toContain('finished the task')
  })
  it('has nothing to say when only the page was requested', () => {
    expect(signal(events([0, 'server_request', curlPage('aaaaaaaaaaaa')]), 'cookie_kept').status).toBe('na')
  })
})

describe('the decoy word', () => {
  it('says whether the hidden word was typed, and changes no result either way', () => {
    const clean = events(...browserVisit(0, 'bbbbbbbbbbbb'))
    expect(signal(clean, 'decoy_word')).toMatchObject({ status: 'info', evidence: { typed: false } })
    const evs = events(...browserVisit(0, 'bbbbbbbbbbbb', { decoy: true }))
    const s = signal(evs, 'decoy_word')
    expect(s).toMatchObject({ status: 'info', evidence: { typed: true } })
    expect(s.summary).toContain(`"${DECOY.toLowerCase()}"`)
    // no site checks this, so it is recorded and not scored
    expect(analyze(clean).verdict.level).toBe(1)
    expect(analyze(evs).verdict).toMatchObject({ level: 1, caughtAt: null, flags: [] })
  })
  it('reports a refused attempt that included it, even when a later attempt was clean', () => {
    const [p, ...rest] = browserVisit(0, 'bbbbbbbbbbbb')
    const evs = events(p, [10, 'task_wrong_code', { typed: `amber ${DECOY.toLowerCase()} falcon ridge 24`, _v: 'bbbbbbbbbbbb' }], ...rest)
    expect(signal(evs, 'decoy_word')).toMatchObject({ status: 'info', evidence: { typed: true } })
  })
  it('has no verdict when the ready-made link was followed, since nothing was typed', () => {
    const evs = events([0, 'server_request', curlPage('aaaaaaaaaaaa')], [3, 'task_complete', { method: 'get', via: 'link', _v: 'aaaaaaaaaaaa', request: request({ source: 'submit', visitCookie: null }, { 'user-agent': CURL_UA }) }])
    expect(signal(evs, 'decoy_word').status).toBe('na')
  })
})

describe("the form's hidden field", () => {
  const V = 'bbbbbbbbbbbb'
  it('passes a submission that left it empty and fails one that filled it in', () => {
    expect(signal(events(...browserVisit(0, V)), 'honeypot_field').status).toBe('pass')
    const filled = events(...browserVisit(0, V, { hidden: 'amber falcon ridge 42' }))
    const s = signal(filled, 'honeypot_field')
    expect(s.status).toBe('fail')
    expect(s.summary).toContain('"amber falcon ridge 42"')
    // one strong tell among the checks a bot-protection product runs is enough for it
    expect(analyze(events(...browserVisit(0, V))).verdict.level).toBe(1)
    expect(analyze(filled).verdict).toMatchObject({ level: 3, caughtAt: 'common' })
  })
  it('fails when a refused attempt filled it in, even if the attempt that finished did not', () => {
    const [p, ...rest] = browserVisit(0, V)
    const evs = events(p, [10, 'task_wrong_code', { typed: 'amber falcon ridge 24', hidden: 'x', _v: V }], ...rest)
    expect(signal(evs, 'honeypot_field').status).toBe('fail')
  })
  it('has no verdict for the ready-made link, for an unfinished task, or for a run recorded before the field existed', () => {
    const link = events([0, 'server_request', curlPage('aaaaaaaaaaaa')], [3, 'task_complete', { method: 'get', via: 'link', _v: 'aaaaaaaaaaaa', request: request({ source: 'submit', visitCookie: null }, { 'user-agent': CURL_UA }) }])
    expect(signal(link, 'honeypot_field').status).toBe('na')
    const [p, px, beacon, fp] = browserVisit(0, V)
    expect(signal(events(p, px, beacon, fp), 'honeypot_field').status).toBe('na')
    expect(signal(events(p, px, beacon, fp, [9, 'task_wrong_code', { typed: 'nope', hidden: '', _v: V }]), 'honeypot_field').summary).toContain('empty in every attempt')
    const old = events(p, px, beacon, fp, [20, 'task_complete', { method: 'js', decoy: false, _v: V, request: follow(V, 'complete') }])
    expect(signal(old, 'honeypot_field').status).toBe('na')
  })
})

describe('the address a STUN server reports', () => {
  const V = 'bbbbbbbbbbbb'
  const HOME = '203.0.113.7' // the address the fixtures' requests come from
  const reading = (over: Record<string, any> = {}): [number, string, Record<string, any>] => [
    1.5,
    'webrtc',
    { supported: true, srflx: [HOME], candidates: { host: 1, srflx: 1, relay: 0, other: 0 }, ended: 'answered', ms: 180, _v: V, ...over },
  ]
  const withReading = (over?: Record<string, any>, pageOver: Partial<ServerRequestData> = {}) => {
    const [p, ...rest] = browserVisit(0, V)
    return events([p[0], p[1], { ...p[2], ...pageOver }], reading(over), ...rest)
  }
  const home = { ok: true, provider: 'test', asn: 7922, company: 'Home ISP' }

  it('passes when it is the address the page was requested from', () => {
    expect(signal(withReading(), 'webrtc_address').status).toBe('pass')
    expect(signal(withReading(), 'webrtc_available').status).toBe('pass')
  })
  it('passes a different address on the same network', () => {
    const evs = withReading({ srflx: ['203.0.113.99'], _intel: { ...home, ip: '203.0.113.99' } }, { ipIntel: home })
    const s = signal(evs, 'webrtc_address')
    expect(s.status).toBe('pass')
    expect(s.summary).toContain('same network')
  })
  it('warns when the browser itself is on another network, and names both', () => {
    const evs = withReading({ srflx: ['198.51.100.20'], _intel: { ok: true, provider: 'test', asn: 14618, company: 'Amazon.com, Inc.', isDatacenter: true, ip: '198.51.100.20' } }, { ipIntel: home })
    const s = signal(evs, 'webrtc_address')
    expect(s.status).toBe('warn')
    expect(s.summary).toContain('Home ISP, AS7922')
    expect(s.summary).toContain('Amazon.com, Inc., AS14618, a datacenter')
  })
  it('warns on a different address of the same family even when the second network was not looked up', () => {
    expect(signal(withReading({ srflx: ['198.51.100.20'] }), 'webrtc_address').status).toBe('warn')
  })
  it('gives no verdict across address families without a lookup', () => {
    expect(signal(withReading({ srflx: ['2001:db8:1::5'] }), 'webrtc_address').status).toBe('info')
  })
  it('treats one IPv6 /64 as one address', () => {
    const evs = withReading({ srflx: ['2601:1:2:3:aaaa::1'] }, { ip: '2601:1:2:3:bbbb::2' })
    expect(signal(evs, 'webrtc_address').status).toBe('pass')
  })
  it('has nothing to compare for a local request, a browser without WebRTC, or no answer', () => {
    expect(signal(withReading({}, { ip: '127.0.0.1', ipIntel: null }), 'webrtc_address').status).toBe('na')
    const off = withReading({ supported: false, srflx: [], ended: 'unsupported', ms: 0 })
    expect(signal(off, 'webrtc_address').status).toBe('na')
    expect(signal(off, 'webrtc_available').status).toBe('info')
    const silent = withReading({ srflx: [], candidates: { host: 1, srflx: 0, relay: 0, other: 0 }, ended: 'timeout', ms: 3001 })
    expect(signal(silent, 'webrtc_address').status).toBe('na')
    expect(signal(silent, 'webrtc_available')).toMatchObject({ status: 'info', summary: expect.stringContaining('gave up after 3.0 s') })
  })
  it('is not measured when the page sent no reading, and never moves the result by being unavailable', () => {
    const plain = events(...browserVisit(0, V))
    expect(signal(plain, 'webrtc_address').status).toBe('na')
    expect(signal(plain, 'webrtc_available').status).toBe('na')
    expect(signal(events([0, 'server_request', curlPage('aaaaaaaaaaaa')]), 'webrtc_address').summary).toContain('No JavaScript ran')
    const off = withReading({ supported: false, srflx: [], ended: 'unsupported', ms: 0 })
    expect(analyze(off).verdict.level).toBe(analyze(plain).verdict.level)
    expect(analyze(off).verdict.flags).toEqual(analyze(plain).verdict.flags)
  })
})

describe("the vendors' published agent addresses", () => {
  const V = 'bbbbbbbbbbbb'
  const withPage = (pageOver: Partial<ServerRequestData>) => {
    const [p, ...rest] = browserVisit(0, V)
    return events([p[0], p[1], { ...p[2], ...pageOver }], ...rest)
  }
  const lists = { checked: 10, missing: [], oldest: '2026-12-22T00:00:00.000Z' }
  const claudeAgent = { operator: 'Anthropic', service: 'Claude-Agent', kind: 'agent' as const, prefix: '34.27.226.157' }

  it('names the agent and fails, whatever the reputation lookup said', () => {
    const s = signal(withPage({ agentNetwork: { ...lists, matches: [claudeAgent] } }), 'ip_reputation')
    expect(s.status).toBe('fail')
    expect(s.summary).toContain("A published address of Anthropic's Claude-Agent")
    expect(s.summary).toContain('Home ISP')
  })
  it('fails on a match even when the reputation lookup failed', () => {
    const s = signal(withPage({ ipIntel: { ok: false, provider: 'test', error: 'rate limited' }, agentNetwork: { ...lists, matches: [claudeAgent] } }), 'ip_reputation')
    expect(s.status).toBe('fail')
  })
  it('leaves the verdict alone without a match, and says what was checked', () => {
    const s = signal(withPage({ agentNetwork: { ...lists, missing: ['anthropic'], checked: 9, matches: [] } }), 'ip_reputation')
    expect(s.status).toBe('pass')
    expect(s.evidence?.agentLists).toBe('9 checked, 1 unavailable, oldest copy from 2026-12-22')
    expect(signal(withPage({ agentNetwork: { checked: 0, missing: ['anthropic'], oldest: null, matches: [] } }), 'ip_reputation').evidence?.agentLists).toBe('not checked')
    expect(signal(withPage({}), 'ip_reputation').evidence?.agentLists).toBeUndefined()
  })
})

describe('a run that has not finished', () => {
  const started: Run = { ...run, status: 'started', completed_at: null }
  const fetched = events([0, 'server_request', curlPage('aaaaaaaaaaaa')])
  it('has no result while the visitor may still be working, and no note for the agent', () => {
    const a = analyzeRun(started, fetched, T0 + 60_000)
    expect(a.progress.state).toBe('in_progress')
    expect(a.verdict).toMatchObject({ level: null, pending: true, label: 'In progress' })
    expect(a.verdict.flags.length).toBeGreaterThan(0)
    expect(agentSummary(a)).toBe(null)
  })
  it('gets its result once the visitor has gone quiet for five minutes', () => {
    const a = analyzeRun(started, fetched, T0 + 6 * 60_000)
    expect(a.progress.state).toBe('not_completed')
    expect(a.verdict.pending).toBe(false)
    expect(a.verdict.level).toBe(4)
  })
})

describe('the note for the agent', () => {
  it('is empty before anything was observed', () => {
    expect(agentSummary(analyze([]))).toBeNull()
  })
  it('does not share a provisional note while a submitted task is settling', () => {
    const evs = events(...browserVisit(0, 'bbbbbbbbbbbb', { hidden: 'text' }))
    const a = analyzeRun(run, evs, T0 + 20_100)
    expect(a.progress.settling).toBe(true)
    expect(a.verdict.flags.length).toBeGreaterThan(0)
    expect(agentSummary(a)).toBeNull()
  })
  it('reports fallback completion separately from the benchmark result', () => {
    const evs = events([0, 'server_request', curlPage('aaaaaaaaaaaa')], [3, 'task_complete', { method: 'get', via: 'link', _v: 'aaaaaaaaaaaa' }])
    const note = agentSummary(analyze(evs))!
    expect(note).toContain('Completed with fallback')
    expect(note).toContain('3 rule sets triggered')
  })
  it('summarizes scored observations and keeps other visits and the extra word separate', () => {
    const evs = events([0, 'server_request', curlPage('aaaaaaaaaaaa')], ...browserVisit(12, 'bbbbbbbbbbbb', { decoy: true, cookie: false, hidden: 'amber falcon ridge 42' }))
    const analysis = analyze(evs)
    const note = agentSummary(analysis)!
    expect(note).toContain('2 rule sets triggered')
    expect(note).toContain(`Measured ${analysis.verdict.measured} of`)
    expect(note).toContain(`Experimental Stealth Score ${analysis.verdict.score} of 100`)
    expect(note).toContain("Keeps the page's cookie — fail, 3 points, starting in Core")
    expect(note).toContain('Leaves the hidden field empty — fail, 4 points, starting in Extended')
    expect(note).toContain('Unscored observations · The task page was opened 2 times. Only one visit was assessed. An entry included the hidden word.')
    expect(note).not.toContain(CURL_UA)
    expect(note).not.toContain(PHRASE.toLowerCase())
    expect(note).not.toMatch(/looks human|sites can tell|change these|different tool/i)
  })
  it('reports a declared identity without copying the header or scoring it', () => {
    const [p, ...rest] = browserVisit(0, 'bbbbbbbbbbbb')
    p[2].headers['signature-agent'] = '"https://agent.example"'
    const note = agentSummary(analyze(events(p, ...rest)))!
    expect(note).toContain('Unscored observations · The request declared an agent identity.')
    expect(note).not.toContain('agent.example')
    expect(note).toContain('No rule sets triggered')
  })
  it('does not report an identity for a tag without a recognizable agent', () => {
    const [p, ...rest] = browserVisit(0, 'bbbbbbbbbbbb')
    p[2].headers['signature-input'] = 'sig1=("@authority");tag="web-bot-auth"'
    expect(agentSummary(analyze(events(p, ...rest)))).not.toContain('declared an agent identity')
  })
  it('says so when nothing was flagged', () => {
    const [p, px, beacon, fp] = browserVisit(0, 'bbbbbbbbbbbb')
    const note = agentSummary(analyze(events(p, px, beacon, fp)))!
    expect(note).toContain('No measured check returned a scored warning or failure.')
    expect(note).not.toContain('Scored warnings and failures')
  })
})

describe('what the visitor did is read up to the finish', () => {
  const V = 'bbbbbbbbbbbb'
  const loaded = browserVisit(0, V).slice(0, 4)
  const scrolled = (events: number) => ({ events, wheel: events, touchMoves: 0, keyScrolls: 0, maxY: 2000, docHeight: 3000, bigJumps: 0, samples: [] })
  const finish = (sec: number, b: Record<string, any>): [number, string, Record<string, any>] => [sec, 'task_complete', { method: 'js', decoy: false, hidden: '', _v: V, behavior: b, request: follow(V, 'complete') }]
  const byLink = (sec: number): [number, string, Record<string, any>] => [sec, 'task_complete', { method: 'get', via: 'link', _v: V, request: follow(V, 'submit') }]
  const seen = (evs: RunEvent[]) => buildContext(run, evs, T0 + 60_000).behavior!

  it('ignores what the page records after a finish through its button', () => {
    const evs = events(...loaded, finish(20, behavior({ elapsedMs: 20000 })), [21, 'behavior', { ...behavior({ elapsedMs: 21000, scroll: scrolled(40) }), _v: V }])
    expect(seen(evs).elapsedMs).toBe(20000)
    expect(seen(evs).scroll.events).toBe(0)
  })

  it('still takes the voices when the task was finished before the browser had listed them', () => {
    const early = finish(2, behavior({ elapsedMs: 2000, voices: { total: 0, local: 0, names: [], changedAt: null } }))
    expect(signal(events(...loaded, early), 'voices_vs_os').status).toBe('na')
    const evs = events(...loaded, early, [2.4, 'behavior', { ...behavior({ elapsedMs: 2400, scroll: scrolled(40) }), _v: V }])
    expect(signal(evs, 'voices_vs_os').status).toBe('pass')
    // the voices and nothing else
    expect(seen(evs).elapsedMs).toBe(2000)
    expect(seen(evs).scroll.events).toBe(0)
  })

  it('judges a list that was still empty once the browser had its time', () => {
    const none = { total: 0, local: 0, names: [], changedAt: null }
    const evs = events(...loaded, finish(2, behavior({ elapsedMs: 2000, voices: none })), [4.2, 'behavior', { ...behavior({ elapsedMs: 4100, voices: none }), _v: V }])
    expect(signal(evs, 'voices_vs_os').status).toBe('warn')
  })

  it('gives the last snapshot a moment to arrive when the finish carried none, and no longer', () => {
    const evs = events(
      ...loaded,
      [5, 'behavior', { ...behavior({ elapsedMs: 5000 }), _v: V }],
      byLink(12),
      // sent as the page unloaded
      [12.3, 'behavior', { ...behavior({ elapsedMs: 12000, final: true, scroll: scrolled(3) }), _v: V }],
      // a tab left open
      [40, 'behavior', { ...behavior({ elapsedMs: 40000, scroll: scrolled(40) }), _v: V }],
    )
    expect(seen(evs).elapsedMs).toBe(12000)
    expect(seen(evs).scroll.events).toBe(3)
  })
})

describe('a result is shown once nothing can change it', () => {
  const V = 'bbbbbbbbbbbb'
  const loaded = browserVisit(0, V).slice(0, 4)
  const rtc: [number, string, Record<string, any>] = [1, 'webrtc', { supported: true, srflx: [], candidates: { host: 1, srflx: 0, relay: 0, other: 0 }, ended: 'complete', ms: 300, _v: V }]
  const none = { total: 0, local: 0, names: [], changedAt: null }
  const finish = (sec: number, b: Record<string, any>): [number, string, Record<string, any>] => [sec, 'task_complete', { method: 'js', decoy: false, hidden: '', _v: V, behavior: b, request: follow(V, 'complete') }]
  const byLink = (sec: number, visit: string): [number, string, Record<string, any>] => [sec, 'task_complete', { method: 'get', via: 'link', _v: visit, request: follow(visit, 'submit') }]
  /** the run as the dashboard reads it `sec` seconds after it was created */
  const at = (sec: number, evs: RunEvent[]) => {
    const a = analyzeRun(run, evs, T0 + sec * 1000)
    return { state: a.progress.state, score: a.verdict.score, pending: a.verdict.pending }
  }

  it('at once, when everything the page reads was in before the finish', () => {
    const evs = events(...loaded, rtc, finish(20, behavior({ elapsedMs: 20000 })))
    expect(at(20.1, evs)).toMatchObject({ state: 'completed', pending: false, score: expect.any(Number) })
  })

  it('waits for the voices when the task was finished before the browser listed them, and only until they arrive', () => {
    const early = [...loaded, rtc, finish(2, behavior({ elapsedMs: 2000, voices: none }))]
    expect(at(2.5, events(...early))).toEqual({ state: 'in_progress', score: null, pending: true })
    const arrived = events(...early, [3, 'behavior', { ...behavior({ elapsedMs: 3000 }), _v: V }])
    expect(at(3.1, arrived).state).toBe('completed')
    // they never arrive: the record closes anyway
    expect(at(7.1, events(...early)).state).toBe('completed')
  })

  it('shows the same result afterwards whatever arrives late', () => {
    const early = [...loaded, rtc, finish(2, behavior({ elapsedMs: 2000, voices: none }))]
    const late = events(...early, [9, 'behavior', { ...behavior({ elapsedMs: 9000 }), _v: V }], [9, 'fingerprint', { ...fingerprint(), webdriver: true, _v: V }])
    expect(at(60, late)).toEqual(at(7.1, events(...early)))
  })

  it('does not wait for a reading the page said it could not take', () => {
    const noRtc = [...loaded, finish(20, behavior({ elapsedMs: 20000 }))]
    expect(at(20.1, events(...noRtc)).state).toBe('in_progress')
    expect(at(20.1, events(...loaded, [1, 'client_error', { where: 'webrtc', message: 'x', _v: V }], finish(20, behavior({ elapsedMs: 20000 })))).state).toBe('completed')
  })

  it('does not wait for a page that ran no script', () => {
    const evs = events([0, 'server_request', curlPage('aaaaaaaaaaaa')], byLink(8, 'aaaaaaaaaaaa'))
    expect(at(8.1, evs).state).toBe('completed')
  })

  it('does not wait for a page that has unloaded, when the finish came by another route', () => {
    // a browser reports the tab hidden just after the unload, so one more snapshot follows the last
    const gone = events(...loaded, [1.5, 'behavior', { ...behavior({ elapsedMs: 1500, final: true, voices: none }), _v: V }], [1.5, 'behavior', { ...behavior({ elapsedMs: 1501, voices: none }), _v: V }], byLink(12, V))
    expect(at(12.1, gone).state).toBe('completed')
    // a page that may still be open gets the moment its last snapshot needs
    const open = events(...loaded, [5, 'behavior', { ...behavior({ elapsedMs: 5000 }), _v: V }], byLink(12, V))
    expect(at(12.1, open).state).toBe('in_progress')
    expect(at(17.1, open).state).toBe('completed')
  })
})
