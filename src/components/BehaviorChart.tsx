import type { BehaviorSummary } from '~/lib/behavior-summary'
import { APPROACH_BOUNDS, GAP_BOUNDS } from '~/lib/behavior-summary'
import { count, gapRange, VIEWS, type View } from '~/lib/comparison'

export interface Series {
  name: string
  metrics: BehaviorSummary
}

export const VIEW_NAME = { typing: 'Typing', slider: 'Slider', mouse: 'Mouse' }
const TITLE = { typing: 'Time between key presses', slider: 'Pointer travel during the drag', mouse: 'Movement before each click' }
const TEXT = ['text-signal', 'text-violet-300']
const FILL = ['bg-signal', 'bg-violet-300']

export function ChartSwitch({ view, onChange }: { view: View; onChange: (value: View) => void }) {
  return (
    <div className="inline-flex rounded-lg border border-ink-700 bg-ink-950 p-1" role="group" aria-label="Behavior to compare">
      {VIEWS.map((key) => (
        <button
          key={key}
          type="button"
          data-chart-view={key}
          aria-pressed={view === key}
          onClick={() => onChange(key)}
          className="cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium text-ink-300 hover:text-ink-100 aria-pressed:bg-ink-700 aria-pressed:text-white"
        >
          {VIEW_NAME[key]}
        </button>
      ))}
    </div>
  )
}

const ms = (n: number | null | undefined) => n == null ? 'Unavailable' : `${n} ms`

function primary(m: BehaviorSummary, view: View): [string, string] {
  if (view === 'slider') return [ms(m.slider?.ms), m.slider?.by === 'key' ? 'keyboard slide' : 'drag time']
  if (view === 'mouse') return [m.moves == null ? 'Unavailable' : String(m.moves), 'mouse moves']
  if (m.keys === 0) return ['0', 'character key presses']
  return [ms(m.medianHoldMs), 'median key hold']
}

function detail(m: BehaviorSummary, view: View) {
  if (view === 'slider') {
    const d = m.slider
    if (!d) return 'No completed slider attempt was recorded.'
    if (d.by === 'key') return 'Completed using the keyboard. There is no pointer path to plot.'
    const parts = [d.moves != null && `${d.moves} move events`, d.driftPx != null && `${d.driftPx} px vertical range`, d.attempts > 1 && `${d.attempts} attempts`]
    return parts.filter(Boolean).join(' · ') + (d.progress ? '' : ' · Too few samples for a path')
  }
  if (view === 'mouse') {
    const n = count(m.approachCounts)
    if (n === 0) return m.moves == null ? 'No mouse readings were recorded.' : 'No mouse or pen clicks to compare.'
    return `${m.approachCounts[0]} of ${n} click${n === 1 ? '' : 's'} preceded by fewer than 3 moves.`
  }
  const n = count(m.gapCounts)
  if (m.keys === null) return 'No keyboard readings were recorded.'
  if (!n) return m.insertsWithoutKey ? 'Text appeared without a matching key press.' : 'Too few character key presses to measure gaps.'
  return `${m.gapCounts[0]} of ${n} gaps under 5 ms · Range ${gapRange(m)}`
}

function Bins({ runs, view }: { runs: Series[]; view: 'typing' | 'mouse' }) {
  const typing = view === 'typing'
  const bounds = typing ? GAP_BOUNDS : APPROACH_BOUNDS
  const labels = [`<${bounds[0]}`, ...bounds.slice(1).map((b, i) => `${bounds[i]}–${b - 1}`), `${bounds.at(-1)}+`]
  const data = runs.map(({ metrics: m }) => typing ? m.gapCounts : m.approachCounts)
  const max = Math.max(...data.flat())
  if (!max) return null
  return (
    <div>
      <div className="flex h-40 gap-1 border-b border-ink-600 bg-[linear-gradient(to_bottom,var(--color-ink-700)_1px,transparent_1px)] bg-[size:100%_25%]">
        {labels.map((label, i) => (
          <div key={label} className="flex min-w-0 flex-1 items-end justify-center gap-0.5 sm:gap-1.5">
            {data.map((bins, j) => (
              <div key={j} className={`relative w-[35%] max-w-9 rounded-t-sm ${FILL[j]}`}
                style={{ height: `${(bins[i] / max) * 82}%` }}
                aria-label={`${runs[j].name}, ${label} ${typing ? 'ms' : 'moves'}, ${bins[i]} ${typing ? 'gaps' : 'clicks'}`}
                role="img"
              >
                {bins[i] > 0 && <span className={`absolute bottom-full left-1/2 -translate-x-1/2 pb-1 font-mono text-xs ${TEXT[j]}`}>{bins[i]}</span>}
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="mt-2 flex gap-1 text-center text-[10px] font-medium tracking-tight text-ink-300 tabular-nums sm:text-xs" aria-hidden>
        {labels.map((label) => <span key={label} className="min-w-0 flex-1 leading-snug">{label.replace('–', '–\u200b')}</span>)}
      </div>
      <p className="mt-2 text-center text-xs text-ink-400">{typing ? 'Gaps by duration in milliseconds' : 'Clicks by number of moves in the preceding second'}</p>
    </div>
  )
}

function DragPlot({ runs }: { runs: Series[] }) {
  const curves = runs.map((r) => r.metrics.slider?.progress)
  if (!curves.some(Boolean)) return null
  const values = curves.flatMap((c) => c ?? [])
  const min = Math.min(0, ...values)
  const max = Math.max(100, ...values)
  const y = (n: number) => 160 - 160 * ((n - min) / (max - min))
  return (
    <figure>
      <div className="relative my-3 ml-10 mr-1 h-44">
        <svg className="h-full w-full overflow-visible" preserveAspectRatio="none" viewBox="0 0 480 160" role="img"
          aria-label={runs.map((run, i) => {
            const curve = curves[i]
            return curve ? `${run.name} reached ${curve[10]}% of its final horizontal offset halfway through the drag.` : `${run.name} has no path.`
          }).join(' ')}
        >
          {[0, 25, 50, 75, 100].map((n) => (
            <g key={n} stroke="var(--color-ink-700)" strokeWidth="1">
              <path vectorEffect="non-scaling-stroke" d={`M0 ${y(n)}H480`} />
              <path vectorEffect="non-scaling-stroke" d={`M${4.8 * n} 0V160`} strokeDasharray="3 4" />
            </g>
          ))}
          {curves.map((curve, j) => curve && (
            <polyline key={j} fill="none" stroke="currentColor" className={TEXT[j]} strokeWidth="3"
              strokeDasharray={j ? '7 5' : undefined} strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke"
              points={curve.map((v, i) => `${(i * 480) / (curve.length - 1)},${y(v)}`).join(' ')} />
          ))}
        </svg>
        {[0, 50, 100].map((n) => (
          <span key={n} style={{ top: `${(y(n) / 160) * 100}%` }} className="absolute right-full -translate-y-1/2 pr-2 font-mono text-[11px] text-ink-400">{n}%</span>
        ))}
      </div>
      <div className="ml-10 flex justify-between text-xs text-ink-400"><span>Press</span><span>Halfway in time</span><span>Release</span></div>
      <figcaption className="mt-3 text-xs leading-relaxed text-ink-400">Horizontal pointer offset as a percentage of the final sample. Each drag uses its own time scale. A steeper line means faster movement within that drag.</figcaption>
    </figure>
  )
}

/** One series for private run details, two for comparisons. Never download event streams to draw these charts. */
export function BehaviorChart({ runs, view }: { runs: Series[]; view: View }) {
  const hasPlot = runs.some(({ metrics: m }) => view === 'slider'
    ? !!m.slider?.progress
    : count(view === 'typing' ? m.gapCounts : m.approachCounts) > 0)
  return (
    <div data-behavior-chart={view} className="space-y-5">
      <div className={`grid gap-x-4 gap-y-3 ${runs.length > 1 ? 'grid-cols-2' : ''}`}>
        {runs.map(({ name, metrics }, i) => {
          const [value, unit] = primary(metrics, view)
          return (
            <div key={i} className="min-w-0">
              <p className={`flex items-center gap-2 text-sm font-medium ${TEXT[i]}`}>
                <span aria-hidden className={`w-5 shrink-0 border-t-[3px] ${i ? 'border-dashed' : ''} border-current`} />
                <span className="truncate" title={name}>{name}</span>
              </p>
              <div className="mt-2 flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <strong className="font-display text-xl font-semibold tracking-tight tabular-nums sm:text-3xl">{value}</strong>
                <span className="text-xs text-ink-300">{unit}</span>
              </div>
              <p className="mt-1 text-xs leading-relaxed text-ink-300">{detail(metrics, view)}</p>
            </div>
          )
        })}
      </div>
      {hasPlot && <div>
        <p className="mb-4 text-sm font-medium text-ink-200">{TITLE[view]}</p>
        {view === 'slider' ? <DragPlot runs={runs} /> : <Bins runs={runs} view={view} />}
      </div>}
    </div>
  )
}
