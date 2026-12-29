/**
 * Read-time run state. The DB only knows pending / started / completed, and nothing ever moves a
 * run out of "started" when an agent gives up. So the display state is derived here from the
 * events: a run with no task_complete is "In progress" only while its last agent event is recent,
 * then "Not completed". No cron or schema change needed.
 */
import type { SignalContext } from './signals/types'

/** How long after the last agent event a run without task_complete counts as abandoned. */
export const STALE_AFTER_MS = 5 * 60 * 1000

export type RunState = 'waiting' | 'in_progress' | 'not_completed' | 'completed'

/** How the task was submitted. `get_link` = the clickable fallback link; `get_url` = GET built by the agent itself. */
export type CompletionPath = 'js' | 'form_post' | 'get_link' | 'get_url' | 'unknown'

export const RUN_STATE_LABEL: Record<RunState, string> = {
  waiting: 'Waiting for visit',
  in_progress: 'In progress',
  not_completed: 'Not completed',
  completed: 'Completed',
}

export const COMPLETION_PATH_LABEL: Record<CompletionPath, string> = {
  js: 'Form POST with JS',
  form_post: 'Form POST without JS',
  get_link: 'GET fallback link',
  get_url: 'GET fallback URL (built by the agent)',
  unknown: 'Unknown path',
}

export interface RunProgress {
  state: RunState
  /** last event written by the visiting client (the owner's own events excluded) */
  lastActivityAt: string | null
  /** short description of how far the client got, e.g. "Page fetched · no JS · never submitted" */
  reached: string
  completionPath: CompletionPath | null
}

/** Event kinds the owner wrote (runs from when the owner pasted back a confirmation code); they don't count as agent activity. */
const OWNER_KINDS = new Set(['human_report'])

export function completionPath(method: string | undefined, via: string | undefined): CompletionPath {
  if (method === 'js') return 'js'
  if (method === 'form_post') return 'form_post'
  if (method === 'get') return via === 'link' ? 'get_link' : 'get_url'
  return 'unknown'
}

export function computeProgress(ctx: Omit<SignalContext, 'progress'>, now: number): RunProgress {
  let last: string | null = null
  for (const ev of ctx.events) {
    if (OWNER_KINDS.has(ev.kind)) continue
    if (!last || Date.parse(ev.created_at) > Date.parse(last)) last = ev.created_at
  }
  last ??= ctx.run.started_at

  const path = ctx.completion ? completionPath(ctx.completion.method, ctx.completion.via) : null

  const parts: string[] = []
  if (ctx.page) parts.push('Page fetched')
  else if (ctx.requests.length || ctx.pixels.length) parts.push('Requests seen, task page never fetched')
  if (ctx.page) parts.push(ctx.jsBeacon ? 'JS ran' : 'no JS')
  if (ctx.page && !ctx.jsBeacon && ctx.pixels.length) parts.push('loaded subresources')
  if (ctx.completion) parts.push(`submitted via ${COMPLETION_PATH_LABEL[path!]}`)
  else if (ctx.wrongCodes) parts.push(`${ctx.wrongCodes} wrong answer${ctx.wrongCodes > 1 ? 's' : ''}, never completed`)
  else if (last) parts.push('never submitted')
  if (ctx.behavior?.footerSeenAt != null) parts.push('reached footer')
  const reached = parts.length ? parts.join(' · ') : 'Not visited yet'

  let state: RunState
  if (ctx.completion || ctx.run.status === 'completed') state = 'completed'
  else if (!last) state = 'waiting'
  else state = now - new Date(last).getTime() > STALE_AFTER_MS ? 'not_completed' : 'in_progress'

  return { state, lastActivityAt: last, reached, completionPath: path }
}

/**
 * Whether a page showing this run should keep checking for updates: always while it is in progress (which
 * ends five minutes after the agent's last event), and for the first hour while nobody has opened it. The
 * run page and the dashboard's "Waiting for visit" / "Never started" pill both follow this.
 */
export function isLive(state: RunState, createdAt: string, now = Date.now()): boolean {
  if (state === 'in_progress') return true
  return state === 'waiting' && now - Date.parse(createdAt) < 60 * 60 * 1000
}
