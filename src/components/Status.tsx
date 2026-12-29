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
 * The run's state, as a pill beside its title: it comes before the result rather than being one. Every
 * run has one. The colors are kept apart from the bot risk colors beside them, and the brightest is the
 * one that asks something of the person:
 *
 *  - waiting: the person's move. Cyan. It never times out.
 *  - in_progress: the agent is on the page. Blue.
 *  - completed: nothing to do, so it is the quietest. Grey.
 *  - not_completed: the agent stopped before finishing, so the run is worth redoing; the tooltip says
 *    why. Violet. When the task page itself broke it is ours, and reads "Page error" in red.
 */
const PILL = {
  waiting: { label: 'Waiting for visit', tone: 'bg-signal/15 text-signal' },
  in_progress: { label: 'In progress', tone: 'bg-info/15 text-info' },
  completed: { label: 'Completed', tone: 'bg-ink-800 text-ink-400' },
  not_completed: { label: "Didn't finish", tone: 'bg-redo/15 text-redo' },
  page_error: { label: 'Page error', tone: 'bg-fail/15 text-fail' },
} as const

const PILL_DETAIL: Record<string, string> = {
  waiting: 'Nobody has opened the link yet. Paste the prompt into your agent to start the run.',
  in_progress: 'Your agent is on the page. This page updates until it finishes.',
  completed: 'The task was finished.',
}

export function RunStatusBadge({ progress }: { progress: RunProgress }) {
  const { state, stopped } = progress
  const pill = PILL[stopped?.why === 'page_error' ? 'page_error' : state]
  const detail = stopped ? `${stopped.text} ${stopped.action}` : PILL_DETAIL[state]
  return (
    <span data-run-state={state} data-run-stop={stopped?.why} title={`${detail} (${progress.reached})`} className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${pill.tone}`}>
      {pill.label}
    </span>
  )
}
