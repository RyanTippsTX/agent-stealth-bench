import type { SignalStatus } from '~/lib/signals'
import type { RunState } from '~/lib/run-progress'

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
 * The run's state, as a pill beside its title: it comes before the result rather than being one.
 *
 *  - waiting: nobody has opened the link yet. It stays this way however long it takes.
 *  - in_progress: the agent is on the page.
 *  - not_completed: the agent opened the page and went quiet for five minutes without finishing. The task
 *    lets every visitor finish, so this means something went wrong and the run is worth redoing. A run
 *    caught before it stopped keeps its result; one that was not gets none.
 *  - completed: no pill; the row reads as its result.
 */
const RUN_PILL: Partial<Record<RunState, { label: string; detail: string; cls: string }>> = {
  waiting: { label: 'Waiting for visit', detail: 'Nobody has opened the link yet. Paste the prompt into your agent to start the run.', cls: 'bg-ink-800 text-ink-300' },
  in_progress: { label: 'In progress', detail: 'Your agent is on the page. The result appears when it finishes.', cls: 'bg-info/15 text-info' },
  not_completed: {
    label: "Didn't finish",
    detail: 'Your agent opened the page and stopped before finishing. The task lets every agent finish, so something went wrong (it gave up, hit a limit, refused, or kept typing the phrase wrong). Worth running again.',
    cls: 'border border-ink-600 text-ink-300',
  },
}

/** The run's state where it adds something; nothing for a finished run. `data-run-state` is always there. */
export function RunStatusBadge({ state, title }: { state: RunState; title?: string }) {
  const pill = RUN_PILL[state]
  if (!pill) return <span data-run-state={state} hidden />
  return (
    <span data-run-state={state} title={title ? `${pill.detail} (${title})` : pill.detail} className={`whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${pill.cls}`}>
      {pill.label}
    </span>
  )
}
