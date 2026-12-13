import { Link, createFileRoute, useRouter } from '@tanstack/react-router'
import { useServerFn } from '@tanstack/react-start'
import { useEffect, useMemo, useState } from 'react'
import { createProductTest, createRun, getProductReport, reportToolName } from '~/server/data.functions'
import { SiteHeader } from '~/components/SiteHeader'
import { CopyButton } from '~/components/CopyButton'
import { RunPrompts } from '~/components/RunPrompt'
import { RiskBadge, RunStatusBadge, STATUS_STYLE, StatusGlyph } from '~/components/Status'
import { TierChip } from '~/components/TierChip'
import { KEY_FACTS, buildSkill, buildSkillPrompt, factFor, rankTools, recommend, toolResult } from '~/lib/report'
import { isLive } from '~/lib/run-progress'
import { PARTS, mainPart, partOf } from '~/lib/suggestions'
import { TIER_META, type ToolTier } from '~/lib/tiers'
import { timeAgo } from '~/lib/time'

export const Route = createFileRoute('/_authed/products/$agent')({
  loader: ({ params }) => getProductReport({ data: { agent: params.agent } }),
  head: ({ params }) => ({ meta: [{ title: `${params.agent} report — Agent Stealth Bench` }] }),
  component: ProductReport,
})

function ProductReport() {
  const { agent, origin, subjects } = Route.useLoaderData()
  const { user } = Route.useRouteContext()
  const router = useRouter()
  const createTest = useServerFn(createProductTest)
  const saveTool = useServerFn(reportToolName)
  const newRun = useServerFn(createRun)
  const [busy, setBusy] = useState(false)
  const [showSkill, setShowSkill] = useState(true)

  async function busyWhile(fn: () => Promise<unknown>) {
    setBusy(true)
    try {
      await fn()
      await router.invalidate()
    } finally {
      setBusy(false)
    }
  }
  const hasFetch = subjects.some((s) => partOf(s.tool) === 'fetch')

  const results = useMemo(() => rankTools(subjects.map(toolResult)), [subjects])
  const rec = useMemo(() => recommend(results), [results])
  const tested = results.filter((r) => r.tested)
  const skill = useMemo(() => buildSkill(agent, results), [agent, results])
  const skillPrompt = useMemo(() => buildSkillPrompt(agent, skill), [agent, skill])

  // Runs that still need the agent: the newest run of each tool, when it hasn't been visited.
  const waiting = subjects
    .map((s) => ({ subject: s, run: s.runs[0] }))
    .filter((x) => x.run && !x.run.analysis.observed)
    .map((x) => ({ tool: x.subject.tool, token: x.run.token, name: x.subject.name }))

  const live = subjects.some((s) => s.runs.some((r) => isLive(r.analysis.progress.state, r.created_at)))
  useEffect(() => {
    if (!live) return
    const id = setInterval(() => {
      if (document.visibilityState === 'visible') router.invalidate()
    }, 6000)
    return () => clearInterval(id)
  }, [live, router])

  // Kinds of tool present, least exposed first, each with the tools that turned out to be that kind.
  const tiers = Array.from(new Set(results.map((r) => r.tier).filter((t): t is ToolTier => !!t))).sort(
    (a, b) => TIER_META[a].exposure - TIER_META[b].exposure,
  )

  return (
    <div className="min-h-screen">
      <SiteHeader user={user} />
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-8" data-product-report={agent}>
        <div>
          <Link to="/dashboard" className="text-sm text-ink-400 hover:text-ink-100">← Dashboard</Link>
          <div className="mt-2 flex flex-wrap items-end justify-between gap-4">
            <div>
              <h1 className="font-display text-3xl font-semibold tracking-tight">{agent}</h1>
              <p className="mt-1 text-ink-400">
                {tested.length} of {results.length} test{results.length === 1 ? '' : 's'} run
                {live && <span className="ml-3 inline-flex items-center gap-2 text-xs"><span className="h-2 w-2 rounded-full bg-signal animate-pulse" />Updating while runs are in progress</span>}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {mainPart(agent) === 'browser' && !hasFetch && (
                <button className="text-xs text-ink-400 hover:text-ink-100" disabled={busy} data-add-fetch onClick={() => busyWhile(() => createTest({ data: { agent, fetch: 'only' } }))}>
                  + Also test a plain page fetch
                </button>
              )}
              <button
                className="btn-ghost"
                disabled={busy}
                title="Test the same product again with a different setting, app or mode, under its own title."
                data-add-setup
                onClick={() => {
                  const label = prompt('Title for this setup, e.g. "traffic via home network" or "desktop app"')?.trim()
                  if (label) return busyWhile(() => createTest({ data: { agent, label } }))
                }}
              >
                + Test another setup
              </button>
              <button className="btn-ghost" disabled={busy} onClick={() => busyWhile(() => Promise.all(subjects.map((s) => newRun({ data: { subjectId: s.id } }))))}>
                {busy ? 'Creating…' : 'Test again'}
              </button>
            </div>
          </div>
        </div>

        {waiting.length > 0 && (
          <section className="card border-signal/40 p-5 sm:p-6">
            <p className="text-xs uppercase tracking-wider text-signal">Waiting for your agent</p>
            <p className="mt-1 text-sm text-ink-400">
              {waiting.length} test page{waiting.length === 1 ? ' has' : 's have'} not been visited yet. Paste the prompt into {agent}, set up the way that test's title says.
            </p>
            <div className="mt-4 space-y-4">
              {waiting.map((w) => (
                <div key={w.token}>
                  {waiting.length > 1 && <div className="mb-1.5 text-sm font-medium text-ink-100">{w.name}</div>}
                  <RunPrompts origin={origin} agent={agent} items={[w]} />
                </div>
              ))}
            </div>
          </section>
        )}

        {/* 1. Which tool to use */}
        <section className="card p-5 sm:p-6" data-recommendation>
          <p className="text-xs uppercase tracking-wider text-ink-400">Verdict</p>
          <h2 className="mt-1 font-display text-2xl font-semibold">{rec.headline}</h2>
          <ul className="mt-3 list-disc space-y-1.5 pl-5 text-ink-200">
            {rec.points.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </section>

        {/* 2. Side by side */}
        <section className="space-y-3">
          <h2 className="font-display text-xl font-semibold">{results.length > 1 ? 'Side by side' : 'What a website saw'}</h2>
          <div className="card overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm" data-tool-comparison>
              <thead>
                <tr className="border-b border-ink-700 text-left align-bottom">
                  <th className="p-3 font-normal text-ink-400">{results.length > 1 ? 'Least detectable first' : ''}</th>
                  {results.map((r) => (
                    <th key={r.subject.id} className="p-3 font-normal" data-tool-column={r.subject.name} data-observed={r.tier}>
                      <div className="font-medium text-ink-100">{r.subject.name}</div>
                      {r.asked === 'fetch' && <div className="text-xs text-ink-400">{PARTS.fetch.label}</div>}
                      <div className="mt-1.5"><TierChip tier={r.tier} /></div>
                      {r.tested && r.run && (
                        <ToolName
                          key={r.run.id}
                          initial={r.run.analysis.reportedTool ?? ''}
                          onSave={async (tool) => {
                            await saveTool({ data: { runId: r.run!.id, tool } })
                            await router.invalidate()
                          }}
                        />
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                <tr className="border-b border-ink-800">
                  <td className="p-3 text-ink-300">Bot risk score</td>
                  {results.map((r) => (
                    <td key={r.subject.id} className="p-3">
                      {r.tested && r.run ? (
                        <Link to="/runs/$runId" params={{ runId: r.run.id }} className="inline-flex items-center gap-2 hover:underline" title="Open the full run">
                          <RiskBadge score={r.score} label={r.run.analysis.risk.label} />
                          <span className="text-xs text-ink-400">{r.run.analysis.risk.label}</span>
                        </Link>
                      ) : (
                        <span className="text-xs text-ink-500">Not tested</span>
                      )}
                    </td>
                  ))}
                </tr>
                {KEY_FACTS.map((f) => (
                  <tr key={f.id} className="border-b border-ink-800">
                    <td className="p-3 text-ink-300">{f.label}</td>
                    {results.map((r) => {
                      const fact = factFor(r, f.id)
                      const st = STATUS_STYLE[fact.status]
                      return (
                        <td key={r.subject.id} className="p-3" data-fact={f.id} data-status={fact.status}>
                          <div className="flex items-start gap-2">
                            <span className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-xs font-semibold ${st.bg} ${st.text}`} title={st.label}>
                              <StatusGlyph status={fact.status} />
                            </span>
                            <span className="text-xs leading-snug text-ink-400">{fact.summary}</span>
                          </div>
                        </td>
                      )
                    })}
                  </tr>
                ))}
                <tr>
                  <td className="p-3 text-ink-300">Run</td>
                  {results.map((r) => (
                    <td key={r.subject.id} className="p-3 text-xs text-ink-400">
                      {r.run ? (
                        <div className="space-y-1">
                          <RunStatusBadge state={r.run.analysis.progress.state} />
                          <div suppressHydrationWarning>{timeAgo(r.run.created_at)}</div>
                          {r.pendingRun && <div className="text-warn">A newer run is waiting</div>}
                        </div>
                      ) : (
                        'No runs'
                      )}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
          {tested.some((r) => r.check) && (
            <ul className="space-y-1.5 text-sm" data-tier-checks>
              {tested.map(
                (r) =>
                  r.check && (
                    <li key={r.subject.id} data-mismatch={r.check.mismatch} className={r.check.mismatch ? 'text-warn' : 'text-ink-400'}>
                      <span className="font-medium text-ink-200">{r.tool}:</span> {r.check.mismatch ? '⚠ ' : ''}
                      {r.check.message}
                    </li>
                  ),
              )}
            </ul>
          )}
        </section>

        {/* 3. Why they differ */}
        {tiers.length > 0 && (
        <section className="space-y-3">
          <div>
            <h2 className="font-display text-xl font-semibold">What kind of tool this is</h2>
            <p className="mt-1 text-sm text-ink-400 max-w-3xl">
              Most of what a website can learn follows from the kind of tool, not the AI model behind it. This is what showed up for {agent}.
            </p>
          </div>
          <div className="grid gap-3 md:grid-cols-2">
            {tiers.map((t) => {
              const m = TIER_META[t]
              const here = results.filter((r) => r.tier === t)
              return (
                <div key={t} className="card p-4" data-tier-card={t}>
                  <div className="flex flex-wrap items-center gap-2">
                    <TierChip tier={t} />
                    <span className="text-xs text-ink-400">{here.map((r) => r.tool).join(' · ')}</span>
                  </div>
                  <p className="mt-3 text-sm text-ink-200">{m.what}</p>
                  <p className="mt-2 text-sm text-ink-300"><span className="text-ink-400">What a site sees: </span>{m.sees}</p>
                  <p className="mt-2 text-sm text-ink-300"><span className="text-ink-400">What that means: </span>{m.outcome}</p>
                </div>
              )
            })}
          </div>
        </section>
        )}

        {/* 4. What exposes each tool */}
        {tested.length > 0 && (
          <section className="space-y-3">
            <h2 className="font-display text-xl font-semibold">What gives it away</h2>
            <div className="grid gap-3 md:grid-cols-2">
              {tested.map((r) => (
                <div key={r.subject.id} className="card p-4">
                  <div className="flex items-center justify-between gap-3">
                    <div className="font-medium">{r.tool}</div>
                    <Link to="/runs/$runId" params={{ runId: r.run!.id }} className="text-xs text-signal hover:underline">All 45 checks →</Link>
                  </div>
                  {r.tells.length === 0 ? (
                    <p className="mt-3 text-sm text-pass">Nothing was flagged.</p>
                  ) : (
                    <ul className="mt-3 space-y-2">
                      {r.tells.slice(0, 6).map((t) => (
                        <li key={t.id} className="flex items-start gap-2 text-sm">
                          <span className={`mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-xs font-semibold ${STATUS_STYLE[t.status].bg} ${STATUS_STYLE[t.status].text}`}>
                            <StatusGlyph status={t.status} />
                          </span>
                          <span className="min-w-0">
                            <span className="text-ink-100">{t.name}</span>
                            <span className={`ml-2 text-[11px] ${t.fixable ? 'text-pass' : 'text-ink-500'}`}>{t.fixable ? 'agent can change this' : 'built into the tool'}</span>
                            <span className="block text-xs text-ink-400">{t.summary}</span>
                          </span>
                        </li>
                      ))}
                      {r.tells.length > 6 && <li className="text-xs text-ink-500">and {r.tells.length - 6} more</li>}
                    </ul>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        {/* 5. Skill */}
        <section className="card p-5 sm:p-6" data-skill>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-2xl">
              <p className="text-xs uppercase tracking-wider text-ink-400">Teach your agent</p>
              <h2 className="mt-1 font-display text-xl font-semibold">Web access skill for {agent}</h2>
              <p className="mt-1 text-sm text-ink-400">
                A playbook built from {tested.length === 1 ? 'this test' : `all ${tested.length} tests`}: what exposes the agent, what it can change, and when to ask you for a different tool.
                Read it, then paste the prompt into {agent} and it saves the playbook as a skill.
              </p>
            </div>
            {tested.length > 0 && (
              <div className="flex flex-wrap gap-2">
                <CopyButton text={skillPrompt} label="Copy prompt for your agent" className="btn-primary py-1.5" />
                <button
                  className="btn-ghost"
                  onClick={() => {
                    const url = URL.createObjectURL(new Blob([skill], { type: 'text/markdown' }))
                    const a = document.createElement('a')
                    a.href = url
                    a.download = 'SKILL.md'
                    a.click()
                    URL.revokeObjectURL(url)
                  }}
                >
                  ⬇ SKILL.md
                </button>
              </div>
            )}
          </div>
          {tested.length === 0 ? (
            <p className="mt-4 text-sm text-ink-400">The skill is written from results. Run the test first.</p>
          ) : (
            <>
              <button className="mt-4 text-sm text-signal hover:underline" onClick={() => setShowSkill((v) => !v)}>
                {showSkill ? '− Hide' : '+ Show'} the exact text your agent will receive
              </button>
              {showSkill && (
                <pre data-skill-text className="mt-3 max-h-[32rem] overflow-auto whitespace-pre-wrap break-words rounded-lg border border-ink-700 bg-ink-950 p-4 font-mono text-xs leading-relaxed text-ink-300">{skillPrompt}</pre>
              )}
            </>
          )}
        </section>
      </main>
    </div>
  )
}

/** Small inline field for the tool name the agent reported; it becomes the run's label everywhere. */
function ToolName({ initial, onSave }: { initial: string; onSave: (tool: string) => Promise<void> }) {
  const [value, setValue] = useState(initial)
  const [saving, setSaving] = useState(false)
  const dirty = value.trim() !== initial
  return (
    <form
      className="mt-2 flex max-w-56 gap-1"
      data-tool-name
      onSubmit={async (e) => {
        e.preventDefault()
        if (!dirty) return
        setSaving(true)
        try {
          await onSave(value)
        } finally {
          setSaving(false)
        }
      }}
    >
      <input
        className="min-w-0 flex-1 rounded-md border border-ink-700 bg-ink-950 px-2 py-1 text-xs text-ink-100 placeholder:text-ink-500"
        placeholder="Tool the agent named"
        aria-label="Tool the agent said it used"
        value={value}
        maxLength={80}
        onChange={(e) => setValue(e.target.value)}
      />
      {dirty && (
        <button className="rounded-md border border-signal/50 px-2 text-xs text-signal" disabled={saving}>
          {saving ? '…' : 'Save'}
        </button>
      )}
    </form>
  )
}
