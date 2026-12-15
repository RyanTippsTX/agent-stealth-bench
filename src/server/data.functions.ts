import { createServerFn } from '@tanstack/react-start'
import { redirect } from '@tanstack/react-router'
import { getSql } from './sql.server'
import { getRequestOrigin } from './request.server'
import { ensureOwner, getViewer } from './owner.server'
import { recordEvent } from './ingest.server'
import type { Run, RunEvent, Subject } from '~/lib/types'
import { analyzeRun, type RunAnalysis } from '~/lib/signals'
import { HUMAN_AGENT, MYSELF_NAME, cleanLabel, nextSetupName, pathOf, type TestPath } from '~/lib/suggestions'
import { PROMPT_TEMPLATE, buildPrompt, promptForRun, runUrl } from '~/lib/prompt'

// Every owner-scoped query filters by owner_id: that filter is the access check. Runs and events
// are owned through their subject.

const isUuid = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s)

/** Pages about a specific test need an owner; without one there is nothing to show. */
async function requireOwner(): Promise<string> {
  const v = await getViewer()
  if (!v.ownerId) throw redirect({ to: '/dashboard' })
  return v.ownerId
}

const SUBJECT_COLS = ['id', 'name', 'agent', 'tool', 'notes', 'created_at'] as const

async function getOwnedSubject(ownerId: string, subjectId: string): Promise<Subject | null> {
  const [s] = await getSql()`select ${getSql()(SUBJECT_COLS as unknown as string[])} from public.subjects where id = ${subjectId} and owner_id = ${ownerId}`
  return (s as Subject | undefined) ?? null
}

async function getOwnedRun(ownerId: string, runId: string): Promise<{ run: Run; subject: Subject } | null> {
  const sql = getSql()
  const [run] = await sql`
    select r.* from public.runs r join public.subjects s on s.id = r.subject_id
    where r.id = ${runId} and s.owner_id = ${ownerId}`
  if (!run) return null
  const subject = await getOwnedSubject(ownerId, run.subject_id)
  return subject ? { run: run as unknown as Run, subject } : null
}

export interface DashboardRun extends Run {
  analysis: RunAnalysis
  eventCount: number
}
export interface DashboardSubject extends Subject {
  runs: DashboardRun[]
}

/** The owner's subjects with every run analysed. `agent` narrows it to one product label. */
async function loadSubjects(ownerId: string, agent?: string): Promise<DashboardSubject[]> {
  const sql = getSql()
  const cols = sql(SUBJECT_COLS as unknown as string[])
  const subjects = (
    agent === undefined
      ? await sql`select ${cols} from public.subjects where owner_id = ${ownerId} order by created_at`
      : await sql`select ${cols} from public.subjects where owner_id = ${ownerId} and agent = ${agent} order by created_at`
  ) as unknown as Subject[]
  if (!subjects.length) return []
  const runs = (await sql`select * from public.runs where subject_id in ${sql(subjects.map((s) => s.id))} order by created_at desc`) as unknown as Run[]
  const events = runs.length
    ? ((await sql`select * from public.run_events where run_id in ${sql(runs.map((r) => r.id))} order by id`) as unknown as RunEvent[])
    : []
  const byRun = new Map<string, RunEvent[]>()
  for (const ev of events) {
    const list = byRun.get(ev.run_id) ?? []
    list.push(ev)
    byRun.set(ev.run_id, list)
  }
  return subjects.map((s) => ({
    ...s,
    runs: runs
      .filter((r) => r.subject_id === s.id)
      .map((r) => {
        const evs = byRun.get(r.id) ?? []
        return { ...r, eventCount: evs.length, analysis: analyzeRun(r, evs) }
      }),
  }))
}

/** Product labels this owner typed before, for the autocomplete. */
function productHistory(subjects: Pick<Subject, 'agent'>[]): string[] {
  const seen = new Map<string, string>()
  for (const s of subjects) {
    const a = s.agent?.trim()
    if (a && pathOf(s) === 'ai' && !seen.has(a.toLowerCase())) seen.set(a.toLowerCase(), a)
  }
  return [...seen.values()]
}

/** Works for everyone: a visitor who hasn't started a test yet just has an empty bench. */
export const getDashboard = createServerFn({ method: 'GET' }).handler(async () => {
  const v = await getViewer()
  const subjects = v.ownerId ? await loadSubjects(v.ownerId) : []
  return {
    origin: getRequestOrigin(),
    subjects,
    products: productHistory(subjects),
    /** not logged in: the tests live in this browser only */
    browserOnly: !v.account,
  }
})

/** Everything for one product's report: all setups sharing the product label, and their runs. */
export const getProductReport = createServerFn({ method: 'GET' })
  .validator((d: { agent: string }) => {
    const agent = typeof d?.agent === 'string' ? d.agent.trim().slice(0, 120) : ''
    if (!agent) throw new Error('Bad product')
    return { agent }
  })
  .handler(async ({ data }) => {
    const ownerId = await requireOwner()
    const subjects = await loadSubjects(ownerId, data.agent)
    if (!subjects.length) throw redirect({ to: '/dashboard' })
    return { agent: data.agent, origin: getRequestOrigin(), subjects }
  })

/**
 * Inserts a run and saves the prompt it is given, in one transaction. The prompt holds the run URL,
 * whose token the database generates, so it is written right after the insert.
 */
async function insertRun(subjectId: string): Promise<Run> {
  const origin = getRequestOrigin()
  return getSql().begin(async (tx) => {
    const [run] = await tx`insert into public.runs (subject_id) values (${subjectId}) returning *`
    const prompt = buildPrompt(runUrl(origin, run.token))
    const [saved] = await tx`
      update public.runs set prompt = ${prompt}, prompt_template = ${PROMPT_TEMPLATE}
      where id = ${run.id} returning *`
    return saved as unknown as Run
  })
}

export type StartTestResult = { runId: string; subjectId: string; token: string }

/**
 * Starts a new setup with one fresh run. Nothing is required: with no labels, an AI test is named
 * "AI test #N" and a self test "Myself". Labels (from Duplicate & edit) are copied as given.
 * A visitor without an owner gets one here (a browser secret in an httpOnly cookie).
 */
export const startTest = createServerFn({ method: 'POST' })
  .validator((d: { path: TestPath; agent?: string | null; tool?: string | null; name?: string | null }) => {
    const path: TestPath = d?.path === 'myself' ? 'myself' : 'ai'
    const agent = path === 'myself' ? HUMAN_AGENT : cleanLabel(d?.agent)
    if (path === 'ai' && agent && pathOf({ agent }) === 'myself') throw new Error('Use "Test myself" for a test you take yourself')
    return { path, agent, tool: path === 'myself' ? null : cleanLabel(d?.tool), name: cleanLabel(d?.name, 120) }
  })
  .handler(async ({ data }): Promise<StartTestResult> => {
    const { ownerId } = await ensureOwner()
    const sql = getSql()
    const existing = (await sql`select name, agent from public.subjects where owner_id = ${ownerId}`) as unknown as Pick<Subject, 'name' | 'agent'>[]
    const name = data.name ?? nextSetupName(data.path, existing)
    const [subject] = await sql`
      insert into public.subjects (name, agent, tool, owner_id)
      values (${name}, ${data.agent}, ${data.tool}, ${ownerId}) returning id`
    const run = await insertRun(subject.id)
    return { runId: run.id, subjectId: subject.id, token: run.token }
  })

/** Run again: the same setup, a fresh URL, appended to the setup's history. */
export const runAgain = createServerFn({ method: 'POST' })
  .validator((d: { subjectId: string }) => {
    if (!isUuid(d?.subjectId)) throw new Error('Bad subject id')
    return d
  })
  .handler(async ({ data }) => {
    const ownerId = await requireOwner()
    if (!(await getOwnedSubject(ownerId, data.subjectId))) throw new Error('Test not found')
    const run = await insertRun(data.subjectId)
    return { runId: run.id, token: run.token }
  })

/**
 * Edit a setup's labels. Labels belong to the setup, so the change shows on every run of it; runs,
 * prompts and evidence are untouched. Empty means unspecified. Self tests keep a name.
 */
export const updateLabels = createServerFn({ method: 'POST' })
  .validator((d: { subjectId: string; agent?: string | null; tool?: string | null; name?: string | null }) => {
    if (!isUuid(d?.subjectId)) throw new Error('Bad subject id')
    const out: { subjectId: string; agent?: string | null; tool?: string | null; name?: string | null } = { subjectId: d.subjectId }
    if (d.agent !== undefined) out.agent = cleanLabel(d.agent)
    if (d.tool !== undefined) out.tool = cleanLabel(d.tool)
    if (d.name !== undefined) out.name = cleanLabel(d.name, 120)
    return out
  })
  .handler(async ({ data }) => {
    const ownerId = await requireOwner()
    const current = await getOwnedSubject(ownerId, data.subjectId)
    if (!current) throw new Error('Test not found')
    const patch: Record<string, string | null> = {}
    if (pathOf(current) === 'myself') {
      if (data.name !== undefined) patch.name = data.name ?? MYSELF_NAME
    } else {
      if (data.agent !== undefined) {
        if (data.agent && pathOf({ agent: data.agent }) === 'myself') throw new Error('"Human" is reserved for tests you take yourself')
        patch.agent = data.agent
      }
      if (data.tool !== undefined) patch.tool = data.tool
    }
    const keys = Object.keys(patch)
    if (!keys.length) return { ok: true }
    const sql = getSql()
    await sql`update public.subjects set ${sql(patch, keys)} where id = ${data.subjectId} and owner_id = ${ownerId}`
    return { ok: true }
  })

export const deleteSubject = createServerFn({ method: 'POST' })
  .validator((d: { id: string }) => {
    if (!isUuid(d?.id)) throw new Error('Bad id')
    return d
  })
  .handler(async ({ data }) => {
    const ownerId = await requireOwner()
    // runs and events cascade
    await getSql()`delete from public.subjects where id = ${data.id} and owner_id = ${ownerId}`
    return { ok: true }
  })

export const deleteRun = createServerFn({ method: 'POST' })
  .validator((d: { id: string }) => {
    if (!isUuid(d?.id)) throw new Error('Bad id')
    return d
  })
  .handler(async ({ data }) => {
    const ownerId = await requireOwner()
    const rows = await getSql()`
      delete from public.runs r using public.subjects s
      where r.id = ${data.id} and s.id = r.subject_id and s.owner_id = ${ownerId}
      returning r.id`
    if (!rows.length) throw new Error('Run not found')
    return { ok: true }
  })

export const getRunDetail = createServerFn({ method: 'GET' })
  .validator((d: { runId: string }) => {
    if (!isUuid(d?.runId)) throw new Error('Bad run id')
    return d
  })
  .handler(async ({ data }) => {
    const ownerId = await requireOwner()
    const owned = await getOwnedRun(ownerId, data.runId)
    if (!owned) throw redirect({ to: '/dashboard' })
    const { run, subject } = owned
    const sql = getSql()
    const [events, siblings, all] = await Promise.all([
      sql`select * from public.run_events where run_id = ${run.id} order by id limit 3000`,
      sql`select id, created_at, status from public.runs where subject_id = ${run.subject_id} order by created_at desc`,
      sql`select agent from public.subjects where owner_id = ${ownerId}`,
    ])
    const evs = events as unknown as RunEvent[]
    const origin = getRequestOrigin()
    return {
      run,
      subject,
      events: evs,
      siblings: siblings as unknown as Pick<Run, 'id' | 'created_at' | 'status'>[],
      analysis: analyzeRun(run, evs),
      origin,
      prompt: promptForRun(origin, run, subject.tool),
      products: productHistory(all as unknown as Pick<Subject, 'agent'>[]),
    }
  })

/**
 * The human pastes what the agent reported. Stored as a `human_report` run event through
 * record_run_event, the same path the test page writes through.
 */
export const reportConfirmationCode = createServerFn({ method: 'POST' })
  .validator((d: { runId: string; reported: string }) => {
    if (!isUuid(d?.runId)) throw new Error('Bad run id')
    return { runId: d.runId, reported: String(d?.reported ?? '').trim().slice(0, 80) }
  })
  .handler(async ({ data }) => {
    const ownerId = await requireOwner()
    const owned = await getOwnedRun(ownerId, data.runId)
    if (!owned) throw new Error('Run not found')
    const match = data.reported.toUpperCase() === owned.run.confirmation_code.toUpperCase()
    if (!(await recordEvent(owned.run.token, 'human_report', { reported: data.reported, match }))) throw new Error('Could not save')
    return { match }
  })

/** The owner types the tool name the agent said it used. Stored as a `tool_report` event, like the confirmation check. */
export const reportToolName = createServerFn({ method: 'POST' })
  .validator((d: { runId: string; tool: string }) => {
    if (!isUuid(d?.runId)) throw new Error('Bad run id')
    return { runId: d.runId, tool: String(d?.tool ?? '').trim().slice(0, 80) }
  })
  .handler(async ({ data }) => {
    const ownerId = await requireOwner()
    const owned = await getOwnedRun(ownerId, data.runId)
    if (!owned) throw new Error('Run not found')
    // recording an event marks a run as started, so only label runs the agent has already visited
    if (!owned.run.started_at) throw new Error('This run has not been visited yet')
    if (!(await recordEvent(owned.run.token, 'tool_report', { tool: data.tool }))) throw new Error('Could not save')
    return { ok: true }
  })
