import type { SignalStatus } from '~/lib/signals'
import { isLive, type RunState } from '~/lib/run-progress'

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
 *  - waiting, while the page still checks for a visit (the first hour): the person's move, so it stands out.
 *  - waiting after that: "Never started", greyed out. Nothing expires in the database; a visit at any
 *    time still starts the run, and the page picks it up on the next load.
 *  - in_progress: the agent is on the page and the page checks for updates until it finishes or goes
 *    quiet for five minutes. Informative, nothing to do.
 *  - not_completed: the agent opened the page and went quiet for five minutes without finishing.
 *  - completed: no pill; the row reads as its result.
 */
type Pill = { label: string; detail: string; cls: string; dot?: string }
export function runPill(state: RunState, createdAt: string, now = Date.now()): Pill | null {
  if (state === 'waiting')
    return isLive(state, createdAt, now)
      ? { label: 'Waiting for visit', detail: 'Nobody has opened the link yet. Paste the prompt into your agent to start the run.', cls: 'bg-signal/15 text-signal', dot: 'bg-signal' }
      : { label: 'Never started', detail: 'Nobody opened the link in the first hour, so this page stopped checking for a visit. The link still works: a visit at any time starts the run, and it shows after a reload.', cls: 'bg-ink-800 text-ink-500' }
  if (state === 'in_progress') return { label: 'In progress', detail: 'Your agent is on the page. This page updates until it finishes.', cls: 'border border-info/30 text-info' }
  if (state === 'not_completed')
    return {
      label: "Didn't finish",
      detail: 'Your agent opened the page and stopped before finishing. The task lets every agent finish, so something went wrong (it gave up, hit a limit, refused, or kept typing the phrase wrong). Worth running again.',
      cls: 'border border-ink-600 text-ink-300',
    }
  return null
}

/** The run's state where it adds something; nothing for a finished run. `data-run-state` is always there. */
export function RunStatusBadge({ state, createdAt, title }: { state: RunState; createdAt: string; title?: string }) {
  const pill = runPill(state, createdAt)
  if (!pill) return <span data-run-state={state} hidden />
  return (
    <span
      data-run-state={state}
      title={title ? `${pill.detail} (${title})` : pill.detail}
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${pill.cls}`}
      suppressHydrationWarning
    >
      {pill.dot && <span className={`h-1.5 w-1.5 shrink-0 animate-pulse rounded-full ${pill.dot}`} aria-hidden />}
      {pill.label}
    </span>
  )
}
