import { createServerFn } from '@tanstack/react-start'
import { setResponseHeader } from '@tanstack/react-start/server'
import { redirect } from '@tanstack/react-router'
import { randomBytes } from 'node:crypto'
import type postgres from 'postgres'
import { getSql } from './sql.server'
import { getRequestOrigin } from './request.server'
import { issueUserCookie, getUserId } from './user.server'
import { NOTES_MAX, TITLE_MAX, type Run, type RunEvent } from '~/lib/types'
import { analyzeContext, type RunAnalysis } from '~/lib/signals'
import { buildContext } from '~/lib/signals/context'
import { summarizeBehavior, type BehaviorSummary } from '~/lib/behavior-summary'
import { PROMPT_TEMPLATE, buildPrompt, defaultRunTitle, runUrl } from '~/lib/prompt'
import { newTaskPhrase } from '~/lib/task-phrase'

// Every run query filters by user_id: that filter is the access check.

const REORDER_MAX = 2000

/** The position after the user's last run: the bottom of the matrix. */
const nextPosition = (sql: postgres.Sql | postgres.TransactionSql, userId: string) =>
  sql`(select coalesce(max(position), 0) + 1 from public.runs where user_id = ${userId})`

const isUuid = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)

async function getOwnedRun(userId: string, runId: string): Promise<Run | null> {
  const [run] = await getSql()`select * from public.runs where id = ${runId} and user_id = ${userId}`
  return (run as unknown as Run | undefined) ?? null
}

export interface DashboardRun extends Run {
  analysis: RunAnalysis
  eventCount: number
  metrics: BehaviorSummary
}

function analyzeVisit(run: Run, events: RunEvent[]) {
  const ctx = buildContext(run, events)
  const analysis = analyzeContext(ctx)
  return { analysis, metrics: summarizeBehavior(ctx, analysis.signals) }
}

function privateResponse() {
  setResponseHeader('cache-control', 'private, no-store')
  setResponseHeader('x-robots-tag', 'noindex, nofollow')
}

/**
 * Works for everyone: a visitor without a user cookie just has no runs. In the user's matrix order (by
 * position, top first); runs without a position, if any, go last, oldest first.
 */
export const getDashboard = createServerFn({ method: 'GET' }).handler(async () => {
  privateResponse()
  const userId = await getUserId()
  const origin = getRequestOrigin()
  if (!userId) return { origin, runs: [] as DashboardRun[] }
  const sql = getSql()
  const runs = (await sql`select * from public.runs where user_id = ${userId} order by position nulls last, created_at, id`) as unknown as Run[]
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
      return { ...r, eventCount: evs.length, ...analyzeVisit(r, evs) }
    }),
  }
})

/**
 * The first request from a new visitor only issues an HTTP-only cookie. Create a task only when
 * the browser returns that cookie, so blocked cookies cannot strand a participant's recording.
 */
export const createRun = createServerFn({ method: 'POST' })
  .validator((d: { title?: string | null; confirmingCookie?: boolean } | undefined) => {
    const t = String(d?.title ?? '').trim()
    if (t.length > TITLE_MAX) throw new Error(`Title is limited to ${TITLE_MAX} characters`)
    return { title: t || null, confirmingCookie: d?.confirmingCookie === true }
  })
  .handler(async ({ data }) => {
    privateResponse()
    const userId = await getUserId()
    if (!userId) {
      if (!data.confirmingCookie) await issueUserCookie()
      return null
    }
    const token = randomBytes(18).toString('hex')
    const path = `/r/${token}`
    const prompt = buildPrompt(runUrl(getRequestOrigin(), token))
    const run = await getSql().begin(async (tx) => {
      const [u] = await tx`update public.users set runs_created = runs_created + 1 where id = ${userId} returning runs_created`
      const n = u.runs_created as number
      // the update above locks the user's row, so two runs made at once can't take the same position
      const [r] = await tx`
        insert into public.runs (user_id, number, title, token, prompt, prompt_template, task_code, position)
        values (${userId}, ${n}, ${data.title ?? defaultRunTitle(n)}, ${token}, ${prompt}, ${PROMPT_TEMPLATE}, ${newTaskPhrase()}, ${nextPosition(tx, userId)})
        returning id`
      return r
    })
    return { runId: run.id as string, prompt, path }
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

/** Archive or unarchive one of the caller's runs. An unarchived run goes back at the bottom of the matrix. */
export const setRunArchived = createServerFn({ method: 'POST' })
  .validator((d: { runId: string; archived: boolean }) => {
    if (!isUuid(d?.runId)) throw new Error('Bad run id')
    if (typeof d.archived !== 'boolean') throw new Error('Nothing to change')
    return { runId: d.runId, archived: d.archived }
  })
  .handler(async ({ data }) => {
    const userId = await getUserId()
    if (!userId) throw new Error('Run not found')
    const sql = getSql()
    const rows = data.archived
      ? await sql`update public.runs set archived_at = now() where id = ${data.runId} and user_id = ${userId} returning id`
      : await sql`update public.runs set archived_at = null, position = ${nextPosition(sql, userId)}
          where id = ${data.runId} and user_id = ${userId} returning id`
    if (!rows.length) throw new Error('Run not found')
    return { ok: true }
  })

/**
 * Saves the matrix order: the caller's runs, top first. Each listed run takes its place in the list as its
 * position; runs not listed (archived, or made elsewhere in the meantime) keep theirs, so one made
 * meanwhile stays at the bottom. Ids that aren't the caller's are ignored.
 */
export const reorderRuns = createServerFn({ method: 'POST' })
  .validator((d: { runIds: string[] }) => {
    const ids = d?.runIds
    if (!Array.isArray(ids) || !ids.length || ids.length > REORDER_MAX || !ids.every(isUuid)) throw new Error('Bad run order')
    if (new Set(ids).size !== ids.length) throw new Error('Bad run order')
    return { runIds: ids }
  })
  .handler(async ({ data }) => {
    const userId = await getUserId()
    if (!userId) throw new Error('Run not found')
    const sql = getSql()
    await sql`
      update public.runs r set position = v.pos
        from unnest(${sql.array(data.runIds)}::uuid[]) with ordinality as v(id, pos)
       where r.id = v.id and r.user_id = ${userId}`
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
    privateResponse()
    const userId = await getUserId()
    const run = userId ? await getOwnedRun(userId, data.runId) : null
    if (!run) throw redirect({ to: '/dashboard' })
    const evs = (await getSql()`select * from public.run_events where run_id = ${run.id} order by id limit 3000`) as unknown as RunEvent[]
    return { run, events: evs, ...analyzeVisit(run, evs), origin: getRequestOrigin() }
  })
