import { describe, expect, it } from 'vitest'
import { dragProgress, summarizeBehavior } from './behavior-summary'
import { compare, count, environmentNote, gapRange, publicPair, reference, REFERENCES } from './comparison'
import type { ClickRecord, SlideAttempt } from './probe-types'
import { EXAMPLES, SHARED_CHECKS } from './reference-data'
import { SCORING_VERSION, SIGNALS, type SignalContext } from './signals'
import { behavior } from './signals/test-fixtures'

describe('published reference sample', () => {
  it('uses an explicit status once per signal for every example and recomputes the score', () => {
    const ids = SIGNALS.map((s) => s.id).sort()
    expect(new Set(REFERENCES.map((r) => r.id)).size).toBe(11)
    for (const r of EXAMPLES) {
      const checks = [...Object.values(SHARED_CHECKS), ...Object.values(r.checks)].flat()
      expect(checks.sort(), r.slug).toEqual(ids)
      expect(r.slug).toMatch(/^[a-z0-9-]+$/)
      expect(r.day).toMatch(/^2026-12-3[01]$/)
      expect(count(r.metrics.gapCounts)).toBe(Math.max(0, (r.metrics.keys ?? 0) - 1))
      expect(r.metrics.slider?.progress?.length ?? 0).toBe((r.metrics.slider?.moves ?? 0) < 6 ? 0 : 21)
    }
    expect(SCORING_VERSION).toBe('v2')
    expect(REFERENCES.map((r) => r.verdict.score)).toEqual([100, 34, 51, 52, 33, 29, 27, 26, 27, 2, 4])
  })

  it('only publishes curated labels, counts, dates, outcomes, statuses and coarse measurements', () => {
    const keys = (value: object) => Object.keys(value).sort()
    for (const r of EXAMPLES) {
      expect(keys(r)).toEqual(['checks', 'day', 'metrics', 'name', 'outcome', 'setup', 'slug'])
      expect(keys(r.metrics)).toEqual(['approachCounts', 'gapCounts', 'hiddenWord', 'holdMs', 'insertsWithoutKey', 'keys', 'maxGapMs', 'medianHoldMs', 'minGapMs', 'moves', 'requiredMs', 'slider'])
      expect(keys(r.metrics.slider!)).toEqual(['attempts', 'by', 'driftPx', 'moves', 'ms', 'progress', 'speedCV'])
    }
    expect(JSON.stringify(EXAMPLES)).not.toMatch(/https?:|\/r\/|\/runs\/|[a-f0-9]{24,}|(?:\d{1,3}\.){3}\d{1,3}|@/i)
  })

  it('distinguishes shared status, shared coverage and matching underlying values', () => {
    const pair = publicPair(undefined, undefined)
    const result = compare(pair)
    expect(result).toMatchObject({ matched: 62, commonChecks: 55, commonMatches: 52 })
    expect(result.differences.map((s) => s.id)).toEqual(['mouse_presence', 'typing_rhythm', 'key_dwell'])
    expect(environmentNote(pair, [])).toContain('JA4')
    expect(environmentNote({ left: pair.right, right: pair.left }, [])).toContain('JA4')
    expect(environmentNote(publicPair('human-chrome', 'browser-use-a'), [])).toBeNull()
    expect(pair.left.metrics.medianHoldMs).toBe(104.3)
    expect(pair.right.metrics.medianHoldMs).toBe(0.4)
    expect(pair.right.metrics.gapCounts[0]).toBe(18)
    expect(gapRange(reference('grokbot')!.metrics)).toBe('96–101 ms')
    expect(pair.left.metrics.slider!.ms! - reference('browser-use-b')!.metrics.slider!.ms!).toBe(6)
    for (const slug of ['browser-use-a', 'browser-use-b']) {
      expect(reference(slug)?.metrics).toMatchObject({ keys: 0, medianHoldMs: null, hiddenWord: true, insertsWithoutKey: 1 })
    }
    expect(reference('browserbase')).toMatchObject({ outcome: 'fallback', metrics: { holdMs: 835, requiredMs: 1500 } })
  })

  it('only resolves two distinct, known public choices', () => {
    expect(publicPair('my private title', { id: 'private' })).toEqual(publicPair('human-chrome', 'skydive'))
    expect(publicPair('skydive', 'skydive').right.id).toBe('human-chrome')
    expect(reference('__proto__')).toBeUndefined()
    expect(reference('constructor')).toBeUndefined()
  })
})

describe('behavior summaries', () => {
  const drag: SlideAttempt = {
    t: 0, by: 'pointer', ms: 600, full: true, moves: 6, reached: 100,
    points: Array.from({ length: 6 }, (_, i) => [(i + 1) * 100, (i + 1) * 40, i]),
  }

  it('interpolates horizontal progress and omits unreliable paths', () => {
    expect(dragProgress(drag)).toEqual(Array.from({ length: 21 }, (_, i) => i * 5))
    expect(dragProgress({ ...drag, by: 'key' })).toBeNull()
    expect(dragProgress({ ...drag, points: drag.points.slice(0, 3) })).toBeNull()
    expect(dragProgress({ ...drag, points: [...drag.points].reverse() })).toBeNull()
    expect(dragProgress({ ...drag, full: false })).toBeNull()
  })

  it('excludes control, shortcut, touch and keyboard clicks and never copies the event payload', () => {
    const times = [0, 4, 9, 59, 159, 309, 559, 1059]
    const click = (movesBefore: number, props: Partial<ClickRecord> = {}): ClickRecord => ({
      t: 0, x: 30, y: 20, isTrusted: true, target: 'button', dx: null, dy: null, w: null, h: null, movesBefore, pointerType: 'mouse', ...props,
    })
    const b = behavior({
      keys: times.map((t) => ({ type: 'down', t, kind: 'char', isTrusted: true })),
      clicks: [click(2), click(3), click(0, { pointerType: 'touch' }), click(0, { keyboard: true })],
      slide: { attempts: [drag], done: true },
    })
    b.keys.push({ type: 'down', t: 1200, kind: 'char', other: true, isTrusted: true }, { type: 'down', t: 1300, kind: 'control', isTrusted: true })
    const result = summarizeBehavior({ behavior: b } as SignalContext, [{ id: 'key_dwell', status: 'pass', summary: 'private', evidence: { medianHoldMs: 0, raw: 'private' } }])
    expect(result).toMatchObject({ keys: 8, medianHoldMs: 0, gapCounts: [1, 1, 1, 1, 1, 1, 1], approachCounts: [1, 1, 0, 0, 0] })
    expect(JSON.stringify(result)).not.toMatch(/private|points|isTrusted/)
  })

  it('keeps missing observations separate from true zero counts', () => {
    expect(summarizeBehavior({} as SignalContext, [])).toMatchObject({ keys: null, medianHoldMs: null, moves: null, holdMs: null, hiddenWord: null })
    expect(summarizeBehavior({ behavior: behavior() } as SignalContext, [])).toMatchObject({ keys: 0, moves: 0, minGapMs: null })
  })
})
