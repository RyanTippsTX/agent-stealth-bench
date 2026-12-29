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
 * What a run's state means for the person who made it, in a few words, or null when there is nothing to
 * add to the result (a finished run).
 *
 *  - waiting: nobody has opened the link. Their move: paste the prompt into an agent. After an hour it is
 *    "Not opened": the prompt was probably never pasted, or the agent cannot open links. Either way it says
 *    nothing about how the agent does on a site.
 *  - in_progress: the agent is on the page. Nothing to do but wait.
 *  - not_completed: the agent opened the page and went quiet for five minutes without finishing. That is
 *    the agent's doing, and it does have a result, from what it did before it stopped.
 */
export function runStatusNote(state: RunState, createdAt: string, now = Date.now()): { key: string; label: string; detail: string; tone: 'act' | 'quiet' | 'muted' } | null {
  if (state === 'waiting')
    return isLive(state, createdAt, now)
      ? { key: 'waiting', label: 'Waiting for your agent', detail: 'Nobody has opened the link yet. Paste the prompt into your agent to start the run.', tone: 'act' }
      : { key: 'not_opened', label: 'Not opened', detail: 'Nobody opened the link in the first hour. The prompt may never have been pasted, or the agent cannot open links. It says nothing about how the agent does on a site.', tone: 'muted' }
  if (state === 'in_progress') return { key: 'in_progress', label: 'In progress', detail: 'Your agent is on the page. The result appears when it finishes.', tone: 'quiet' }
  if (state === 'not_completed') return { key: 'not_completed', label: "Didn't finish", detail: 'Your agent opened the page and stopped before finishing the task. The result is from what it did before it stopped.', tone: 'muted' }
  return null
}

const NOTE_STYLE = {
  act: 'bg-signal/15 text-signal',
  quiet: 'text-ink-300',
  muted: 'border border-ink-700 text-ink-400',
} as const

/** The run's state where it adds something; nothing for a finished run. `data-run-state` is always there. */
export function RunStatusBadge({ state, createdAt, title }: { state: RunState; createdAt: string; title?: string }) {
  const note = runStatusNote(state, createdAt)
  if (!note) return <span data-run-state={state} hidden />
  return (
    <span
      data-run-state={state}
      data-run-note={note.key}
      title={title ? `${note.detail} (${title})` : note.detail}
      className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium ${NOTE_STYLE[note.tone]}`}
      suppressHydrationWarning
    >
      {note.tone !== 'muted' && <span className={`h-1.5 w-1.5 shrink-0 animate-pulse rounded-full ${note.tone === 'act' ? 'bg-signal' : 'bg-ink-300'}`} aria-hidden />}
      {note.label}
    </span>
  )
}
