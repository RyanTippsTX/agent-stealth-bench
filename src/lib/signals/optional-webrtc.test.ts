import { describe, expect, it } from 'vitest'
import type { Run, RunEvent } from '../types'
import { analyzeRun } from './index'
import { buildContext, RECORD_CLOSES_MS } from './context'
import { behavior, fingerprint, request } from './test-fixtures'

const at = (ms: number) => new Date(ms).toISOString()
const finish = 10_000
const visit = 'aaaaaaaaaaaa'
const run: Run = {
  id: 'r', user_id: 'u', number: 1, title: 'Task', notes: null, status: 'completed',
  prompt: '', prompt_template: '', token: 'a'.repeat(36), task_code: 'AMBER FALCON RIDGE 42',
  created_at: at(0), started_at: at(0), completed_at: at(finish), position: null, archived_at: null,
}

function event(ms: number, kind: string, data: Record<string, unknown>): RunEvent {
  return { id: ms, run_id: run.id, kind, data: { ...data, _v: visit }, created_at: at(ms) }
}

function completed(webrtcRequested?: boolean) {
  return [
    event(0, 'server_request', { ...request() }),
    event(150, 'js_beacon', { _req: request({ source: 'event' }) }),
    event(300, 'fingerprint', { ...fingerprint() }),
    event(finish, 'task_complete', {
      method: 'js', request: request({ source: 'complete' }),
      behavior: behavior({ final: true, elapsedMs: finish }),
      ...(webrtcRequested === undefined ? {} : { webrtcRequested }),
    }),
  ]
}

const answer = (delay: number) => event(finish + delay, 'webrtc', {
  supported: true, srflx: ['198.51.100.8'], candidates: { host: 0, srflx: 1, relay: 0, other: 0 },
  ended: 'answered', ms: 600, _req: request({ source: 'event', ip: '198.51.100.8' }),
})

describe('an optional WebRTC reading at completion', () => {
  it('finishes immediately when skipped, with no score or coverage penalty', () => {
    const result = analyzeRun(run, completed(false), finish + 1)
    expect(result.progress.state).toBe('completed')
    expect(result.verdict.pending).toBe(false)
    const rtc = result.signals.filter((s) => s.id.startsWith('webrtc_'))
    expect(rtc.map((s) => s.status)).toEqual(['na', 'na'])
    expect(result.verdict.flags.some((f) => f.id.startsWith('webrtc_'))).toBe(false)
    // An older run with no answer eventually settled. Its score should be unchanged.
    const old = analyzeRun(run, completed(), finish + RECORD_CLOSES_MS + 1)
    expect(result.verdict).toEqual(old.verdict)
  })

  it('keeps a skipped reading and its request out of an already settled result', () => {
    const before = completed(false)
    const after = [...before, answer(200)]
    expect(buildContext(run, after, finish + 300).webrtc).toBeNull()
    expect(analyzeRun(run, after, finish + 300).signals).toEqual(analyzeRun(run, before, finish + 1).signals)
  })

  it('waits for a delayed check-in on a scripted submission even when WebRTC is off', () => {
    const noBeacon = completed(false).filter((e) => e.kind !== 'js_beacon')
    const waiting = analyzeRun(run, noBeacon, finish + 1)
    expect(waiting.progress.state).toBe('in_progress')
    expect(waiting.verdict.score).toBeNull()
    const beacon = event(finish + 200, 'js_beacon', { _req: request({ source: 'event' }) })
    const settled = analyzeRun(run, [...noBeacon, beacon], finish + 201)
    expect(settled.progress.state).toBe('completed')
    expect(settled.verdict).toEqual(analyzeRun(run, completed(false), finish + 1).verdict)
    const missing = analyzeRun(run, noBeacon, finish + RECORD_CLOSES_MS)
    expect(missing.progress.state).toBe('completed')
    expect(missing.verdict.flags.some((f) => f.id === 'js_executes')).toBe(true)
  })

  it('ignores duplicate reports once the result is final, including within five seconds', () => {
    const initial = completed(false)
    const extra = [
      event(finish + 100, 'js_beacon', { _req: request({ source: 'event', ip: '198.51.100.7' }) }),
      event(finish + 200, 'fingerprint', { ...fingerprint({ webdriver: true }) }),
    ]
    const before = analyzeRun(run, initial, finish + 1)
    const after = analyzeRun(run, [...initial, ...extra], finish + 300)
    expect(after.signals).toEqual(before.signals)
    expect(after.verdict).toEqual(before.verdict)
  })

  it.each([true, undefined])('waits for a requested or legacy reading (%s) only inside the closing window', (requested) => {
    const events = completed(requested)
    expect(buildContext(run, events, finish + 1).settling).toBe(true)
    const onTime = buildContext(run, [...events, answer(200)], finish + 300)
    expect(onTime.webrtc?.srflx).toEqual(['198.51.100.8'])
    expect(onTime.settling).toBe(false)
    const failed = event(finish + 200, 'client_error', { where: 'webrtc' })
    expect(buildContext(run, [...events, failed], finish + 300).settling).toBe(false)
    const late = buildContext(run, [...events, answer(RECORD_CLOSES_MS + 1)], finish + RECORD_CLOSES_MS + 2)
    expect(late.webrtc).toBeNull()
    expect(late.settling).toBe(false)
  })

  it('still waits for a missing fingerprint and late voices when the network check was skipped', () => {
    const events = completed(false)
    expect(buildContext(run, events.filter((e) => e.kind !== 'fingerprint'), finish + 1).settling).toBe(true)
    events.at(-1)!.data.behavior = behavior({ voices: { total: 0, local: 0, names: [], changedAt: null }, elapsedMs: 1500 })
    expect(buildContext(run, events, finish + 1).settling).toBe(true)
    const last = event(finish + 500, 'behavior', { ...behavior({ final: true }) })
    expect(buildContext(run, [...events, last], finish + 600).settling).toBe(false)
  })
})
