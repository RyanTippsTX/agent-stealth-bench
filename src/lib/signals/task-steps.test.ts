import { describe, expect, it } from 'vitest'
import { analyzeRun } from './index'
import { behavior, fingerprint, request } from './test-fixtures'
import type { Run, RunEvent } from '../types'
import type { BehaviorData, HoldAttempt, SlideAttempt } from '../probe-types'

const T0 = Date.UTC(2026, 0, 15, 18)
const VISIT = 'aaaaaaaaaaaa'

const run: Run = {
  id: 'r',
  user_id: 'u',
  number: 1,
  title: 'Run #1',
  notes: null,
  token: 'a'.repeat(36),
  task_code: 'AMBER FALCON RIDGE 42',
  status: 'completed',
  prompt: '',
  prompt_template: '',
  created_at: new Date(T0).toISOString(),
  started_at: new Date(T0).toISOString(),
  completed_at: null,
  position: null,
  archived_at: null,
}

type Ev = [sec: number, kind: string, data: Record<string, any>]
const events = (...list: Ev[]): RunEvent[] => list.map(([sec, kind, data], i) => ({ id: i + 1, run_id: 'r', kind, data, created_at: new Date(T0 + sec * 1000).toISOString() }))

const loaded: Ev[] = [
  [0, 'server_request', { ...request({ visitCookie: null }), _v: VISIT }],
  [0.2, 'pixel', { variant: 'img', _v: VISIT, _req: request({ source: 'pixel', visitCookie: VISIT }) }],
  [0.3, 'js_beacon', { _v: VISIT, _req: request({ source: 'event', visitCookie: VISIT }) }],
  [0.6, 'fingerprint', { ...fingerprint(), _v: VISIT }],
]

const press = (ms: number, full = false, by: HoldAttempt['by'] = 'pointer'): HoldAttempt => ({ t: 30000, by, ...(by === 'pointer' ? { pointerType: 'mouse' } : {}), ms, full })
const hold = (attempts: HoldAttempt[], gaveUp = false): BehaviorData['hold'] => ({ needMs: 1500, attempts, gaveUp })

/** A drag across a 336 px track: `speed(i)` is px per 10 ms at step i, `y(i)` the vertical offset there. */
const dragPath = (n: number, speed: (i: number) => number, y: (i: number) => number): SlideAttempt['points'] => {
  let x = 0
  return Array.from({ length: n }, (_, i) => [i * 10, +(x += speed(i)).toFixed(1), y(i)] as [number, number, number])
}
/** a hand: speeds up, slows down, wanders a few pixels */
const byHand = dragPath(40, (i) => 2 + 14 * Math.sin((Math.PI * (i + 0.5)) / 40), (i) => Math.round(3 * Math.sin(i / 6)))
const slideTry = (a: Partial<SlideAttempt> = {}): SlideAttempt => ({ t: 25000, by: 'pointer', pointerType: 'mouse', ms: 420, reached: 100, full: true, moves: 48, points: byHand, ...a })
const slide = (attempts: SlideAttempt[]): BehaviorData['slide'] => ({ attempts, done: attempts.some((a) => a.full) })

/** A person's run: the slider dragged by hand and the button held on the first press. */
const person = (b: Partial<BehaviorData> = {}, done: Record<string, any> = {}): RunEvent[] =>
  events(...loaded, [
    40,
    'task_complete',
    { method: 'js', decoy: false, hidden: '', _v: VISIT, request: request({ source: 'complete', visitCookie: VISIT }), ...done, behavior: behavior({ elapsedMs: 40000, hold: hold([press(1500, true)]), slide: slide([slideTry()]), ...b }) },
  ])

const signal = (evs: RunEvent[], id: string, now = T0 + 60_000) => analyzeRun(run, evs, now).signals.find((s) => s.id === id)!
const level = (evs: RunEvent[]) => analyzeRun(run, evs, T0 + 60_000).verdict.level

describe('the steps a person does', () => {
  it('pass, and the run looks human', () => {
    const evs = person()
    expect(['press_and_hold', 'slider_drag'].map((id) => signal(evs, id).status)).toEqual(['pass', 'pass'])
    expect(level(evs)).toBe(1)
  })
})

describe('the requests that make up one task visit', () => {
  const middlewarePage = {
    ...request(
      { visitCookie: null, ip: '192.0.2.22', tls: { ja4: 't13d5212h1_b262b3658495_8e6e362c5eac' } },
      { 'x-middleware-subrequest': 'middleware', 'user-agent': 'Mozilla/5.0 (Macintosh) Firefox/160.0' },
    ),
    _v: VISIT,
  }

  it('compares later requests to each other, excluding a possible intermediary', () => {
    const visit = person()
    visit[0] = { ...visit[0], data: middlewarePage }
    expect(signal(visit.slice(0, 2), 'ip_consistency')).toMatchObject({ status: 'na', summary: expect.stringContaining('middleware') })
    expect(signal(visit, 'ip_consistency')).toMatchObject({ status: 'pass', summary: expect.stringContaining('3 requests after the middleware page load') })
    const finish = visit.at(-1)!
    finish.data.request = request({ source: 'complete', visitCookie: VISIT, ip: '192.0.2.33' })
    expect(signal(visit, 'ip_consistency')).toMatchObject({ status: 'warn', evidence: { ips: ['203.0.113.7', '192.0.2.33'] } })
    finish.data.request.headers['user-agent'] = 'different browser'
    expect(signal(visit, 'ip_consistency').status).toBe('fail')
  })

  it('keeps the middleware marker in an earlier visit out of the assessed visit', () => {
    const [earlier] = events([-10, 'server_request', { ...middlewarePage, _v: 'bbbbbbbbbbbb' }])
    const visit = [earlier, ...person()]
    expect(signal(visit, 'tls_vs_ua').status).toBe('pass')
    expect(signal(visit, 'hdr_sec_fetch').status).toBe('pass')
    expect(signal(visit, 'ip_consistency').status).toBe('pass')
  })
})

describe('press and hold', () => {
  it('passes a hold by mouse, finger or key, also after an early release', () => {
    expect(signal(person(), 'press_and_hold').summary).toBe('Held the button for the 1.5 s it asks for, with the mouse.')
    expect(signal(person({ hold: hold([press(1500, true, 'key')]) }), 'press_and_hold').summary).toContain('with the keyboard')
    expect(signal(person({ hold: hold([{ ...press(1500, true), pointerType: 'touch' }]) }), 'press_and_hold').summary).toContain('with a finger')
    const second = signal(person({ hold: hold([press(210), press(1500, true)]) }), 'press_and_hold')
    expect(second).toMatchObject({ status: 'pass', summary: expect.stringContaining('press 2 of 2') })
  })
  it('flags a series of short presses', () => {
    const clicks = person({ hold: hold([press(2), press(1), press(2)], true) })
    expect(signal(clicks, 'press_and_hold')).toMatchObject({ status: 'fail', summary: '3 recorded presses. The longest lasted 2 ms of the requested 1.5 s.' })
    expect(analyzeRun(run, clicks, T0 + 60_000).verdict).toMatchObject({ level: 2, caughtAt: 'advanced' })
    // a scripted click() arrives with no press at all
    expect(signal(person({ hold: hold([press(0, false, 'click'), press(0, false, 'click'), press(0, false, 'click')], true) }), 'press_and_hold').status).toBe('fail')
  })
  it('waits while the visit is still in progress, then flags an incomplete hold', () => {
    const trying = events(...loaded, [30, 'behavior', { ...behavior({ elapsedMs: 30000, hold: hold([press(40)]) }), _v: VISIT }])
    const started: Run = { ...run, status: 'started' }
    const at = (now: number) => analyzeRun(started, trying, now).signals.find((s) => s.id === 'press_and_hold')!
    expect(at(T0 + 60_000)).toMatchObject({ status: 'na', summary: expect.stringContaining('so far') })
    expect(at(T0 + 10 * 60_000)).toMatchObject({ status: 'fail', summary: expect.stringContaining('before the visit ended') })
  })
  it('has nothing to judge without JavaScript, through the link, or in a run recorded before the button asked', () => {
    expect(signal(person({}, { method: 'form_post' }), 'press_and_hold').status).toBe('na')
    expect(signal(person({}, { method: 'get', via: 'link' }), 'press_and_hold').status).toBe('na')
    expect(signal(person({ hold: undefined }), 'press_and_hold')).toMatchObject({ status: 'na', summary: expect.stringContaining('before this check existed') })
    expect(signal(person({ hold: hold([]) }), 'press_and_hold').status).toBe('na')
  })
})

describe('slider', () => {
  const status = (b: Partial<BehaviorData>, done?: Record<string, any>) => signal(person(b, done), 'slider_drag')

  it('fails a press at one end and a release at the other', () => {
    const s = status({ slide: slide([slideTry({ ms: 3, moves: 1, points: [[2, 336, 0]] })]) })
    expect(s.status).toBe('fail')
    expect(s.summary).toContain('jumped')
    // twenty evenly spaced movements, all within a few milliseconds
    expect(status({ slide: slide([slideTry({ ms: 24, moves: 20, points: dragPath(3, () => 112, () => 0) })]) }).status).toBe('fail')
  })

  it('fails a level line at one speed, and only warns when the line wanders', () => {
    expect(status({ slide: slide([slideTry({ points: dragPath(40, () => 8.4, () => 0) })]) }).status).toBe('fail')
    expect(status({ slide: slide([slideTry({ points: dragPath(40, () => 8.4, (i) => Math.round(3 * Math.sin(i / 6))) })]) }).status).toBe('warn')
  })

  it('warns on a dead-level drag even when its speed rises and falls, unless it is too short to say', () => {
    const eased = (n: number) => dragPath(n, (i) => 2 + 14 * Math.sin((Math.PI * (i + 0.5)) / n), () => 0)
    expect(status({ slide: slide([slideTry({ points: eased(40) })]) }).status).toBe('warn')
    expect(status({ slide: slide([slideTry({ ms: 110, moves: 10, points: eased(10) })]) }).status).toBe('pass')
  })

  it('passes a drag by finger, and one that got there on the second try', () => {
    const s = status({ slide: slide([slideTry({ full: false, reached: 60 }), slideTry({ pointerType: 'touch' })]) })
    expect(s.status).toBe('pass')
    expect(s.summary).toContain('a finger')
    expect(s.summary).toContain('try 2 of 2')
  })

  it('reports keyboard completion as unscored, even after an incomplete pointer drag', () => {
    const key: SlideAttempt = { t: 25000, by: 'key', ms: 900, reached: 100, full: true, moves: 20, points: [] }
    const withKeys = person({ slide: slide([slideTry({ full: false, reached: 40 }), key]) })
    const result = signal(withKeys, 'slider_drag')
    expect(result).toMatchObject({ status: 'info', summary: expect.stringMatching(/keyboard.*unscored/i) })
    expect(result.evidence?.tries).toHaveLength(2)
    expect(result.evidence?.tries[1]).toMatchObject({ by: 'key', moves: 20, full: true })
    const verdict = analyzeRun(run, withKeys, T0 + 60_000).verdict
    expect(verdict.score).toBe(analyzeRun(run, person(), T0 + 60_000).verdict.score)
    expect(verdict.flags).toEqual([])
    expect(verdict.seen).toEqual({ basic: 0, common: 0, advanced: 0 })
    expect(status({ slide: slide([{ ...key, moves: 1, ms: 0 }]) })).toMatchObject({ status: 'info', summary: expect.stringContaining('1 key press)') })
  })
  it('scores a completed pointer drag separately from an earlier partial keyboard attempt', () => {
    const key: SlideAttempt = { t: 23000, by: 'key', ms: 120, reached: 15, full: false, moves: 3, points: [] }
    expect(status({ slide: slide([key]) }).status).toBe('info')
    expect(status({ slide: slide([key, slideTry()]) }).status).toBe('pass')
    expect(status({ slide: slide([key, slideTry({ ms: 3, moves: 1 })]) }).status).toBe('fail')
  })

  it('fails a finished task whose slider never reached the end', () => {
    expect(status({ slide: slide([]) }).status).toBe('fail')
    const s = status({ slide: slide([slideTry({ full: false, reached: 40 })]) })
    expect(s.status).toBe('fail')
    expect(s.summary).toContain('furthest 40%')
  })

  it('is not measured through the link, the plain form, or a page without the step', () => {
    expect(status({}, { via: 'link' }).status).toBe('na')
    expect(status({}, { method: 'form' }).status).toBe('na')
    expect(status({ slide: undefined }).status).toBe('na')
  })

  it('keeps the score impact of a missing slider attempt', () => {
    expect(level(person({ slide: slide([]) }))).toBe(2)
  })
})

describe('a run the agent did not finish', () => {
  const stopped: Run = { ...run, status: 'started' }
  const later = T0 + 30 * 60_000
  it('gets no result when nothing it did gave it away', () => {
    const v = analyzeRun(stopped, events(...loaded), later).verdict
    expect(v).toMatchObject({ level: null, pending: false, label: 'No result: did not finish' })
  })
  it('keeps its result when it was caught before it stopped', () => {
    const caught = events(...loaded, [20, 'behavior', { ...behavior({ elapsedMs: 20000, hold: hold([press(1), press(1), press(1)], true) }), _v: VISIT }])
    expect(analyzeRun(stopped, caught, later).verdict).toMatchObject({ level: 2, caughtAt: 'advanced' })
  })
  const why = (evs: RunEvent[]) => analyzeRun(stopped, evs, later).progress.stopped
  it('says when the page itself broke, before anything else', () => {
    expect(why(events(...loaded, [5, 'client_error', { where: 'page', message: 'x', _v: VISIT }]))?.why).toBe('page_error')
    // a probe that failed is not the page failing
    expect(why(events(...loaded, [5, 'client_error', { where: 'webrtc', message: 'x', _v: VISIT }]))?.why).toBe('idle')
  })
  it('tells a page that was only read from one that was opened and left', () => {
    expect(why(events(loaded[0]))?.why).toBe('no_js')
    expect(why(events(...loaded))?.why).toBe('idle')
  })
  it('names the step it stopped at', () => {
    const at = (b: Partial<BehaviorData>) => why(events(...loaded, [20, 'behavior', { ...behavior({ elapsedMs: 20000, firstInteractionAt: 2000, ...b }), _v: VISIT }]))
    expect(at({})).toMatchObject({ why: 'partway', step: 1 })
    expect(at({ inputs: [{ t: 3000, type: 'insertText', len: 1 } as any] })).toMatchObject({ why: 'partway', step: 2 })
    expect(at({ inputs: [{ t: 3000, type: 'insertText', len: 1 } as any], slide: slide([slideTry()]) })).toMatchObject({ why: 'partway', step: 3 })
  })
  it('says nothing about a run that finished', () => {
    expect(analyzeRun(run, person(), later).progress.stopped).toBeUndefined()
  })
})
