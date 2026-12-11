import { createFileRoute } from '@tanstack/react-router'
import { getSupabaseServerClient } from '~/server/supabase.server'
import { analyzeRun } from '~/lib/signals'
import { buildSkillMd } from '~/lib/skill'
import type { Run, RunEvent } from '~/lib/types'

/** Authenticated download of a generated SKILL.md for one run. */
export const Route = createFileRoute('/api/skill/$runId')({
  server: {
    handlers: {
      GET: async ({ params }) => {
        if (!/^[0-9a-f-]{36}$/i.test(params.runId)) return new Response('Not found', { status: 404 })
        const supabase = getSupabaseServerClient()
        const { data: auth } = await supabase.auth.getUser()
        if (!auth.user) return new Response('Sign in first', { status: 401 })
        const { data: run } = await supabase.from('runs').select('*').eq('id', params.runId).maybeSingle()
        if (!run) return new Response('Not found', { status: 404 })
        const [{ data: subject }, { data: events }] = await Promise.all([
          supabase.from('subjects').select('name').eq('id', run.subject_id).single(),
          supabase.from('run_events').select('*').eq('run_id', run.id).order('id').limit(3000),
        ])
        const analysis = analyzeRun(run as Run, (events ?? []) as RunEvent[])
        const md = buildSkillMd({ subjectName: subject?.name ?? 'agent', analysis, runDate: new Date(run.created_at).toISOString().slice(0, 10) })
        return new Response(md, {
          headers: {
            'content-type': 'text/markdown; charset=utf-8',
            'content-disposition': 'attachment; filename="SKILL.md"',
            'cache-control': 'no-store',
          },
        })
      },
    },
  },
})
