import type { SignalStatus } from '~/lib/signals'
import { COMPLETION_LABEL, type RunProgress } from '~/lib/run-progress'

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

const VERDICT_LABEL: Record<SignalStatus, string> = {
  pass: 'Passed check',
  warn: 'Warning',
  fail: 'Failed check',
  info: 'Info only, not scored',
  na: 'Not observed',
}

/**
 * One run's verdict on a signal, as a small label to put above the signal's name (cell tooltip, signal
 * dialog). Many names state what a human does ("Mouse button press is physical"), so read first they sound
 * like the finding; with the verdict ahead of them they read as the check: "Failed check: mouse button
 * press is physical". Where a pill already heads a whole row (run page, /signals) the pill does this job.
 */
export function VerdictLabel({ status, className = '' }: { status: SignalStatus; className?: string }) {
  return (
    <p className={`flex items-center gap-1.5 font-semibold uppercase tracking-wider ${STATUS_STYLE[status].text} ${className}`} data-verdict={status}>
      <StatusGlyph status={status} />
      {VERDICT_LABEL[status]}
    </p>
  )
}

/**
 * The lead-in of a result line, so it reads as what was seen and not as what the check looks for. Same
 * style as the text after it: the word does the work, and a bolder label outshone the result itself.
 * "Observed" rather than "Found", which read oddly before something missing ("Found: Accept-Language
 * missing"). Not for a "not observed" line, which says why nothing was seen.
 */
export function ObservedLabel() {
  return <span data-observed-label>Observed: </span>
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
 * run has one:
 *
 *  - waiting: the person's move. Cyan. It never times out.
 *  - in_progress: the agent is on the page. Yellow.
 *  - completed: nothing to do, so it is the quietest. Grey.
 *  - not_completed: the agent stopped before finishing, so the run is worth redoing. Red. When the task
 *    page itself broke it reads "Page error", also red.
 */
const PILL = {
  waiting: { label: 'Waiting for visit', tone: 'bg-signal/15 text-signal' },
  in_progress: { label: 'In progress', tone: 'bg-warn/15 text-warn' },
  completed: { label: 'Completed', tone: 'bg-ink-800 text-ink-300' },
  not_completed: { label: 'Incomplete', tone: 'bg-fail/15 text-fail' },
  page_error: { label: 'Page error', tone: 'bg-fail/15 text-fail' },
} as const

export function RunStatusBadge({ progress }: { progress: RunProgress }) {
  const { state, stopped, completionKind } = progress
  const pill = PILL[stopped?.why === 'page_error' ? 'page_error' : state]
  const tone = completionKind === 'fallback' ? 'bg-warn/15 text-warn' : pill.tone
  return (
    <span data-run-state={state} data-run-stop={stopped?.why} data-outcome={completionKind} title={progress.completionNote ?? undefined} className={`inline-block max-w-full rounded-xl px-2 py-0.5 text-xs font-medium ${tone}`}>
      {state === 'completed' && completionKind ? COMPLETION_LABEL[completionKind] : pill.label}
    </span>
  )
}
