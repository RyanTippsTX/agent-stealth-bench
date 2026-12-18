import type { SignalStatus } from '~/lib/signals'
import { RUN_STATE_LABEL, type RunState } from '~/lib/run-progress'

export const STATUS_STYLE: Record<SignalStatus, { bg: string; text: string; dot: string; label: string; glyph: string }> = {
  pass: { bg: 'bg-pass/15', text: 'text-pass', dot: 'bg-pass', label: 'Pass', glyph: '✓' },
  warn: { bg: 'bg-warn/15', text: 'text-warn', dot: 'bg-warn', label: 'Warn', glyph: '!' },
  fail: { bg: 'bg-fail/15', text: 'text-fail', dot: 'bg-fail', label: 'Fail', glyph: '✕' },
  info: { bg: 'bg-info/10', text: 'text-info', dot: 'bg-info', label: 'Info', glyph: 'i' },
  na: { bg: 'bg-ink-800/60', text: 'text-ink-500', dot: 'bg-ink-600', label: 'Not observed', glyph: '–' },
}

/**
 * The symbol inside a result's coloured square. Info is a circled "i" (drawn, so it reads as an icon
 * like the others rather than a stray letter); the rest are text glyphs. Sized in em so it scales with
 * the square's font size.
 */
export function StatusGlyph({ status }: { status: SignalStatus }) {
  if (status === 'info') {
    return (
      <svg viewBox="0 0 16 16" className="h-[1.3em] w-[1.3em]" fill="none" stroke="currentColor" strokeWidth="1.75" aria-hidden data-status-glyph="info">
        <circle cx="8" cy="8" r="6.5" />
        <path d="M8 7.25v4M8 4.75v.01" strokeLinecap="round" />
      </svg>
    )
  }
  return <span data-status-glyph={status}>{STATUS_STYLE[status].glyph}</span>
}

export function StatusPill({ status }: { status: SignalStatus }) {
  const s = STATUS_STYLE[status]
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-medium ${s.bg} ${s.text}`}>
      <span className={`h-1.5 w-1.5 rounded-full ${s.dot}`} />
      {s.label}
    </span>
  )
}

export function RunStatusBadge({ state, title }: { state: RunState; title?: string }) {
  const map: Record<RunState, string> = {
    waiting: 'bg-ink-800 text-ink-300',
    in_progress: 'bg-warn/15 text-warn',
    not_completed: 'bg-fail/15 text-fail',
    completed: 'bg-pass/15 text-pass',
  }
  return (
    <span data-run-state={state} title={title} className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${map[state]}`}>
      {RUN_STATE_LABEL[state]}
    </span>
  )
}

export function RiskBadge({
  score,
  label,
  size = 'sm',
  nativeTitle = true,
}: {
  score: number | null
  label: string
  size?: 'sm' | 'lg'
  /** off where a custom hover card explains it (the matrix) */
  nativeTitle?: boolean
}) {
  const color =
    score === null ? 'text-ink-500 border-ink-700' : score < 12 ? 'text-pass border-pass/40' : score < 30 ? 'text-warn border-warn/40' : 'text-fail border-fail/40'
  if (size === 'lg')
    return (
      <div className={`rounded-2xl border ${color} px-5 py-4`}>
        <div className="text-xs uppercase tracking-wider text-ink-400">Bot risk score</div>
        <div className="font-display text-4xl font-semibold mt-1">{score === null ? '—' : score}<span className="text-lg text-ink-500">/100</span></div>
        <div className="text-sm mt-1">{label}</div>
      </div>
    )
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-md border px-1.5 py-0.5 font-mono text-xs ${color}`} title={nativeTitle ? label : undefined}>
      {score === null ? '—' : score}
    </span>
  )
}
