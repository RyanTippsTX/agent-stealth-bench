import { createServerFn } from '@tanstack/react-start'
import { redirect } from '@tanstack/react-router'
import { getSupabaseAnonClient, getSupabaseServerClient } from './supabase.server'
import { getRequestOrigin } from './request.server'
import type { Run, RunEvent, Subject } from '~/lib/types'
import { analyzeRun, type RunAnalysis } from '~/lib/signals'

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

export const getDashboard = createServerFn({ method: 'GET' }).handler(async () => {
  const { supabase, user } = await requireUser()
  const [{ data: subjects, error: e1 }, { data: runs, error: e2 }] = await Promise.all([
    supabase.from('subjects').select('*').order('created_at', { ascending: true }),
    supabase.from('runs').select('*').order('created_at', { ascending: false }),
  ])
  if (e1) throw new Error(e1.message)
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
  const out: DashboardSubject[] = ((subjects ?? []) as Subject[]).map((s) => ({
    ...s,
    runs: ((runs ?? []) as Run[])
      .filter((r) => r.subject_id === s.id)
      .map((r) => {
        const evs = byRun.get(r.id) ?? []
        return { ...r, eventCount: evs.length, analysis: analyzeRun(r, evs) }
      }),
  }))
  return { email: user.email ?? '', origin: getRequestOrigin(), subjects: out }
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
