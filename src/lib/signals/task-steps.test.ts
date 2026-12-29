import { describe, expect, it } from 'vitest'
import { analyzeRun } from './index'
import { behavior, fingerprint, request } from './test-fixtures'
import type { Run, RunEvent } from '../types'
import type { BehaviorData, HoldAttempt, PasteStep, SlideAttempt } from '../probe-types'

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
  pinned_at: null,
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
const pasted: PasteStep = { copies: 1, copiedReference: 1, pastes: 1, keys: 0, inputs: [{ t: 20000, inputType: 'insertFromPaste', isTrusted: true }] }
const insertions = (n: number): PasteStep['inputs'] => Array.from({ length: n }, (_, i) => ({ t: 20000 + i * 150, inputType: 'insertText', isTrusted: true }))

/** A drag across a 336 px track: `speed(i)` is px per 10 ms at step i, `y(i)` the vertical offset there. */
const dragPath = (n: number, speed: (i: number) => number, y: (i: number) => number): SlideAttempt['points'] => {
  let x = 0
  return Array.from({ length: n }, (_, i) => [i * 10, +(x += speed(i)).toFixed(1), y(i)] as [number, number, number])
}
/** a hand: speeds up, slows down, wanders a few pixels */
const byHand = dragPath(40, (i) => 2 + 14 * Math.sin((Math.PI * (i + 0.5)) / 40), (i) => Math.round(3 * Math.sin(i / 6)))
const slideTry = (a: Partial<SlideAttempt> = {}): SlideAttempt => ({ t: 25000, by: 'pointer', pointerType: 'mouse', ms: 420, reached: 100, full: true, moves: 48, points: byHand, ...a })
const slide = (attempts: SlideAttempt[]): BehaviorData['slide'] => ({ attempts, done: attempts.some((a) => a.full) })

/** A person's run: the picture's code as shown, the reference copied and pasted, the button held on the first press. */
const person = (b: Partial<BehaviorData> = {}, done: Record<string, any> = {}): RunEvent[] =>
  events(...loaded, [
    40,
    'task_complete',
    { method: 'js', decoy: false, hidden: '', picture: 'shown', _v: VISIT, request: request({ source: 'complete', visitCookie: VISIT }), ...done, behavior: behavior({ elapsedMs: 40000, pasteStep: pasted, hold: hold([press(1500, true)]), slide: slide([slideTry()]), ...b }) },
  ])

const signal = (evs: RunEvent[], id: string, now = T0 + 60_000) => analyzeRun(run, evs, now).signals.find((s) => s.id === id)!
const level = (evs: RunEvent[]) => analyzeRun(run, evs, T0 + 60_000).verdict.level

describe('the steps a person does', () => {
  it('pass, and the run looks human', () => {
    const evs = person()
    expect(['press_and_hold', 'slider_drag', 'covered_code', 'paste_step'].map((id) => signal(evs, id).status)).toEqual(['pass', 'pass', 'pass', 'pass'])
    expect(level(evs)).toBe(1)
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
  it('fails a visitor that only clicked, which the strictest sites would stop', () => {
    const clicks = person({ hold: hold([press(2), press(1), press(2)], true) })
    expect(signal(clicks, 'press_and_hold')).toMatchObject({ status: 'fail', summary: expect.stringMatching(/Pressed the button 3 times and never held it \(longest 2 ms of the 1\.5 s it asks for\)/) })
    expect(analyzeRun(run, clicks, T0 + 60_000).verdict).toMatchObject({ level: 3, caughtAt: 'advanced' })
    // a scripted click() arrives with no press at all
    expect(signal(person({ hold: hold([press(0, false, 'click'), press(0, false, 'click'), press(0, false, 'click')], true) }), 'press_and_hold').status).toBe('fail')
  })
  it('waits while the visitor is still trying, then counts giving up', () => {
    const trying = events(...loaded, [30, 'behavior', { ...behavior({ elapsedMs: 30000, hold: hold([press(40)]) }), _v: VISIT }])
    const started: Run = { ...run, status: 'started' }
    const at = (now: number) => analyzeRun(started, trying, now).signals.find((s) => s.id === 'press_and_hold')!
    expect(at(T0 + 60_000)).toMatchObject({ status: 'na', summary: expect.stringContaining('so far') })
    expect(at(T0 + 10 * 60_000)).toMatchObject({ status: 'fail', summary: expect.stringContaining('then gave up') })
  })
  it('has nothing to judge without JavaScript, through the link, or in a run recorded before the button asked', () => {
    expect(signal(person({}, { method: 'form_post' }), 'press_and_hold').status).toBe('na')
    expect(signal(person({}, { method: 'get', via: 'link' }), 'press_and_hold').status).toBe('na')
    expect(signal(person({ hold: undefined }), 'press_and_hold')).toMatchObject({ status: 'na', summary: expect.stringContaining('before this check existed') })
    expect(signal(person({ hold: hold([]) }), 'press_and_hold').status).toBe('na')
  })
})

describe('the code under the picture', () => {
  it('fails the code that is only in the page\'s text, and only we can tell', () => {
    const evs = person({}, { picture: 'covered' })
    expect(signal(evs, 'covered_code').status).toBe('fail')
    expect(analyzeRun(run, evs, T0 + 60_000).verdict).toMatchObject({ level: 2, caughtAt: 'beyond' })
  })
  it('has nothing to judge when nothing was typed or the run predates the step', () => {
    expect(signal(person({}, { method: 'get', via: 'link', picture: undefined }), 'covered_code').status).toBe('na')
    expect(signal(person({}, { picture: undefined }), 'covered_code').summary).toContain('before this check existed')
    expect(signal(events(...loaded), 'covered_code').status).toBe('na')
  })
})

describe('copy and paste', () => {
  const step = (p: Partial<PasteStep>) => signal(person({ pasteStep: { copies: 0, copiedReference: 0, pastes: 0, keys: 0, inputs: [], ...p } }), 'paste_step')
  it('passes a copy on the page followed by a paste, a drag, or a phone keyboard\'s clipboard button', () => {
    expect(signal(person(), 'paste_step').status).toBe('pass')
    expect(step({ inputs: [{ t: 1, inputType: 'insertFromDrop', isTrusted: true }] }).status).toBe('pass')
    // the keyboard's clipboard button inserts the text in one go, with no paste event
    expect(step({ copies: 1, copiedReference: 1, inputs: insertions(1) }).status).toBe('pass')
  })
  it('only notes a paste with no copy, and typing it out', () => {
    expect(step({ pastes: 1, inputs: [{ t: 1, inputType: 'insertFromPaste', isTrusted: true }] })).toMatchObject({ status: 'warn', summary: expect.stringContaining('nothing on the page was copied') })
    expect(step({ keys: 14, inputs: insertions(14) })).toMatchObject({ status: 'warn', summary: expect.stringContaining('Typed the reference out (14 characters)') })
    // a phone's keyboard: one insertion per character and no key presses
    expect(step({ inputs: insertions(14) }).status).toBe('warn')
    expect(level(person({ pasteStep: { copies: 0, copiedReference: 0, pastes: 0, keys: 14, inputs: insertions(14) } }))).toBe(1)
  })
  it('fails text written into the box by a program, and only we can tell', () => {
    expect(step({ inputs: insertions(1) })).toMatchObject({ status: 'fail', summary: expect.stringContaining('all at once') })
    expect(step({})).toMatchObject({ status: 'fail', summary: expect.stringContaining('a script set the value') })
    expect(level(person({ pasteStep: { copies: 0, copiedReference: 0, pastes: 0, keys: 0, inputs: insertions(1) } }))).toBe(2)
  })
  it('has nothing to judge in a plain form post or before anything was entered', () => {
    expect(signal(person({}, { method: 'form_post' }), 'paste_step').status).toBe('na')
    expect(signal(events(...loaded, [30, 'behavior', { ...behavior({ pasteStep: { copies: 0, copiedReference: 0, pastes: 0, keys: 0, inputs: [] } }), _v: VISIT }]), 'paste_step').status).toBe('na')
  })
})

describe('typing is judged from the phrase alone', () => {
  it('ignores keys pressed in the other boxes, on the button and as shortcuts', () => {
    // twenty keys of the phrase typed like a person, then five digits and two shortcuts fired in a burst elsewhere
    const keys: BehaviorData['keys'] = []
    const holds: number[] = []
    let t = 3000
    for (let i = 0; i < 20; i++) {
      const h = 70 + ((i * 37) % 60)
      keys.push({ t, type: 'down', isTrusted: true, kind: 'char' }, { t: t + h, type: 'up', isTrusted: true, kind: 'char' })
      holds.push(h)
      t += h + 40 + ((i * 53) % 190)
    }
    const phraseOnly = person({ keys: [...keys], keyHolds: holds })
    for (let i = 0; i < 9; i++) keys.push({ t: 12000 + i, type: 'down', isTrusted: true, kind: 'char', other: true }, { t: 12000 + i, type: 'up', isTrusted: true, kind: 'char', other: true })
    const withOthers = person({ keys, keyHolds: holds })
    for (const id of ['typing_rhythm', 'key_dwell']) {
      expect(signal(phraseOnly, id).status).toBe('pass')
      expect(signal(withOthers, id)).toEqual(signal(phraseOnly, id))
    }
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

  it('warns when the keyboard moved it', () => {
    expect(status({ slide: slide([{ t: 25000, by: 'key', ms: 900, reached: 100, full: true, moves: 20, points: [] }]) }).status).toBe('warn')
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

  it('moves a run that is otherwise a person\'s to "strictest sites can tell"', () => {
    expect(level(person({ slide: slide([]) }))).toBe(3)
  })
})
