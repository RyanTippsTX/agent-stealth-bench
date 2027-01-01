/**
 * Read-time run state. The DB only knows pending / started / completed, so the display state is derived
 * here from the events: a run with no task_complete is "In progress" only while its last agent event is
 * recent, then "Not completed". No cron needed.
 *
 * "Not completed" is final. The database refuses events for a started run once the same five minutes
 * have passed since its last one (public.run_timed_out), and its task page is closed, so a later visit
 * cannot bring the run back or become the visit it is assessed from.
 */
import type { SignalContext } from './signals/types'

/**
 * How long after the last agent event a run without task_complete counts as abandoned. The database
 * closes the run after the same time (public.run_timed_out in supabase/migrations): keep the two in step.
 */
export const STALE_AFTER_MS = 5 * 60 * 1000

/** What a visitor is told when the run timed out: on its task page, and in answer to a submission. */
export const TIMED_OUT_TITLE = 'This task has timed out'
export const TIMED_OUT_TEXT = `Nothing happened on this task for more than ${STALE_AFTER_MS / 60000} minutes, so it was closed and no longer accepts answers. To try again, ask the person who gave you this task for a new link.`

export type RunState = 'waiting' | 'in_progress' | 'not_completed' | 'completed'

/** How the task was submitted. `get_link` = the clickable fallback link; `get_url` = GET built by the agent itself. */
export type CompletionPath = 'js' | 'form_post' | 'get_link' | 'get_url' | 'unknown'

/** Task coverage is separate from how unusual the measured input looked. */
export type CompletionKind = 'all_steps' | 'fallback' | 'unrecorded' | 'incomplete'
export const COMPLETION_LABEL: Record<CompletionKind, string> = {
  all_steps: 'Completed all steps',
  fallback: 'Completed with fallback',
  unrecorded: 'Completed · steps unknown',
  incomplete: 'Incomplete',
}

export const RUN_STATE_LABEL: Record<RunState, string> = {
  waiting: 'Waiting for visit',
  in_progress: 'In progress',
  not_completed: 'Incomplete',
  completed: 'Completed',
}

export const COMPLETION_PATH_LABEL: Record<CompletionPath, string> = {
  js: 'Form POST with JS',
  form_post: 'Form POST without JS',
  get_link: 'GET fallback link',
  get_url: 'GET fallback URL',
  unknown: 'Unknown path',
}

export interface RunProgress {
  /** `in_progress` also covers the few seconds after the finish while the page's last readings come in */
  state: RunState
  /** the task is finished and the state is `in_progress` only until those readings are in */
  settling?: true
  /** last event written by the visiting client (the owner's own events excluded) */
  lastActivityAt: string | null
  /** short description of how far the client got, e.g. "Page fetched · no JS · never submitted" */
  reached: string
  completionPath: CompletionPath | null
  /** No final outcome while the run is waiting or still receiving readings. */
  completionKind: CompletionKind | null
  completionNote: string | null
  /** for a run that did not finish: why it stopped, as far as the page could tell, and what to do */
  stopped?: StopReason
}

/**
 * Why a run stopped before finishing. The task lets every visitor finish (a ready-made link for tools
 * that cannot use forms; the third try at the phrase or at Finish goes through), so a stop is either the
 * page failing, which is ours, or the agent quitting: it gave up, hit its own step or time limit, or
 * refused. What it did before it stopped tells the two apart, and how far it got.
 */
export interface StopReason {
  why: 'page_error' | 'no_js' | 'idle' | 'wrong_phrase' | 'partway'
  /** the step it stopped at (1 phrase, 2 slider, 3 Finish), for `partway` */
  step?: number
  text: string
  action: string
}

/** Event kinds the owner wrote (runs from when the owner pasted back a confirmation code); they don't count as agent activity. */
const OWNER_KINDS = new Set(['human_report'])

export function completionPath(method: string | undefined, via: string | undefined): CompletionPath {
  if (method === 'js') return 'js'
  if (method === 'form_post') return 'form_post'
  if (method === 'get') return via === 'link' ? 'get_link' : 'get_url'
  return 'unknown'
}

function outcome(ctx: Omit<SignalContext, 'progress'>, state: RunState, path: CompletionPath | null): [CompletionKind | null, string | null] {
  if (state === 'not_completed') return ['incomplete', 'The task closed without a submission.']
  if (state !== 'completed') return [null, null]
  if (path === 'get_link') return ['fallback', 'The fallback link accepted the visit without requiring the phrase, slider or hold.']
  if (path === 'get_url') return ['fallback', 'The fallback URL submitted a phrase without requiring the slider or hold.']
  if (path === 'form_post') return ['fallback', 'The plain form accepted the submission without requiring the slider or hold.']
  const { slide, hold } = ctx.behavior ?? {}
  const skipped: string[] = []
  if (ctx.completion?.wrongPhrase !== undefined) skipped.push('the phrase did not match')
  if (slide?.done === false) skipped.push('the slider did not reach the end')
  // An earlier attempt may have hit the retry limit but failed the phrase check.
  const finalHold = Array.isArray(hold?.attempts) ? hold.attempts.at(-1) : undefined
  if (hold?.gaveUp === true && !finalHold?.full) skipped.push('the button was released early')
  if (skipped.length) return ['fallback', `The retry limit allowed the task to finish even though ${skipped.join(' and ')}.`]
  // Older tasks had no slider or hold. Missing readings are not proof that a step was skipped.
  if (path !== 'js' || !slide?.done || finalHold?.full !== true)
    return ['unrecorded', 'The submission was accepted, but the available readings cannot confirm all three steps.']
  return ['all_steps', 'The phrase matched, the slider reached the end and the button was held for the required time.']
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
  if (ctx.completion?.wrongPhrase !== undefined) parts.push('unmatched phrase accepted on retry')
  else if (ctx.wrongCodes) parts.push(`${ctx.wrongCodes} wrong answer${ctx.wrongCodes > 1 ? 's' : ''}${ctx.completion ? ' before completion' : ', never completed'}`)
  else if (!ctx.completion && last && ctx.run.status !== 'completed') parts.push('never submitted')
  if (ctx.behavior?.footerSeenAt != null) parts.push('reached footer')
  const reached = parts.length ? parts.join(' · ') : 'Not visited yet'

  let state: RunState
  if (ctx.settling) state = 'in_progress'
  else if (ctx.completion || ctx.run.status === 'completed') state = 'completed'
  else if (!last) state = 'waiting'
  else state = now - new Date(last).getTime() > STALE_AFTER_MS ? 'not_completed' : 'in_progress'

  const [completionKind, completionNote] = outcome(ctx, state, path)
  return { state, ...(ctx.settling ? { settling: true as const } : {}), lastActivityAt: last, reached, completionPath: path, completionKind, completionNote, ...(state === 'not_completed' ? { stopped: stopReason(ctx) } : {}) }
}

const AGAIN = 'Run it again.'

function stopReason(ctx: Omit<SignalContext, 'progress'>): StopReason {
  // a script error on the task page itself: ours to fix, not the agent's doing
  if (ctx.events.some((e) => e.kind === 'client_error' && e.data?.where === 'page'))
    return { why: 'page_error', text: 'The benchmark page hit an error while your agent was on it.', action: 'Run it again, and report it if it happens twice.' }
  if (!ctx.jsBeacon) return { why: 'no_js', text: "Your agent read the page but didn't use the form or the ready-made link.", action: 'Try a tool that can browse, or ask it to follow the link on the page.' }
  const b = ctx.behavior
  if (!b || b.firstInteractionAt === null) return { why: 'idle', text: 'Your agent opened the page and did nothing more.', action: AGAIN }
  if (ctx.wrongCodes) return { why: 'wrong_phrase', text: `Your agent entered the phrase wrong ${ctx.wrongCodes === 1 ? 'once' : `${ctx.wrongCodes} times`}, then stopped.`, action: AGAIN }
  const typed = b.inputs.length > 0 || b.keys.some((k) => !k.other && k.kind === 'char')
  const step = !typed ? 1 : !b.slide?.done ? 2 : 3
  return { why: 'partway', step, text: `Your agent stopped partway, at step ${step} of 3.`, action: `${AGAIN} If it keeps happening, the agent is likely hitting its own step or time limit.` }
}
