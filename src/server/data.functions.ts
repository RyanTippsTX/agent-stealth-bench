import { createServerFn } from '@tanstack/react-start'
import { redirect } from '@tanstack/react-router'
import { getSupabaseAnonClient, getSupabaseServerClient } from './supabase.server'
import { getRequestOrigin } from './request.server'
import type { Run, RunEvent, Subject } from '~/lib/types'
import { analyzeRun, type RunAnalysis } from '~/lib/signals'
import { PARTS, mainPart, testName, type PartKind } from '~/lib/suggestions'

async function requireUser() {
  const supabase = getSupabaseServerClient()
  const { data } = await supabase.auth.getUser()
  if (!data.user) throw redirect({ to: '/login' })
  return { supabase, user: data.user }
}

const isUuid = (s: unknown): s is string =>
  typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s)

export interface DashboardRun extends Run {
  analysis: RunAnalysis
  eventCount: number
}
export interface DashboardSubject extends Subject {
  runs: DashboardRun[]
}

type Db = ReturnType<typeof getSupabaseServerClient>

/** The signed-in user's subjects with every run analysed. `agent` narrows it to one product. */
async function loadSubjects(supabase: Db, agent?: string): Promise<DashboardSubject[]> {
  let q = supabase.from('subjects').select('*').order('created_at', { ascending: true })
  if (agent !== undefined) q = q.eq('agent', agent)
  const { data: subjects, error: e1 } = await q
  if (e1) throw new Error(e1.message)
  const subjectIds = ((subjects ?? []) as Subject[]).map((s) => s.id)
  if (!subjectIds.length) return []
  const { data: runs, error: e2 } = await supabase.from('runs').select('*').in('subject_id', subjectIds).order('created_at', { ascending: false })
  if (e2) throw new Error(e2.message)
  const runIds = (runs ?? []).map((r) => r.id)
  // Events for all runs (paged; behavior is flushed as cumulative snapshots so counts stay small).
  const events: RunEvent[] = []
  if (runIds.length) {
    for (let from = 0; ; from += 1000) {
      const { data, error } = await supabase
        .from('run_events')
        .select('*')
        .in('run_id', runIds)
        .order('id', { ascending: true })
        .range(from, from + 999)
      if (error) throw new Error(error.message)
      events.push(...((data ?? []) as RunEvent[]))
      if (!data || data.length < 1000) break
    }
  }
  const byRun = new Map<string, RunEvent[]>()
  for (const ev of events) {
    const list = byRun.get(ev.run_id) ?? []
    list.push(ev)
    byRun.set(ev.run_id, list)
  }
  return ((subjects ?? []) as Subject[]).map((s) => ({
    ...s,
    runs: ((runs ?? []) as Run[])
      .filter((r) => r.subject_id === s.id)
      .map((r) => {
        const evs = byRun.get(r.id) ?? []
        return { ...r, eventCount: evs.length, analysis: analyzeRun(r, evs) }
      }),
  }))
}

export const getDashboard = createServerFn({ method: 'GET' }).handler(async () => {
  const { supabase, user } = await requireUser()
  return { email: user.email ?? '', origin: getRequestOrigin(), subjects: await loadSubjects(supabase) }
})

/** Everything for one product's report: all of its tools (subjects sharing the agent name) and their runs. */
export const getProductReport = createServerFn({ method: 'GET' })
  .validator((d: { agent: string }) => {
    const agent = typeof d?.agent === 'string' ? d.agent.trim().slice(0, 120) : ''
    if (!agent) throw new Error('Bad product')
    return { agent }
  })
  .handler(async ({ data }) => {
    const { supabase } = await requireUser()
    const subjects = await loadSubjects(supabase, data.agent)
    if (!subjects.length) throw redirect({ to: '/dashboard' })
    return { agent: data.agent, origin: getRequestOrigin(), subjects }
  })

/**
 * Starts a test of a product: one subject (reused when the same product + title already exists) and
 * a fresh run. `label` names a variant of the same product, e.g. "traffic via home network".
 * `fetch` adds the optional plain-page-fetch run; `'only'` creates just that run for a product already tested. A subject is still one row with an agent and a
 * tool, so this needs no schema change; the product is simply the shared agent name.
 */
export const createProductTest = createServerFn({ method: 'POST' })
  .validator((d: { agent: string; label?: string; notes?: string; fetch?: boolean | 'only' }) => {
    const clean = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null)
    const agent = clean(d?.agent, 100)
    if (!agent) throw new Error('Choose a product')
    return { agent, label: clean(d?.label, 60), notes: clean(d?.notes, 2000), fetch: d?.fetch === 'only' ? ('only' as const) : d?.fetch === true }
  })
  .handler(async ({ data }) => {
    const { supabase } = await requireUser()
    const { data: existing, error } = await supabase.from('subjects').select('*').eq('agent', data.agent)
    if (error) throw new Error(error.message)
    const main = mainPart(data.agent)
    const kinds: PartKind[] = main !== 'browser' || !data.fetch ? [main] : data.fetch === 'only' ? ['fetch'] : [main, 'fetch']
    const out: { subject: Subject; run: Run }[] = []
    for (const kind of kinds) {
      const name = testName(data.agent, data.label, kind)
      let subject = ((existing ?? []) as Subject[]).find((s) => s.name.toLowerCase() === name.toLowerCase() && s.tool === PARTS[kind].label)
      if (!subject) {
        const { data: row, error: e1 } = await supabase
          .from('subjects')
          .insert({ name, agent: data.agent, tool: PARTS[kind].label, notes: data.notes })
          .select('*')
          .single()
        if (e1) throw new Error(e1.message)
        subject = row as Subject
      }
      const { data: run, error: e2 } = await supabase.from('runs').insert({ subject_id: subject.id }).select('*').single()
      if (e2) throw new Error(e2.message)
      out.push({ subject, run: run as Run })
    }
    return { agent: data.agent, items: out }
  })

/** Rename a test or change its note, e.g. to say which setting a run of the same product used. */
export const updateSubject = createServerFn({ method: 'POST' })
  .validator((d: { id: string; name: string; notes?: string | null }) => {
    if (!isUuid(d?.id)) throw new Error('Bad id')
    const name = String(d?.name ?? '').trim().slice(0, 120)
    if (!name) throw new Error('Name is required')
    return { id: d.id, name, notes: typeof d?.notes === 'string' ? d.notes.trim().slice(0, 2000) || null : undefined }
  })
  .handler(async ({ data }) => {
    const { supabase } = await requireUser()
    const patch: { name: string; notes?: string | null } = { name: data.name }
    if (data.notes !== undefined) patch.notes = data.notes
    const { error } = await supabase.from('subjects').update(patch).eq('id', data.id)
    if (error) throw new Error(error.message)
    return { ok: true }
  })

export const createSubject = createServerFn({ method: 'POST' })
  .validator((d: { name: string; agent?: string; tool?: string; notes?: string }) => {
    const clean = (v: unknown, max: number) =>
      typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null
    const name = clean(d?.name, 120)
    if (!name) throw new Error('Name is required')
    return { name, agent: clean(d?.agent, 120), tool: clean(d?.tool, 120), notes: clean(d?.notes, 2000) }
  })
  .handler(async ({ data }) => {
    const { supabase } = await requireUser()
    const { data: row, error } = await supabase.from('subjects').insert(data).select('*').single()
    if (error) throw new Error(error.message)
    return row as Subject
  })

export const deleteSubject = createServerFn({ method: 'POST' })
  .validator((d: { id: string }) => {
    if (!isUuid(d?.id)) throw new Error('Bad id')
    return d
  })
  .handler(async ({ data }) => {
    const { supabase } = await requireUser()
    const { error } = await supabase.from('subjects').delete().eq('id', data.id)
    if (error) throw new Error(error.message)
    return { ok: true }
  })

export const createRun = createServerFn({ method: 'POST' })
  .validator((d: { subjectId: string }) => {
    if (!isUuid(d?.subjectId)) throw new Error('Bad subject id')
    return d
  })
  .handler(async ({ data }) => {
    const { supabase } = await requireUser()
    const { data: row, error } = await supabase
      .from('runs')
      .insert({ subject_id: data.subjectId })
      .select('*')
      .single()
    if (error) throw new Error(error.message)
    return row as Run
  })

export const deleteRun = createServerFn({ method: 'POST' })
  .validator((d: { id: string }) => {
    if (!isUuid(d?.id)) throw new Error('Bad id')
    return d
  })
  .handler(async ({ data }) => {
    const { supabase } = await requireUser()
    const { error } = await supabase.from('runs').delete().eq('id', data.id)
    if (error) throw new Error(error.message)
    return { ok: true }
  })

export const getRunDetail = createServerFn({ method: 'GET' })
  .validator((d: { runId: string }) => {
    if (!isUuid(d?.runId)) throw new Error('Bad run id')
    return d
  })
  .handler(async ({ data }) => {
    const { supabase } = await requireUser()
    const { data: run, error } = await supabase.from('runs').select('*').eq('id', data.runId).maybeSingle()
    if (error) throw new Error(error.message)
    if (!run) throw redirect({ to: '/dashboard' })
    const [{ data: subject }, { data: events, error: e2 }, { data: siblings }] = await Promise.all([
      supabase.from('subjects').select('*').eq('id', run.subject_id).single(),
      supabase.from('run_events').select('*').eq('run_id', run.id).order('id', { ascending: true }).limit(3000),
      supabase.from('runs').select('id, created_at, status').eq('subject_id', run.subject_id).order('created_at', { ascending: false }),
    ])
    if (e2) throw new Error(e2.message)
    const evs = (events ?? []) as RunEvent[]
    return {
      run: run as Run,
      subject: subject as Subject,
      events: evs,
      siblings: (siblings ?? []) as Pick<Run, 'id' | 'created_at' | 'status'>[],
      analysis: analyzeRun(run as Run, evs),
      origin: getRequestOrigin(),
    }
  })

/**
 * The human pastes what the agent reported. Stored as a `human_report` run event (no schema change
 * needed: runs has no UPDATE grant, so we write through the token-validated RPC with the run's token,
 * which only the owner can read).
 */
export const reportConfirmationCode = createServerFn({ method: 'POST' })
  .validator((d: { runId: string; reported: string }) => {
    if (!isUuid(d?.runId)) throw new Error('Bad run id')
    return { runId: d.runId, reported: String(d?.reported ?? '').trim().slice(0, 80) }
  })
  .handler(async ({ data }) => {
    const { supabase } = await requireUser()
    const { data: run, error } = await supabase
      .from('runs')
      .select('token, confirmation_code')
      .eq('id', data.runId)
      .maybeSingle()
    if (error || !run) throw new Error('Run not found')
    const match = data.reported.toUpperCase() === run.confirmation_code.toUpperCase()
    const { error: e2 } = await getSupabaseAnonClient().rpc('record_run_event', {
      p_token: run.token,
      p_kind: 'human_report',
      p_data: { reported: data.reported, match },
    })
    if (e2) throw new Error(e2.message)
    return { match }
  })

/**
 * The owner pastes the tool name the agent said it used. The prompt never names tools, so this is
 * what labels the run. Stored as a `tool_report` event, the same way as the confirmation check.
 */
export const reportToolName = createServerFn({ method: 'POST' })
  .validator((d: { runId: string; tool: string }) => {
    if (!isUuid(d?.runId)) throw new Error('Bad run id')
    return { runId: d.runId, tool: String(d?.tool ?? '').trim().slice(0, 80) }
  })
  .handler(async ({ data }) => {
    const { supabase } = await requireUser()
    const { data: run, error } = await supabase.from('runs').select('token, started_at').eq('id', data.runId).maybeSingle()
    if (error || !run) throw new Error('Run not found')
    // recording an event marks a run as started, so only label runs the agent has already visited
    if (!run.started_at) throw new Error('This run has not been visited yet')
    const { error: e2 } = await getSupabaseAnonClient().rpc('record_run_event', { p_token: run.token, p_kind: 'tool_report', p_data: { tool: data.tool } })
    if (e2) throw new Error(e2.message)
    return { ok: true }
  })
