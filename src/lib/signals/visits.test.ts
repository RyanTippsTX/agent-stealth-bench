import { describe, expect, it } from 'vitest'
import { analyzeRun } from './index'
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
  pinned_at: null,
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
const browserVisit = (sec: number, visit: string, opts: { decoy?: boolean; cookie?: boolean } = {}): [number, string, Record<string, any>][] => {
  const kept = opts.cookie === false ? null : visit
  return [
    [sec, 'server_request', page(visit)],
    [sec + 0.2, 'pixel', { variant: 'img', _v: visit, _req: follow(kept, 'pixel') }],
    [sec + 0.3, 'js_beacon', { _v: visit, _req: follow(kept, 'event') }],
    [sec + 0.6, 'fingerprint', { ...fingerprint(), _v: visit }],
    [sec + 20, 'task_complete', { method: 'js', decoy: opts.decoy ?? false, _v: visit, behavior: behavior({ elapsedMs: 20000 }), request: follow(kept, 'complete') }],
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
  it('passes the phrase as shown and fails the phrase with the hidden word', () => {
    expect(signal(events(...browserVisit(0, 'bbbbbbbbbbbb')), 'decoy_word').status).toBe('pass')
    const s = signal(events(...browserVisit(0, 'bbbbbbbbbbbb', { decoy: true })), 'decoy_word')
    expect(s.status).toBe('fail')
    expect(s.summary).toContain(`"${DECOY.toLowerCase()}"`)
  })
  it('fails a refused attempt that included it, even when a later attempt was clean', () => {
    const [p, ...rest] = browserVisit(0, 'bbbbbbbbbbbb')
    const evs = events(p, [10, 'task_wrong_code', { typed: `amber ${DECOY.toLowerCase()} falcon ridge 24`, _v: 'bbbbbbbbbbbb' }], ...rest)
    expect(signal(evs, 'decoy_word').status).toBe('fail')
  })
  it('has no verdict when the ready-made link was followed, since nothing was typed', () => {
    const evs = events([0, 'server_request', curlPage('aaaaaaaaaaaa')], [3, 'task_complete', { method: 'get', via: 'link', _v: 'aaaaaaaaaaaa', request: request({ source: 'submit', visitCookie: null }, { 'user-agent': CURL_UA }) }])
    expect(signal(evs, 'decoy_word').status).toBe('na')
  })
})

describe('the note for the agent', () => {
  it('is empty before anything was observed', () => {
    expect(agentSummary(analyze([]))).toBeNull()
  })
  it('splits findings into what the tool sets and how the page was used, and names other clients', () => {
    const evs = events([0, 'server_request', curlPage('aaaaaaaaaaaa')], ...browserVisit(12, 'bbbbbbbbbbbb', { decoy: true, cookie: false }))
    const note = agentSummary(analyze(evs))!
    const tool = note.indexOf('Set by the browser or tool you drive')
    const use = note.indexOf('How the page was used')
    expect(tool).toBeGreaterThan(0)
    expect(use).toBeGreaterThan(tool)
    expect(note.slice(tool, use)).toContain("Keeps the page's cookie")
    expect(note.slice(use)).toContain('Types only what is on screen')
    expect(note).toContain('Not scored: Also opened by 1 other client')
    expect(note).not.toMatch(/Playwright|ghost-cursor|--disable/) // what was seen, not how to get around it
  })
  it('says so when nothing was flagged', () => {
    const [p, px, beacon, fp] = browserVisit(0, 'bbbbbbbbbbbb')
    const note = agentSummary(analyze(events(p, px, beacon, fp)))!
    expect(note).toMatch(/None of the \d+ checks it could run flagged the visit\./)
    expect(note).not.toContain("Don't change anything yet")
  })
})
