import { createServerFn } from '@tanstack/react-start'
import { redirect } from '@tanstack/react-router'
import { randomBytes } from 'node:crypto'
import { getSql } from './sql.server'
import { getRequestOrigin } from './request.server'
import { ensureUserId, getUserId } from './user.server'
import { recordEvent } from './ingest.server'
import { NOTES_MAX, TITLE_MAX, type Run, type RunEvent } from '~/lib/types'
import { analyzeRun, type RunAnalysis } from '~/lib/signals'
import { PROMPT_TEMPLATE, buildPrompt, defaultRunTitle, runUrl } from '~/lib/prompt'

// Every run query filters by user_id: that filter is the access check.

const isUuid = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)

async function getOwnedRun(userId: string, runId: string): Promise<Run | null> {
  const [run] = await getSql()`select * from public.runs where id = ${runId} and user_id = ${userId}`
  return (run as unknown as Run | undefined) ?? null
}

export interface DashboardRun extends Run {
  analysis: RunAnalysis
  eventCount: number
}

/** Works for everyone: a visitor without a user cookie just has no runs. Newest first. */
export const getDashboard = createServerFn({ method: 'GET' }).handler(async () => {
  const userId = await getUserId()
  const origin = getRequestOrigin()
  if (!userId) return { origin, runs: [] as DashboardRun[] }
  const sql = getSql()
  const runs = (await sql`select * from public.runs where user_id = ${userId} order by created_at desc`) as unknown as Run[]
  const events = runs.length
    ? ((await sql`select * from public.run_events where run_id in ${sql(runs.map((r) => r.id))} order by id`) as unknown as RunEvent[])
    : []
  const byRun = new Map<string, RunEvent[]>()
  for (const ev of events) {
    const list = byRun.get(ev.run_id) ?? []
    list.push(ev)
    byRun.set(ev.run_id, list)
  }
  return {
    origin,
    runs: runs.map((r): DashboardRun => {
      const evs = byRun.get(r.id) ?? []
      return { ...r, eventCount: evs.length, analysis: analyzeRun(r, evs) }
    }),
  }
})

/**
 * Creates a run right away: auto title "Run #N", its URL and the prompt that contains it.
 * A visitor without a user gets one here (a secret in an httpOnly cookie).
 */
/** Creates a run (nothing starts until its link is visited). A blank title gets the auto title "Run #N". */
export const createRun = createServerFn({ method: 'POST' })
  .validator((d: { title?: string | null } | undefined) => {
    const t = String(d?.title ?? '').trim()
    if (t.length > TITLE_MAX) throw new Error(`Title is limited to ${TITLE_MAX} characters`)
    return { title: t || null }
  })
  .handler(async ({ data }): Promise<{ runId: string }> => {
    const userId = await ensureUserId()
    const token = randomBytes(18).toString('hex')
    const prompt = buildPrompt(runUrl(getRequestOrigin(), token))
    const run = await getSql().begin(async (tx) => {
      const [u] = await tx`update public.users set runs_created = runs_created + 1 where id = ${userId} returning runs_created`
      const n = u.runs_created as number
      const [r] = await tx`
        insert into public.runs (user_id, number, title, token, prompt, prompt_template)
        values (${userId}, ${n}, ${data.title ?? defaultRunTitle(n)}, ${token}, ${prompt}, ${PROMPT_TEMPLATE})
        returning id`
      return r
    })
    return { runId: run.id as string }
  })

/** Edit a run's title and notes. An empty title goes back to the auto title; empty notes are cleared. */
export const updateRun = createServerFn({ method: 'POST' })
  .validator((d: { runId: string; title?: string | null; notes?: string | null }) => {
    if (!isUuid(d?.runId)) throw new Error('Bad run id')
    const out: { runId: string; title?: string | null; notes?: string | null } = { runId: d.runId }
    if (d.title !== undefined) {
      const t = String(d.title ?? '').trim()
      if (t.length > TITLE_MAX) throw new Error(`Title is limited to ${TITLE_MAX} characters`)
      out.title = t || null
    }
    if (d.notes !== undefined) {
      const n = String(d.notes ?? '').trim()
      if (n.length > NOTES_MAX) throw new Error(`Notes are limited to ${NOTES_MAX.toLocaleString()} characters`)
      out.notes = n || null
    }
    return out
  })
  .handler(async ({ data }) => {
    const userId = await getUserId()
    const run = userId ? await getOwnedRun(userId, data.runId) : null
    if (!userId || !run) throw new Error('Run not found')
    const title = data.title === undefined ? run.title : (data.title ?? defaultRunTitle(run.number))
    const notes = data.notes === undefined ? run.notes : data.notes
    await getSql()`update public.runs set title = ${title}, notes = ${notes} where id = ${run.id} and user_id = ${userId}`
    return { title, notes }
  })

/**
 * Pin or unpin, archive or unarchive one of the caller's runs. Pinning stamps the time (latest pin sorts
 * first); archiving also unpins.
 */
export const setRunPlacement = createServerFn({ method: 'POST' })
  .validator((d: { runId: string; pinned?: boolean; archived?: boolean }) => {
    if (!isUuid(d?.runId)) throw new Error('Bad run id')
    if (typeof d.pinned !== 'boolean' && typeof d.archived !== 'boolean') throw new Error('Nothing to change')
    return { runId: d.runId, pinned: d.pinned, archived: d.archived }
  })
  .handler(async ({ data }) => {
    const userId = await getUserId()
    if (!userId) throw new Error('Run not found')
    const sql = getSql()
    const rows =
      data.archived !== undefined
        ? await sql`update public.runs
            set archived_at = ${data.archived ? sql`now()` : null}, pinned_at = ${data.archived ? null : sql`pinned_at`}
            where id = ${data.runId} and user_id = ${userId} returning id`
        : await sql`update public.runs set pinned_at = ${data.pinned ? sql`now()` : null}
            where id = ${data.runId} and user_id = ${userId} returning id`
    if (!rows.length) throw new Error('Run not found')
    return { ok: true }
  })

/** Deletes one of the caller's runs; its events go with it (on delete cascade). */
export const deleteRun = createServerFn({ method: 'POST' })
  .validator((d: { runId: string }) => {
    if (!isUuid(d?.runId)) throw new Error('Bad run id')
    return d
  })
  .handler(async ({ data }) => {
    const userId = await getUserId()
    const rows = userId ? await getSql()`delete from public.runs where id = ${data.runId} and user_id = ${userId} returning id` : []
    if (!rows.length) throw new Error('Run not found')
    return { ok: true }
  })

export const getRunDetail = createServerFn({ method: 'GET' })
  .validator((d: { runId: string }) => {
    if (!isUuid(d?.runId)) throw new Error('Bad run id')
    return d
  })
  .handler(async ({ data }) => {
    const userId = await getUserId()
    const run = userId ? await getOwnedRun(userId, data.runId) : null
    if (!run) throw redirect({ to: '/dashboard' })
    const evs = (await getSql()`select * from public.run_events where run_id = ${run.id} order by id limit 3000`) as unknown as RunEvent[]
    return { run, events: evs, analysis: analyzeRun(run, evs), origin: getRequestOrigin() }
  })

/**
 * The human pastes the confirmation code the agent reported. Stored as a `human_report` run event
 * through record_run_event, the same path the run page writes through.
 */
export const reportConfirmationCode = createServerFn({ method: 'POST' })
  .validator((d: { runId: string; reported: string }) => {
    if (!isUuid(d?.runId)) throw new Error('Bad run id')
    return { runId: d.runId, reported: String(d?.reported ?? '').trim().slice(0, 80) }
  })
  .handler(async ({ data }) => {
    const userId = await getUserId()
    const run = userId ? await getOwnedRun(userId, data.runId) : null
    if (!run) throw new Error('Run not found')
    const match = data.reported.toUpperCase() === run.confirmation_code.toUpperCase()
    if (!(await recordEvent(run.token, 'human_report', { reported: data.reported, match }))) throw new Error('Could not save')
    return { match }
  })
