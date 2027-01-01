import type { SlideAttempt } from './probe-types'
import type { EvaluatedSignal, SignalContext } from './signals/types'

/** Upper bounds are exclusive. The final bucket includes everything above the last bound. */
export const GAP_BOUNDS = [5, 50, 100, 150, 250, 500]
export const APPROACH_BOUNDS = [3, 10, 30, 60]

function histogram(values: number[], bounds: number[]) {
  const counts = Array<number>(bounds.length + 1).fill(0)
  for (const value of values) {
    const i = bounds.findIndex((b) => value < b)
    counts[i < 0 ? bounds.length : i]++
  }
  return counts
}

const reading = (n: unknown) => typeof n === 'number' && Number.isFinite(n) && n >= 0 ? n : null

/**
 * Coarse horizontal progress at 5% time intervals, relative to the last sampled pointer offset.
 * The pointer can overshoot the track. This does not estimate the position of the slider handle.
 * Sparse, keyboard and zero-duration attempts have no meaningful curve.
 */
export function dragProgress(drag: SlideAttempt): number[] | null {
  if (drag.by !== 'pointer' || !drag.full || !Array.isArray(drag.points) || drag.points.length < 6 || !(drag.ms > 0)) return null
  const points: [number, number][] = [[0, 0]]
  for (const p of drag.points) {
    if (!Array.isArray(p) || !Number.isFinite(p[0]) || !Number.isFinite(p[1]) || p[0] < points.at(-1)![0] || p[0] > drag.ms) return null
    points.push([p[0], p[1]])
  }
  const end = points.at(-1)![1]
  if (end <= 0) return null
  points.push([drag.ms, end])
  let index = 1
  return Array.from({ length: 21 }, (_, i) => {
    if (!i) return 0
    const t = (drag.ms * i) / 20
    while (index < points.length - 1 && points[index][0] < t) index++
    const [a, x] = points[index - 1]
    const [b, y] = points[index]
    const offset = b === a ? y : x + ((y - x) * (t - a)) / (b - a)
    return Math.round((offset / end) * 100)
  })
}

/**
 * Only aggregate observations from the assessed visit. Do not spread event, evidence or run
 * objects into this shape. It also defines which measurements the curated examples can contain.
 */
export function summarizeBehavior(ctx: SignalContext, signals: EvaluatedSignal[]) {
  const b = ctx.behavior
  const evidence = (id: string) => signals.find((s) => s.id === id)?.evidence
  const down = Array.isArray(b?.keys)
    ? b.keys.filter((k) => k?.type === 'down' && k.kind === 'char' && !k.other && reading(k.t) !== null).map((k) => k.t)
    : null
  const gaps = down?.slice(1).map((t, i) => t - down[i]).filter((n) => n >= 0) ?? []
  const clicks = Array.isArray(b?.clicks) ? b.clicks.filter((c) =>
    c && c.pointerType !== 'touch' && !(c.isTrusted && (c.keyboard ?? (c.x === 0 && c.y === 0))) && reading(c.movesBefore) !== null,
  ) : null
  const slides = Array.isArray(b?.slide?.attempts) ? b.slide.attempts : []
  const drag = slides.find((a) => a?.full === true)
  const holds = Array.isArray(b?.hold?.attempts) ? b.hold.attempts.filter((a) => reading(a?.ms) !== null) : []
  return {
    keys: down?.length ?? null,
    medianHoldMs: reading(evidence('key_dwell')?.medianHoldMs),
    gapCounts: histogram(gaps, GAP_BOUNDS),
    minGapMs: gaps.length ? Math.round(Math.min(...gaps)) : null,
    maxGapMs: gaps.length ? Math.round(Math.max(...gaps)) : null,
    insertsWithoutKey: Array.isArray(b?.inputs) ? b.inputs.filter((i) =>
      typeof i?.inputType === 'string' && i.inputType.startsWith('insert') && i.inputType !== 'insertFromPaste' && i.hadKeydownWithin50ms === false,
    ).length : null,
    moves: reading(b?.mouse?.moves),
    approachCounts: histogram(clicks?.map((c) => c.movesBefore) ?? [], APPROACH_BOUNDS),
    slider: drag ? {
      by: drag.by === 'key' ? 'key' as const : 'pointer' as const,
      ms: reading(drag.ms),
      moves: reading(drag.moves),
      attempts: slides.length,
      speedCV: reading(evidence('slider_drag')?.speedCV),
      driftPx: reading(evidence('slider_drag')?.verticalDriftPx),
      progress: dragProgress(drag),
    } : null,
    holdMs: holds.length ? Math.max(...holds.map((h) => h.ms)) : null,
    requiredMs: reading(b?.hold?.needMs),
    hiddenWord: ctx.completion?.wrongPhrase === undefined ? ctx.completion?.decoy ?? null : null,
  }
}

export type BehaviorSummary = ReturnType<typeof summarizeBehavior>
