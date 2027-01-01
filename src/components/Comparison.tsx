import { Link } from '@tanstack/react-router'
import { useState } from 'react'
import { compare, environmentNote, personalComparisons, REFERENCES, type ComparisonRun, type Pair, type View } from '~/lib/comparison'
import { COMPLETION_LABEL } from '~/lib/run-progress'
import { SCORED_SIGNAL_COUNT, SCORING_VERSION, SIGNALS, SIGNALS_BY_CATEGORY, type SignalDef } from '~/lib/signals'
import type { DashboardRun } from '~/server/data.functions'
import { BehaviorChart, ChartSwitch } from './BehaviorChart'
import { useLastBaseline } from './BaselineReturn'
import { SignalExplainer } from './SignalExplainer'
import { STATUS_STYLE, StatusGlyph } from './Status'

function Picker({ run, side, choices, onPick }: {
  run: ComparisonRun
  side: 'left' | 'right'
  choices: ComparisonRun[]
  onPick: (id: string) => void
}) {
  const a = side === 'left'
  return (
    <div className="min-w-0">
      <label className="flex items-center gap-3">
        <span className={`grid size-7 shrink-0 place-items-center rounded-lg font-mono text-sm ${a ? 'bg-signal/10 text-signal' : 'bg-violet-400/10 text-violet-300'}`}>{a ? 'A' : 'B'}</span>
        <select className="input min-w-0 cursor-pointer truncate" data-compare={side} value={run.id} aria-label={a ? 'First run' : 'Second run'} onChange={(e) => onPick(e.target.value)}>
          {(['personal', 'example'] as const).map((kind) => {
            const options = choices.filter((c) => c.origin === kind)
            if (!options.length) return null
            return (
              <optgroup key={kind} label={kind === 'personal' ? 'Your runs' : 'Public examples'}>
                {options.map((c) => <option value={c.id} key={c.id}>{c.name}{kind === 'personal' ? ` · ${c.setup.split(' · ')[0]}` : ''}</option>)}
              </optgroup>
            )
          })}
        </select>
      </label>
      <p className="mt-2 pl-10 text-xs leading-relaxed text-ink-300">
        {run.setup}
        <span aria-hidden> · </span>
        <span className={run.outcome === 'all_steps' ? 'text-ink-200' : 'text-warn'} data-comparison-outcome={run.outcome}>{COMPLETION_LABEL[run.outcome]}</span>
        {run.origin === 'personal' && <Link to="/runs/$runId" params={{ runId: run.id }} className="ml-2 text-signal hover:underline">Open run ↗</Link>}
      </p>
    </div>
  )
}

const grid = 'grid grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)] items-center gap-2 px-3 py-3 sm:px-5'
function ComparisonSignal({ def, pair }: { def: SignalDef; pair: Pair }) {
  const [open, setOpen] = useState(false)
  return (
    <li data-compared-signal={def.id}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className={`${grid} w-full cursor-pointer text-left text-sm hover:bg-ink-800`}>
        <span className="flex items-baseline gap-1.5 text-ink-200"><span aria-hidden className="text-ink-400">{open ? '−' : '+'}</span>{def.name}</span>
        {[pair.left, pair.right].map((r) => {
          const status = r.status[def.id] ?? 'na'
          return <span key={r.id} className={`flex items-center justify-center gap-1 text-center text-xs font-medium sm:text-sm ${STATUS_STYLE[status].text}`}>
            <span className="sr-only">{r.name}</span><span aria-hidden className="hidden sm:inline-flex"><StatusGlyph status={status} /></span>{STATUS_STYLE[status].label}
          </span>
        })}
      </button>
      {open && <div className="bg-ink-950/50 px-4 py-4 sm:px-10"><SignalExplainer def={def} showTitle={false} /></div>}
    </li>
  )
}

function SignalComparison({ pair, differences }: { pair: Pair; differences: SignalDef[] }) {
  const [diffOnly, setDiffOnly] = useState(true)
  const rows = [
    ['Longest hold', (r: ComparisonRun) => {
      const { holdMs, requiredMs } = r.metrics
      return holdMs === null ? 'Unavailable' : `${holdMs}${requiredMs ? ' / ' + requiredMs : ''} ms`
    }],
    ['Hidden word', (r: ComparisonRun) => r.metrics.hiddenWord === null ? 'Unavailable' : r.metrics.hiddenWord ? 'Included' : 'Omitted'],
    ['Scored checks evaluated', (r: ComparisonRun) => `${r.verdict.measured} / ${SCORED_SIGNAL_COUNT}`],
    ['Rule sets', (r: ComparisonRun) => r.verdict.label],
    ['Stealth Score', (r: ComparisonRun) => r.verdict.score == null ? 'Unavailable' : `${r.verdict.score} / 100`],
  ] as const
  return (
    <div className="border-t border-ink-700">
      <div className={`${grid} text-xs font-semibold sm:text-sm`}>
        <h3 className="font-display text-base">Task &amp; results</h3>
        <span className="truncate text-center text-signal">{pair.left.name}</span>
        <span className="truncate text-center text-violet-300">{pair.right.name}</span>
      </div>
      <dl className="divide-y divide-ink-800">
        {rows.map(([label, value]) => (
          <div key={label} className={`${grid} text-xs text-ink-300 sm:text-sm`}>
            <dt>{label}</dt>
            {[pair.left, pair.right].map((r) => <dd key={r.id} className="text-center text-ink-200 tabular-nums">{value(r)}</dd>)}
          </div>
        ))}
      </dl>
      <p className="px-3 pb-4 text-xs leading-relaxed text-ink-300 sm:px-5">
        The page accepts the phrase with or without an extra word hidden in its markup. This experiment is unscored.
        The experimental Stealth Score summarizes evidence here. Each website has its own policies.{' '}
        <Link to="/methodology" className="text-signal hover:underline">Scoring method {SCORING_VERSION} →</Link>
      </p>
      <div className="flex flex-wrap items-center justify-between gap-2 border-y border-ink-700 bg-ink-850 px-3 py-3 sm:px-5">
        <h3 className="font-display font-semibold" aria-live="polite">{diffOnly ? differences.length : SIGNALS.length} signal{diffOnly && differences.length === 1 ? '' : 's'}</h3>
        <label className="flex cursor-pointer items-center gap-2 text-sm text-ink-200">
          <input type="checkbox" className="size-4 accent-signal" checked={diffOnly} onChange={(e) => setDiffOnly(e.target.checked)} data-diff-only />
          Show differences only
        </label>
      </div>
      {diffOnly && !differences.length && <p className="p-5 text-sm text-ink-300">All signal statuses match. The measurements behind them may still differ.</p>}
      {SIGNALS_BY_CATEGORY.map((group) => {
        const rows = group.signals.filter((def) => !diffOnly || differences.includes(def))
        if (!rows.length) return null
        return (
          <div key={group.category}>
            <div className={`${grid} border-b border-ink-800 text-xs font-medium`}>
              <h4 className="text-ink-300">{group.label}</h4>
              <span className="truncate text-center text-signal">{pair.left.name}</span>
              <span className="truncate text-center text-violet-300">{pair.right.name}</span>
            </div>
            <ul className="divide-y divide-ink-800">{rows.map((def) => <ComparisonSignal key={def.id} def={def} pair={pair} />)}</ul>
          </div>
        )
      })}
    </div>
  )
}

export function Comparison({ pair, onPair, view, onView, own = [], personal = [] }: {
  pair: Pair
  onPair: (next: Pair) => void
  view: View
  onView: (next: View) => void
  own?: DashboardRun[]
  personal?: ComparisonRun[]
}) {
  const { left, right } = pair
  const { matched, commonChecks, commonMatches, differences } = compare(pair)
  const environment = environmentNote(pair, own)
  const choices = [...personal, ...REFERENCES]
  const pick = (side: 'left' | 'right', id: string) => {
    const run = choices.find((c) => c.id === id)
    if (!run) return
    const other = side === 'left' ? 'right' : 'left'
    onPair(run.id === pair[other].id ? { left: right, right: left } : { ...pair, [side]: run })
  }
  const panel = <SignalComparison pair={pair} differences={differences} />
  return (
    <div className="card overflow-hidden" data-comparison>
      <div className="grid gap-4 border-b border-ink-700 bg-ink-850/60 p-4 sm:p-5 md:grid-cols-2">
        <Picker side="left" run={left} choices={choices} onPick={(id) => pick('left', id)} />
        <Picker side="right" run={right} choices={choices} onPick={(id) => pick('right', id)} />
      </div>
      <div className="space-y-5 p-4 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-xl" aria-live="polite">
            <h3 className="font-display text-xl font-semibold tracking-tight" data-status-match>{matched} of {SIGNALS.length} signal statuses matched</h3>
            <p className="mt-1 text-sm leading-relaxed text-ink-300">
              {environment && <>{environment}{' '}</>}
              {commonChecks ? `Of the ${commonChecks} scored checks evaluated in both visits, ${commonMatches} matched.` : 'No scored checks were evaluated in both visits.'}
            </p>
          </div>
          <ChartSwitch view={view} onChange={onView} />
        </div>
        {(left.outcome !== 'all_steps' || right.outcome !== 'all_steps') &&
          <p className="rounded-lg border border-warn/25 bg-warn/5 px-3 py-2 text-sm text-warn">Step coverage is limited. Compare measurements that both visits recorded. A skipped step can leave evidence missing.</p>}
        <BehaviorChart runs={[left, right]} view={view} />
      </div>
      {personal.length ? (
        <details className="border-t border-ink-700">
          <summary className="cursor-pointer px-5 py-4 text-sm font-medium text-signal">Compare task results and signals · {differences.length} status differences</summary>
          {panel}
        </details>
      ) : panel}
    </div>
  )
}

export function PersonalComparison({ runs, selected }: { runs: DashboardRun[]; selected?: string }) {
  const personal = personalComparisons(runs)
  const baseline = useLastBaseline()
  const [ids, setIds] = useState<string[]>([])
  const [view, setView] = useState<View>('typing')
  if (!personal.length) return null
  const find = (id?: string) => [...personal, ...REFERENCES].find((r) => r.id === id)
  const right = find(ids[1]) ?? find(selected) ?? personal[0]
  const other = personal.find((r) => r.id === baseline?.runId && r.id !== right.id) ?? personal.find((r) => r.id !== right.id)
  const left = find(ids[0]) ?? other ?? REFERENCES[baseline?.runId === right.id ? 1 : 0]
  const pair = { left: left.id === right.id ? other ?? REFERENCES.find((r) => r.id !== right.id)! : left, right }
  return (
    <section id="compare" className="scroll-mt-20 space-y-3">
      <h2 className="font-display text-xl font-semibold">Compare visits</h2>
      <p className="text-sm text-ink-300">Choose two of your runs or compare with a public example. Your measurements stay private.</p>
      <Comparison pair={pair} onPair={(p) => setIds([p.left.id, p.right.id])} own={runs} personal={personal} view={view} onView={setView} />
    </section>
  )
}
