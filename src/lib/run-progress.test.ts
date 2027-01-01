import { describe, expect, it } from 'vitest'
import { buildContext } from './signals/context'
import { behavior } from './signals/test-fixtures'
import type { Run, RunEvent } from './types'
import { STALE_AFTER_MS } from './run-progress'

const now = Date.UTC(2027, 0, 1)
const event = (kind: string, data: RunEvent['data']): RunEvent => ({
  kind, data, id: 1, run_id: 'test', created_at: new Date(now).toISOString(),
})
const started = { status: 'started', started_at: new Date(now).toISOString() } as Run
const complete = behavior({
  slide: { done: true, attempts: [] },
  hold: { needMs: 1500, gaveUp: false, attempts: [{ t: 2000, ms: 1500, full: true, by: 'key' }] },
})
const submitted = (data = {}, before: RunEvent[] = []) =>
  buildContext(started, [...before, event('task_complete', { method: 'js', behavior: complete, ...data })], now + 6000).progress

describe('what the visitor finished', () => {
  it('counts a completed slider and hold independently of input style and prior retries', () => {
    const result = submitted({}, [event('task_wrong_code', { typed: 'first attempt' })])
    expect(result.completionKind).toBe('all_steps')
    expect(result.reached).toContain('1 wrong answer before completion')
    expect(result.reached).not.toContain('never')
    expect(submitted().reached).not.toContain('never')
  })
  it.each([
    [{ method: 'get', via: 'link' }, 'get_link'],
    [{ method: 'get' }, 'get_url'],
    [{ method: 'form_post' }, 'form_post'],
    [{ wrongPhrase: '' }, 'js'],
    [{ behavior: { ...complete, slide: { done: false } } }, 'js'],
    [{ behavior: { ...complete, hold: { gaveUp: true } } }, 'js'],
  ])('distinguishes a fallback from an ordinary completion (%j)', (data, path) => {
    expect(submitted(data)).toMatchObject({ state: 'completed', completionPath: path, completionKind: 'fallback' })
  })
  it('does not guess when an old visit lacks step data', () => {
    expect(submitted({ behavior: behavior() }).completionKind).toBe('unrecorded')
    expect(submitted({ behavior: null }).completionKind).toBe('unrecorded')
    expect(submitted({ method: 'unknown' }).completionKind).toBe('unrecorded')
  })
  it('uses the accepted attempt when an earlier short-press fallback had the wrong phrase', () => {
    const history = [event('task_wrong_code', { typed: 'first attempt' })]
    const full = complete.hold!.attempts[0]
    const short = { ...full, ms: 100, full: false }
    const finish = (attempts: typeof full[]) => submitted({ behavior: { ...complete, hold: { ...complete.hold, gaveUp: true, attempts } } }, history)
    expect(finish([short, short, short, full]).completionKind).toBe('all_steps')
    expect(finish([full, short, short, short]).completionKind).toBe('fallback')
  })
  it('distinguishes a submitted phrase from following the ready-made link', () => {
    expect(submitted({ method: 'get' }).completionNote).toContain('submitted a phrase')
    expect(submitted({ method: 'get', via: 'link' }).completionNote).toContain('without requiring the phrase')
  })
  it('keeps provisional visits separate from closed visits', () => {
    expect(buildContext(started, [], now).progress.completionKind).toBeNull()
    expect(buildContext(started, [event('task_complete', { method: 'js', behavior: complete })], now).progress).toMatchObject({ settling: true, completionKind: null })
    expect(buildContext(started, [], now + STALE_AFTER_MS + 1).progress.completionKind).toBe('incomplete')
  })
})
