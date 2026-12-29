import type { SignalStatus } from '~/lib/signals'
import type { RunProgress } from '~/lib/run-progress'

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

/**
 * The run's state, as a pill beside its title: it comes before the result rather than being one. All
 * share one shape (a tinted, outlined pill with a dot), and only the color and the pulse differ:
 *
 *  - waiting: the person's move, so it is the brightest and its dot pulses. It never times out.
 *  - in_progress: the agent is on the page. Informative: a steady dot.
 *  - not_completed: the agent stopped before finishing; the tooltip says why and what to do. A page
 *    error is ours, and shows as one.
 *  - completed: no pill; the row reads as its result.
 */
const PILL = {
  waiting: { label: 'Waiting for visit', tone: 'border-signal/40 bg-signal/10 text-signal', dot: 'animate-pulse bg-signal' },
  in_progress: { label: 'In progress', tone: 'border-info/30 bg-info/10 text-info', dot: 'bg-info' },
  not_completed: { label: "Didn't finish", tone: 'border-ink-600 bg-ink-800/60 text-ink-300', dot: 'bg-ink-400' },
  page_error: { label: 'Page error', tone: 'border-fail/30 bg-fail/10 text-fail', dot: 'bg-fail' },
} as const

const PILL_DETAIL: Record<string, string> = {
  waiting: 'Nobody has opened the link yet. Paste the prompt into your agent to start the run.',
  in_progress: 'Your agent is on the page. This page updates until it finishes.',
}

/** The run's state where it adds something; nothing for a finished run. `data-run-state` is always there. */
export function RunStatusBadge({ progress }: { progress: RunProgress }) {
  const { state, stopped } = progress
  if (state === 'completed') return <span data-run-state={state} hidden />
  const key = stopped?.why === 'page_error' ? 'page_error' : state
  const pill = PILL[key]
  const detail = stopped ? `${stopped.text} ${stopped.action}` : PILL_DETAIL[state]
  return (
    <span
      data-run-state={state}
      data-run-stop={stopped?.why}
      title={`${detail} (${progress.reached})`}
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium ${pill.tone}`}
    >
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${pill.dot}`} aria-hidden />
      {pill.label}
    </span>
  )
}
