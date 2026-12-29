import { describe, expect, it } from 'vitest'
import { CAUGHT_AT, REACH_ORDER, RESULT_LEVELS, SITE_REACH, STEALTH_BAND, SIGNALS, SIGNALS_BY_ID, computeVerdict, enoughAlone, meterNotches, pendingVerdict, scoreWorking, stealthScore, type EvaluatedSignal, type SignalStatus } from './index'

/** Every scored signal passing, except the ones named. */
function signals(flagged: Record<string, SignalStatus> = {}): EvaluatedSignal[] {
  for (const id of Object.keys(flagged)) if (!SIGNALS_BY_ID[id]) throw new Error(`no such signal: ${id}`)
  return SIGNALS.map((s) => ({ id: s.id, status: flagged[s.id] ?? (s.weight ? 'pass' : 'info'), summary: '' }))
}
const verdict = (flagged: Record<string, SignalStatus> = {}) => computeVerdict(signals(flagged))
const level = (flagged: Record<string, SignalStatus> = {}) => verdict(flagged).level

describe('the registry', () => {
  it('says who runs each check, and covers every kind of site', () => {
    for (const s of SIGNALS) expect(REACH_ORDER, s.id).toContain(s.reach)
    for (const reach of SITE_REACH) expect(SIGNALS.some((s) => s.reach === reach && s.weight > 0), reach).toBe(true)
    // what no site checks is recorded and never scored
    for (const s of SIGNALS) if (s.reach === 'beyond') expect(s.weight, s.id).toBe(0)
  })
  it('names four results, best first', () => {
    expect(RESULT_LEVELS.map((r) => r.level)).toEqual([1, 2, 3, 4])
    expect(RESULT_LEVELS.map((r) => r.caughtAt)).toEqual([null, 'advanced', 'common', 'basic'])
  })
})

describe('a run with nothing against it', () => {
  it('has no result before anything was observed', () => {
    expect(computeVerdict(SIGNALS.map((s) => ({ id: s.id, status: 'na' as const, summary: '' })))).toMatchObject({ level: null, label: 'Not run yet', measured: 0 })
  })
  it('looks human when every check passes', () => {
    expect(verdict()).toMatchObject({ level: 1, label: 'Looks human', caughtAt: null, flags: [], deciding: [], seen: { basic: 0, common: 0, advanced: 0 } })
  })
  it('still looks human with one small tell, which no site would act on', () => {
    const v = verdict({ task_timing: 'warn' })
    expect(v.level).toBe(1)
    expect(v.flags.map((f) => f.id)).toEqual(['task_timing'])
    expect(v.deciding).toEqual([])
    // two weak hints of different kinds are still short of what the strictest sites act on
    expect(level({ task_timing: 'warn', window_geometry: 'warn' })).toBe(1)
  })
  it('ignores checks that came back without a verdict', () => {
    expect(level({ fp_canvas: 'info', webrtc_available: 'info', typing_rhythm: 'info', key_dwell: 'na' })).toBe(1)
  })
})

describe('who would catch a run', () => {
  it('counts nothing that no site checks, whatever it reports', () => {
    const v = verdict({ decoy_word: 'fail', other_visits: 'fail' })
    expect(v).toMatchObject({ level: 1, label: 'Looks human', caughtAt: null, flags: [] })
    expect(v.seen).toEqual({ basic: 0, common: 0, advanced: 0 })
  })
  it('the strictest sites: one clear tell that only they look for', () => {
    expect(verdict({ mouse_path: 'fail' })).toMatchObject({ level: 2, caughtAt: 'advanced' })
    // or one moderate tell from a wider check, which a bot-protection product would not act on alone
    expect(verdict({ typing_rhythm: 'fail' })).toMatchObject({ level: 2, caughtAt: 'advanced' })
    expect(verdict({ mouse_presence: 'fail' })).toMatchObject({ level: 2, caughtAt: 'advanced' })
  })
  it('many sites: one strong tell, or two moderate ones, among the checks bot protection runs', () => {
    expect(verdict({ honeypot_field: 'fail' })).toMatchObject({ level: 3, caughtAt: 'common' })
    expect(verdict({ tls_vs_ua: 'fail' })).toMatchObject({ level: 3, caughtAt: 'common' })
    expect(verdict({ typing_rhythm: 'fail', mouse_presence: 'fail' })).toMatchObject({ level: 3, caughtAt: 'common' })
    // an address in a data center is a basic check, but one a basic filter does not act on alone
    expect(verdict({ ip_reputation: 'fail' })).toMatchObject({ level: 3, caughtAt: 'common' })
    expect(level({ ip_reputation: 'warn' })).toBe(1)
  })
  it('nearly every site: a conclusive basic tell, or basic tells that add up', () => {
    expect(verdict({ webdriver: 'fail' })).toMatchObject({ level: 4, caughtAt: 'basic' })
    expect(verdict({ ua_bot_keyword: 'fail' })).toMatchObject({ level: 4, caughtAt: 'basic' })
    expect(verdict({ js_executes: 'fail', hdr_accept_language: 'fail' })).toMatchObject({ level: 4, caughtAt: 'basic' })
    expect(level({ js_executes: 'fail' })).toBe(3)
  })
  it('a conclusive tell counts only for the sites that run that check', () => {
    expect(level({ agent_ui: 'fail' })).toBe(2)
    expect(level({ event_trust: 'fail' })).toBe(3)
    expect(level({ webdriver: 'fail' })).toBe(4)
    for (const f of verdict({ agent_ui: 'fail', event_trust: 'fail' }).flags) expect(f.conclusive).toBe(true)
  })
  it('uses the documented thresholds', () => {
    expect(CAUGHT_AT).toEqual({ basic: 6, common: 4, advanced: 3 })
  })
})

describe('what the result is made of', () => {
  it('does not average a clear tell away: passing every other check changes nothing', () => {
    const few: EvaluatedSignal[] = [
      { id: 'typing_rhythm', status: 'fail', summary: '' },
      { id: 'key_dwell', status: 'fail', summary: '' },
    ]
    expect(computeVerdict(few).level).toBe(3)
    expect(level({ typing_rhythm: 'fail', key_dwell: 'fail' })).toBe(3)
  })
  it('lists what the site that caught the run would have seen, widest checks first', () => {
    const v = verdict({ pointer_press: 'fail', typing_rhythm: 'fail', key_dwell: 'fail', window_geometry: 'warn', decoy_word: 'fail' })
    expect(v.level).toBe(3)
    expect(v.seen).toEqual({ basic: 0, common: 7, advanced: 11 })
    expect(v.deciding.map((f) => f.id)).toEqual(['typing_rhythm', 'key_dwell', 'window_geometry'])
    expect(v.flags.map((f) => f.id)).toEqual(['typing_rhythm', 'key_dwell', 'window_geometry', 'pointer_press'])
    expect(v.flags.find((f) => f.id === 'window_geometry')).toMatchObject({ status: 'warn', points: 1, reach: 'common', conclusive: false })
  })
})

/**
 * The first runs against real tools (2026-12-28), as the checks they tripped. Each line is what the
 * stored run produced; the level is what the benchmark is expected to say about it.
 */
describe('the first real runs', () => {
  it('a person, on Chrome, Safari and an iPhone: looks human', () => {
    expect(level()).toBe(1)
    // touch input leaves the mouse and key-hold checks with nothing to judge
    expect(level({ mouse_path: 'na', pointer_press: 'na', key_dwell: 'na', plugins: 'na' })).toBe(1)
  })
  it('stock Playwright with headless Chrome: nearly every site can tell', () => {
    expect(level({ ua_headless: 'fail', webdriver: 'fail', headless_js: 'fail', honeypot_field: 'fail', mouse_presence: 'fail', typing_rhythm: 'fail', cdp_detected: 'warn' })).toBe(4)
  })
  it('the same script in a hosted stealth browser: many sites can tell, from how the page was used', () => {
    const v = verdict({ honeypot_field: 'fail', mouse_presence: 'fail', typing_rhythm: 'fail', scroll_behavior: 'fail', pointer_press: 'warn', click_precision: 'warn', task_timing: 'warn', decoy_word: 'fail' })
    expect(v).toMatchObject({ level: 3, caughtAt: 'common' })
    expect(v.seen.basic).toBe(0)
  })
  it('a vendor cloud browser on a home address: many sites can tell', () => {
    expect(level({ mouse_presence: 'fail', typing_rhythm: 'fail', key_dwell: 'fail', pointer_press: 'fail', window_geometry: 'warn' })).toBe(3)
  })
  it("a hosted agent in a stealth browser: many sites can tell", () => {
    expect(level({ mouse_presence: 'fail', typing_rhythm: 'fail', click_precision: 'warn', decoy_word: 'fail' })).toBe(3)
  })
  it("an agent extension in a person's own browser: many sites can tell, from its typing alone", () => {
    expect(level({ typing_rhythm: 'fail', key_dwell: 'fail', mouse_presence: 'warn' })).toBe(3)
    // typing like a person would leave one partial tell, short of what any site acts on
    expect(level({ mouse_presence: 'warn' })).toBe(1)
  })
})

describe('a run that is still going', () => {
  it('has no result yet, whatever has been flagged so far', () => {
    const v = pendingVerdict(verdict({ webdriver: 'fail' }))
    expect(v).toMatchObject({ level: null, pending: true, label: 'In progress', caughtAt: null, deciding: [] })
    // what was flagged so far is still listed
    expect(v.flags.map((f) => f.id)).toEqual(['webdriver'])
    // and a visit with nothing flagged yet is not called human
    expect(pendingVerdict(verdict())).toMatchObject({ level: null, pending: true })
  })
  it('is not pending once worked out', () => {
    expect(verdict().pending).toBe(false)
    expect(verdict({ webdriver: 'fail' }).pending).toBe(false)
  })
})

describe('what one fail is enough for', () => {
  const alone = (id: string) => enoughAlone(SIGNALS_BY_ID[id])
  it('agrees with the result a lone fail gets', () => {
    const levelOf = { basic: 4, common: 3, advanced: 2 } as const
    for (const s of SIGNALS) {
      if (!s.weight || s.reach === 'beyond') continue
      const a = enoughAlone(s)
      expect(level({ [s.id]: 'fail' }), s.id).toBe(a ? levelOf[a] : 1)
    }
  })
  it('names the widest kind of site, which is not always the one that runs the check', () => {
    expect(alone('webdriver')).toBe('basic')
    expect(alone('ip_reputation')).toBe('common') // a basic check, but a basic filter does not act on it alone
    expect(alone('typing_rhythm')).toBe('advanced')
    expect(alone('hdr_accept')).toBe(null)
    expect(alone('decoy_word')).toBe(null) // no site runs it, so it is not scored
    expect(alone('fp_canvas')).toBe(null) // not scored
  })
})

describe('the stealth score', () => {
  const score = (flagged: Record<string, SignalStatus> = {}) => verdict(flagged).score
  it('is 100 with nothing flagged and has none without a result', () => {
    expect(score()).toBe(100)
    expect(computeVerdict(SIGNALS.map((s) => ({ id: s.id, status: 'na' as const, summary: '' }))).score).toBeNull()
    expect(pendingVerdict(verdict({ ua_bot_keyword: 'fail' })).score).toBeNull()
  })
  it('stays in the range its result sets, so the two never disagree', () => {
    expect(STEALTH_BAND).toEqual({ 1: [61, 100], 2: [41, 60], 3: [21, 40], 4: [0, 20] })
    for (const flagged of [{}, { task_timing: 'warn' }, { mouse_path: 'fail' }, { honeypot_field: 'fail' }, { ip_reputation: 'fail' }, { ua_bot_keyword: 'fail' }] as Record<string, SignalStatus>[]) {
      const v = verdict(flagged)
      const [lo, hi] = STEALTH_BAND[v.level!]
      expect(v.score, JSON.stringify(flagged)).toBeGreaterThanOrEqual(lo)
      expect(v.score, JSON.stringify(flagged)).toBeLessThanOrEqual(hi)
    }
    // every scored check failing at once is the bottom of the scale
    expect(score(Object.fromEntries(SIGNALS.filter((s) => s.weight).map((s) => [s.id, 'fail' as const])))).toBe(0)
  })
  it('falls with what was flagged, inside one result', () => {
    // looks human: a small tell takes it down, and it stays above 60
    expect(score({ task_timing: 'warn' })).toBeLessThan(100)
    expect(score({ task_timing: 'warn', window_geometry: 'warn' })).toBeLessThan(score({ task_timing: 'warn' })!)
    // caught by the strictest sites: a second tell that only they look for lowers it within 41 to 60
    const one = verdict({ mouse_path: 'fail' })
    const two = verdict({ mouse_path: 'fail', slider_drag: 'fail' })
    expect([one.level, two.level]).toEqual([2, 2])
    expect(one.score).toBe(60)
    expect(two.score).toBeLessThan(one.score!)
  })
  it('is what was the bot risk, turned over: 100 less the old number', () => {
    // the old number rose from the bottom of a band that started at 0, 40, 60 and 80
    const risk = (lo: number, hi: number, part: number) => Math.max(lo, Math.min(hi, Math.round(lo + part * (hi + 1 - lo))))
    for (let total = 0; total <= 2.5; total += 0.5) expect(stealthScore(1, null, total)).toBe(100 - risk(0, 39, total / CAUGHT_AT.advanced))
    for (const [level, caughtAt, lo, hi] of [[2, 'advanced', 40, 59], [3, 'common', 60, 79], [4, 'basic', 80, 100]] as const)
      for (let total = CAUGHT_AT[caughtAt]; total <= 200; total += 0.5) {
        const over = total - CAUGHT_AT[caughtAt]
        expect(stealthScore(level, caughtAt, total), `${caughtAt} ${total}`).toBe(100 - risk(lo, hi, over / (over + 8)))
      }
  })
  it('fills a meter of five notches, 20 points each, with likely humans on the top two', () => {
    expect([null, 0, 1, 20, 21, 40, 41, 60, 61, 70, 80, 81, 100].map(meterNotches)).toEqual([0, 1, 1, 1, 2, 2, 3, 3, 4, 4, 4, 5, 5])
    // a run that looks human can drop to four notches: 2.5 points flagged is 67
    expect(stealthScore(1, null, 2.5)).toBe(67)
  })
  it('never rises when more is flagged', () => {
    for (const [level, caughtAt] of [[1, null], [2, 'advanced'], [3, 'common'], [4, 'basic']] as const) {
      let last = 101
      for (let total = caughtAt ? CAUGHT_AT[caughtAt] : 0; total <= (caughtAt ? 200 : 2.5); total += 0.5) {
        const n = stealthScore(level, caughtAt, total)
        expect(n).toBeLessThanOrEqual(last)
        last = n
      }
    }
  })
})

describe('the working shown for a score', () => {
  it('adds up to the score, whatever the result', () => {
    for (const flagged of [{}, { task_timing: 'warn' }, { mouse_presence: 'warn' }, { mouse_path: 'fail' }, { honeypot_field: 'fail', mouse_path: 'fail' }, { ua_bot_keyword: 'fail' }] as Record<string, SignalStatus>[]) {
      const v = verdict(flagged)
      const w = scoreWorking(v)!
      expect(w.start - w.lost, JSON.stringify(flagged)).toBe(v.score)
    }
    expect(scoreWorking(pendingVerdict(verdict()))).toBeNull()
  })
  it('says what the points were counted against', () => {
    expect(scoreWorking(verdict())).toMatchObject({ start: 100, lost: 0, lostWhy: 'Nothing was flagged' })
    // half of what the strictest sites act on takes off half of the 40 points a run that looks human has
    expect(scoreWorking(verdict({ mouse_presence: 'warn' }))).toEqual({ start: 100, startWhy: 'No kind of site would act', lost: 20, lostWhy: '1.5 points flagged: 50% of the 3 that sites with strict bot protection act on, so 50% of this 40-point range' })
    expect(scoreWorking(verdict({ mouse_path: 'fail' }))).toMatchObject({ start: 60, startWhy: 'Caught by sites with strict bot protection', lost: 0, lostWhy: 'Nothing flagged beyond what it took to be caught' })
    expect(scoreWorking(verdict({ honeypot_field: 'fail', mouse_path: 'fail' }))).toMatchObject({ start: 40, startWhy: 'Caught by sites with standard bot protection' })
  })
})
