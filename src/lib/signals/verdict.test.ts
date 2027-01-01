import { describe, expect, it } from 'vitest'
import { STALE_AFTER_MS } from '../run-progress'
import type { Run } from '../types'
import { buildContext, RECORD_CLOSES_MS } from './context'
import {
  CAUGHT_AT,
  REACH_ORDER,
  RESULT_LEVELS,
  SCORED_SIGNAL_COUNT,
  SCORING_VERSION,
  SIGNALS,
  SIGNALS_BY_ID,
  SITE_REACH,
  STEALTH_BAND,
  analyzeContext,
  analyzeRun,
  computeVerdict,
  enoughAlone,
  isScoredCheck,
  meterNotches,
  pendingVerdict,
  scoreCoverage,
  scoreWorking,
  stealthScore,
  unfinishedVerdict,
  type EvaluatedSignal,
  type SignalStatus,
} from './index'
import { liveEvents } from './live'
import { fingerprint, request } from './test-fixtures'

/** Every scored signal passing, except the ones named. */
function signals(flagged: Record<string, SignalStatus> = {}): EvaluatedSignal[] {
  for (const id of Object.keys(flagged)) if (!SIGNALS_BY_ID[id]) throw new Error(`no such signal: ${id}`)
  return SIGNALS.map((s) => ({ id: s.id, status: flagged[s.id] ?? (s.weight ? 'pass' : 'info'), summary: '' }))
}
const verdict = (flagged: Record<string, SignalStatus> = {}) => computeVerdict(signals(flagged))
const level = (flagged: Record<string, SignalStatus> = {}) => verdict(flagged).level

describe('scoring registry and coverage', () => {
  it('has unique checks, includes every rule set and counts only checks that can score', () => {
    expect(SCORING_VERSION).toBe('v2')
    expect(new Set(SIGNALS.map((s) => s.id)).size).toBe(SIGNALS.length)
    for (const s of SIGNALS) {
      expect(REACH_ORDER, s.id).toContain(s.reach)
      expect([0, 1, 2, 3, 4, 5], s.id).toContain(s.weight)
      if (s.reach === 'beyond') expect(s.weight, s.id).toBe(0)
    }
    for (const reach of SITE_REACH) expect(SIGNALS.some((s) => s.reach === reach && s.weight > 0), reach).toBe(true)
    expect(SCORED_SIGNAL_COUNT).toBe(SIGNALS.filter((s) => s.weight > 0 && s.reach !== 'beyond').length)
    expect(SCORED_SIGNAL_COUNT).toBeLessThan(SIGNALS.length)
    expect(verdict().measured).toBe(SCORED_SIGNAL_COUNT)
  })

  it('withholds the result when there is no measured check', () => {
    const readings: EvaluatedSignal[] = [
      { id: 'webdriver', status: 'na', summary: '' },
      { id: 'typing_rhythm', status: 'info', summary: '' },
      { id: 'fp_canvas', status: 'pass', summary: '' },
      { id: 'other_visits', status: 'fail', summary: '' },
      { id: 'unknown', status: 'warn', summary: '' },
    ]
    expect(computeVerdict(readings)).toMatchObject({ level: null, score: null, measured: 0, flags: [] })
    expect(computeVerdict([])).toMatchObject({ level: null, score: null, measured: 0 })
  })

  it('excludes missing and informational readings from coverage and from points', () => {
    const v = verdict({ typing_rhythm: 'info', key_dwell: 'na', slider_drag: 'info', web_bot_auth: 'info', decoy_word: 'fail', other_visits: 'fail' })
    expect(v).toMatchObject({ level: 1, score: 100, caughtAt: null, flags: [], measured: SCORED_SIGNAL_COUNT - 3 })
    expect(v.seen).toEqual({ basic: 0, common: 0, advanced: 0 })
    expect(scoreCoverage(v)).toContain(`Measured ${v.measured} of ${SCORED_SIGNAL_COUNT} scored checks. 3 were missing`)
    expect(scoreCoverage(verdict({ mouse_path: 'na' }))).toContain('1 was missing')
    expect(scoreCoverage(verdict())).toBe(`Measured ${SCORED_SIGNAL_COUNT} of ${SCORED_SIGNAL_COUNT} scored checks.`)
  })

  it('does not let passes offset points from other checks', () => {
    const few: EvaluatedSignal[] = [
      { id: 'typing_rhythm', status: 'fail', summary: '' },
      { id: 'key_dwell', status: 'fail', summary: '' },
    ]
    const all = verdict({ typing_rhythm: 'fail', key_dwell: 'fail' })
    expect(computeVerdict(few)).toMatchObject({ level: 3, measured: 2, score: all.score, seen: all.seen })
  })
})

describe('nested benchmark rules', () => {
  it('names each result by the number of rule sets triggered', () => {
    expect(SITE_REACH).toEqual(['basic', 'common', 'advanced'])
    expect(CAUGHT_AT).toEqual({ basic: 6, common: 4, advanced: 3 })
    expect(RESULT_LEVELS.map((r) => r.level)).toEqual([1, 2, 3, 4])
    expect(RESULT_LEVELS.map((r) => r.caughtAt)).toEqual([null, 'advanced', 'common', 'basic'])
    expect(RESULT_LEVELS.map((r) => r.label)).toEqual(['No rule sets triggered', '1 rule set triggered', '2 rule sets triggered', '3 rule sets triggered'])
  })

  it('keeps flags visible below all thresholds', () => {
    expect(verdict()).toMatchObject({ level: 1, caughtAt: null, flags: [], deciding: [], score: 100 })
    const v = verdict({ task_timing: 'warn', window_geometry: 'warn' })
    expect(v.level).toBe(1)
    expect(v.flags.map((f) => f.id)).toEqual(['window_geometry', 'task_timing'])
    expect(v.deciding).toEqual([])
  })

  it('triggers only Full for a three-point check or a failure exclusive to Full', () => {
    for (const id of ['mouse_path', 'typing_rhythm', 'mouse_presence', 'agent_ui']) {
      expect(verdict({ [id]: 'fail' }), id).toMatchObject({ level: 2, caughtAt: 'advanced' })
    }
  })

  it('triggers Extended and Full at four points, including points carried over from Core', () => {
    for (const id of ['honeypot_field', 'tls_vs_ua', 'ip_reputation', 'js_executes', 'event_trust']) {
      expect(verdict({ [id]: 'fail' }), id).toMatchObject({ level: 3, caughtAt: 'common' })
    }
    expect(level({ typing_rhythm: 'fail', mouse_presence: 'fail' })).toBe(3)
    expect(level({ ip_reputation: 'warn' })).toBe(1)
  })

  it('triggers Core at six points, or on one weight-5 failure even at five points', () => {
    expect(verdict({ js_executes: 'fail', hdr_accept: 'fail' })).toMatchObject({ level: 4, caughtAt: 'basic', seen: { basic: 6 } })
    expect(verdict({ webdriver: 'fail' })).toMatchObject({ level: 4, caughtAt: 'basic', seen: { basic: 5 }, score: 20 })
    expect(verdict({ ua_bot_keyword: 'fail' })).toMatchObject({ level: 4, caughtAt: 'basic' })
    expect(verdict({ webdriver: 'warn' })).toMatchObject({ level: 1, caughtAt: null, seen: { basic: 2.5 }, score: 87 })
  })

  it('only counts each check in sets that include it, once per set', () => {
    const v = verdict({ pointer_press: 'fail', typing_rhythm: 'fail', key_dwell: 'fail', window_geometry: 'warn', decoy_word: 'fail' })
    expect(v.level).toBe(3)
    expect(v.seen).toEqual({ basic: 0, common: 7, advanced: 11 })
    expect(v.deciding.map((f) => f.id)).toEqual(['typing_rhythm', 'key_dwell', 'window_geometry'])
    expect(v.flags.map((f) => f.id)).toEqual(['typing_rhythm', 'key_dwell', 'window_geometry', 'pointer_press'])
    expect(v.flags.find((f) => f.id === 'window_geometry')).toMatchObject({ status: 'warn', points: 1, reach: 'common', conclusive: false })
  })

  it('matches the single-failure explanation for every check', () => {
    for (const def of SIGNALS) {
      const v = verdict({ [def.id]: 'fail' })
      expect(v.caughtAt, def.id).toBe(enoughAlone(def))
      expect(v.flags.length, def.id).toBe(isScoredCheck(def) ? 1 : 0)
    }
    expect(enoughAlone(SIGNALS_BY_ID.webdriver)).toBe('basic')
    expect(enoughAlone(SIGNALS_BY_ID.ip_reputation)).toBe('common')
    expect(enoughAlone(SIGNALS_BY_ID.typing_rhythm)).toBe('advanced')
    expect(enoughAlone(SIGNALS_BY_ID.hdr_accept)).toBeNull()
    expect(enoughAlone(SIGNALS_BY_ID.web_bot_auth)).toBeNull()
  })
})

/** Regression cases based on the checks reported by early visits, independent of operator identity. */
describe('previously observed combinations', () => {
  it('keeps missing touch-inapplicable checks out of the result', () => {
    expect(level({ mouse_path: 'na', pointer_press: 'na', key_dwell: 'na', plugins: 'na' })).toBe(1)
  })
  it('triggers all sets for multiple browser automation markers', () => {
    expect(level({ ua_headless: 'fail', webdriver: 'fail', headless_js: 'fail', honeypot_field: 'fail', mouse_presence: 'fail', typing_rhythm: 'fail', cdp_detected: 'warn' })).toBe(4)
  })
  it('triggers two sets for accumulated input flags without a Core flag', () => {
    const v = verdict({ honeypot_field: 'fail', mouse_presence: 'fail', typing_rhythm: 'fail', scroll_behavior: 'fail', pointer_press: 'warn', click_precision: 'warn', task_timing: 'warn', decoy_word: 'fail' })
    expect(v).toMatchObject({ level: 3, caughtAt: 'common' })
    expect(v.seen.basic).toBe(0)
    expect(level({ mouse_presence: 'fail', typing_rhythm: 'fail', key_dwell: 'fail', pointer_press: 'fail', window_geometry: 'warn' })).toBe(3)
    expect(level({ mouse_presence: 'fail', typing_rhythm: 'fail', click_precision: 'warn', decoy_word: 'fail' })).toBe(3)
    expect(level({ typing_rhythm: 'fail', key_dwell: 'fail', mouse_presence: 'warn' })).toBe(3)
    expect(level({ mouse_presence: 'warn' })).toBe(1)
  })
})

describe('the experimental Stealth Score', () => {
  it('uses a small progressive deduction below three points', () => {
    expect([0, 0.5, 1, 1.5, 2, 2.5].map((points) => stealthScore(1, null, points))).toEqual([100, 99, 98, 95, 92, 87])
    expect(verdict({ mouse_presence: 'warn' })).toMatchObject({ score: 95, level: 1 })
    expect(verdict({ task_timing: 'warn' })).toMatchObject({ score: 98, level: 1 })
    expect(verdict({ mouse_presence: 'warn', task_timing: 'warn' })).toMatchObject({ score: 87, level: 1 })
    expect(verdict({ mouse_presence: 'warn', typing_rhythm: 'warn' })).toMatchObject({ score: 60, level: 2 })
  })

  it('keeps the established bands, thresholds and deductions above a threshold', () => {
    expect(STEALTH_BAND).toEqual({ 1: [61, 100], 2: [41, 60], 3: [21, 40], 4: [0, 20] })
    for (const [level, reach, lo, hi] of [[2, 'advanced', 41, 60], [3, 'common', 21, 40], [4, 'basic', 0, 20]] as const) {
      let previous: number = hi
      for (let total = CAUGHT_AT[reach]; total <= 200; total += 0.5) {
        const extra = total - CAUGHT_AT[reach]
        const n = stealthScore(level, reach, total)
        expect(n, `${reach} ${total}`).toBe(Math.max(lo, hi - Math.round((hi + 1 - lo) * extra / (extra + 8))))
        expect(n).toBeLessThanOrEqual(previous)
        previous = n
      }
    }
    expect(verdict(Object.fromEntries(SIGNALS.map((s) => [s.id, 'fail' as const]))).score).toBe(0)
  })

  it('keeps the number of triggered sets, label, score band and arithmetic in agreement', () => {
    // Mix Core, Extended and Full outcomes around the thresholds and the weight-5 shortcut.
    const statuses = ['pass', 'warn', 'fail'] as const
    for (const webdriver of statuses) for (const hdr_accept of statuses) for (const typing_rhythm of statuses) for (const mouse_path of statuses) {
      const v = verdict({ webdriver, hdr_accept, typing_rhythm, mouse_path })
      const triggered = SITE_REACH.filter((r) => v.seen[r] >= CAUGHT_AT[r] || webdriver === 'fail')
      const result = RESULT_LEVELS[triggered.length]
      expect(v).toMatchObject({ level: result.level, label: result.label, caughtAt: triggered[0] ?? null })
      const [lo, hi] = STEALTH_BAND[result.level]
      expect(v.score).toBeGreaterThanOrEqual(lo)
      expect(v.score).toBeLessThanOrEqual(hi)
      const w = scoreWorking(v)!
      expect(w.start).toBe(hi)
      expect(w.start - w.lost).toBe(v.score)
    }
  })

  it('explains both the subthreshold deduction and the extra points in a triggered band', () => {
    expect(scoreWorking(verdict())).toMatchObject({ start: 100, lost: 0, lostWhy: 'No scored warnings or failures.' })
    expect(scoreWorking(verdict({ mouse_presence: 'warn' }))).toMatchObject({ start: 100, lost: 5, lostWhy: expect.stringContaining('2 × 1.5²') })
    expect(scoreWorking(verdict({ webdriver: 'fail' }))).toMatchObject({ start: 20, lost: 0, lostWhy: expect.stringContaining('5 total points') })
    expect(scoreWorking(verdict({ honeypot_field: 'fail', mouse_path: 'fail' }))).toMatchObject({
      start: 40, lost: 5, startWhy: 'Extended was the first set triggered.', lostWhy: expect.stringContaining('7 total − 4 = 3 extra'),
    })
  })

  it('fills the meter by score, reserving zero lit notches for a missing result', () => {
    expect([null, 0, 1, 20, 21, 40, 41, 60, 61, 70, 80, 81, 100].map(meterNotches)).toEqual([0, 1, 1, 1, 2, 2, 3, 3, 4, 4, 4, 5, 5])
  })
})

describe('results only after a run closes', () => {
  it('retains provisional readings without publishing a score or threshold decision', () => {
    for (const settling of [false, true]) {
      const v = pendingVerdict(verdict({ webdriver: 'fail' }), settling)
      expect(v).toMatchObject({ level: null, score: null, pending: true, label: 'In progress', caughtAt: null, deciding: [] })
      expect(v.flags.map((f) => f.id)).toEqual(['webdriver'])
      expect(scoreWorking(v)).toBeNull()
    }
    expect(pendingVerdict(verdict())).toMatchObject({ level: null, score: null, pending: true })
    expect(scoreWorking(unfinishedVerdict(verdict()))).toBeNull()
  })

  it('uses the same visit context for the analysis entry points at the timeout and record boundaries', () => {
    const now = Date.UTC(2026, 0, 15, 18)
    const at = new Date(now).toISOString()
    const run: Run = {
      id: 'live', user_id: 'test', number: 1, title: '', notes: null, token: '', task_code: '', status: 'started', prompt: '',
      prompt_template: '', created_at: at, started_at: at, completed_at: null, position: null, archived_at: null,
    }
    const events = liveEvents({ page: request(), jsRan: true, beacon: request(), pixels: ['img'], fingerprint: fingerprint({ webdriver: true }), behavior: null }, now)
    const check = (elapsed: number) => {
      const ctx = buildContext(run, events, now + elapsed)
      const a = analyzeContext(ctx)
      expect(a).toEqual(analyzeRun(run, events, now + elapsed))
      return a
    }
    expect(check(STALE_AFTER_MS).verdict).toMatchObject({ pending: true, level: null, score: null })
    expect(check(STALE_AFTER_MS + 1).verdict).toMatchObject({ pending: false, level: 4 })

    events.push({ id: events.length + 1, run_id: run.id, created_at: at, kind: 'task_complete', data: { method: 'js' } })
    const settling = check(RECORD_CLOSES_MS - 1)
    expect(settling.progress.settling).toBe(true)
    expect(settling.verdict).toMatchObject({ pending: true, level: null, score: null })
    expect(check(RECORD_CLOSES_MS).verdict).toMatchObject({ pending: false, level: 4 })
  })
})
