import { useMemo, useState } from 'react'
import { COMBO_COUNT, KNOWN_AGENTS, defaultToolFor, findAgent, subjectName, toolsFor, type KnownAgent } from '~/lib/suggestions'

/** Sentinel <select> value for "type your own agent name". */
const CUSTOM = '__custom__'

export function AddSubject({ onCreate }: { onCreate: (v: { name: string; agent: string; tool: string; notes: string }) => Promise<void> }) {
  const [agentChoice, setAgentChoice] = useState('')
  const [customAgent, setCustomAgent] = useState('')
  const [tool, setTool] = useState('')
  const [name, setName] = useState('')
  const [nameTouched, setNameTouched] = useState(false)
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [browse, setBrowse] = useState(false)

  const isCustomAgent = agentChoice === CUSTOM
  const agent = isCustomAgent ? customAgent : agentChoice
  const knownTools = toolsFor(agent)
  const autoName = subjectName(agent, tool)
  const effectiveName = nameTouched ? name : autoName

  /** Switch agent. A tool that came from the old agent's list (or the default) is replaced; a custom typed tool is kept. */
  function changeAgent(nextChoice: string, nextCustom = customAgent) {
    const next = nextChoice === CUSTOM ? nextCustom : nextChoice
    const fromList = tool === '' || toolsFor(agent).some((t) => t.tool === tool)
    setAgentChoice(nextChoice)
    setCustomAgent(nextCustom)
    if (fromList) setTool(defaultToolFor(next))
  }

  function pickCombo(a: KnownAgent, t: string) {
    setAgentChoice(a.agent)
    setTool(t)
    setNameTouched(false)
    setBrowse(false)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!agent.trim()) return setError(isCustomAgent ? 'Type the custom agent name.' : 'Choose an agent.')
    if (!effectiveName.trim()) return setError('Give the subject a name.')
    setBusy(true)
    setError(null)
    try {
      await onCreate({ name: effectiveName.trim(), agent: agent.trim(), tool: tool.trim(), notes })
      setAgentChoice('')
      setCustomAgent('')
      setTool('')
      setName('')
      setNotes('')
      setNameTouched(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create subject')
    } finally {
      setBusy(false)
    }
  }

  const groups = useMemo(() => {
    const m = new Map<string, KnownAgent[]>()
    for (const a of KNOWN_AGENTS) m.set(a.group, [...(m.get(a.group) ?? []), a])
    return Array.from(m.entries())
  }, [])

  return (
    <form onSubmit={submit} className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-lg font-semibold">Add a test subject</h2>
        <p className="text-xs text-ink-400">A subject is one agent + one web tool.</p>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {/* Agent */}
        <div>
          <label className="label" htmlFor="agent">Agent</label>
          <select
            id="agent"
            className="input cursor-pointer"
            value={agentChoice}
            onChange={(e) => changeAgent(e.target.value)}
          >
            <option value="" disabled>Choose an agent…</option>
            {KNOWN_AGENTS.map((a) => (
              <option key={a.agent} value={a.agent}>
                {a.agent === 'Human' ? 'Human (baseline: you, by hand)' : `${a.agent} (${a.group})`}
              </option>
            ))}
            <option value={CUSTOM}>✎ Other: type a custom agent name…</option>
          </select>
          {isCustomAgent ? (
            <input
              id="agent-custom"
              className="input mt-2"
              placeholder="Custom agent name, e.g. My research bot"
              value={customAgent}
              maxLength={120}
              autoFocus
              aria-label="Custom agent name"
              onChange={(e) => changeAgent(CUSTOM, e.target.value)}
            />
          ) : (
            <p className="mt-1.5 text-xs text-ink-400">
              Not listed?{' '}
              <button type="button" className="text-signal hover:underline" onClick={() => changeAgent(CUSTOM)}>
                Type a custom agent name
              </button>
            </p>
          )}
        </div>

        {/* Subject name */}
        <div>
          <label className="label" htmlFor="name">Subject name</label>
          <input
            id="name"
            className="input"
            placeholder="Grok Bot · WebFetch"
            value={effectiveName}
            maxLength={200}
            onChange={(e) => {
              setNameTouched(true)
              setName(e.target.value)
            }}
          />
          <p className="mt-1.5 text-xs text-ink-400">
            {nameTouched && name !== autoName ? (
              <>
                Custom name.{' '}
                <button type="button" className="text-signal hover:underline" onClick={() => setNameTouched(false)}>
                  Reset to auto{autoName ? ` (${autoName})` : ''}
                </button>
              </>
            ) : (
              'Auto-filled from agent + tool. Edit it to use your own.'
            )}
          </p>
        </div>
      </div>

      {/* Tool */}
      <fieldset className="mt-5">
        <legend className="label">Tool</legend>
        {knownTools.length > 0 ? (
          <>
            <p className="mb-2 text-xs text-ink-400">Known tools for {findAgent(agent)?.agent}. Pick one, or type a custom tool below.</p>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3" role="group" aria-label={`Known tools for ${agent}`}>
              {knownTools.map((t) => {
                const selected = t.tool === tool
                return (
                  <button
                    key={t.tool}
                    type="button"
                    data-tool-option={t.tool}
                    aria-pressed={selected}
                    onClick={() => setTool(t.tool)}
                    className={`rounded-lg border px-3 py-2 text-left transition-colors cursor-pointer ${
                      selected ? 'border-signal bg-signal/10' : 'border-ink-600 bg-ink-850 hover:border-ink-400'
                    }`}
                  >
                    <span className="flex items-center gap-2 text-sm font-medium">
                      <span
                        aria-hidden
                        className={`h-3 w-3 shrink-0 rounded-full border ${selected ? 'border-signal bg-signal' : 'border-ink-500'}`}
                      />
                      <span className={selected ? 'text-signal' : 'text-ink-100'}>{t.tool}</span>
                    </span>
                    <span className="mt-0.5 block pl-5 text-xs text-ink-400">{t.note}</span>
                  </button>
                )
              })}
            </div>
          </>
        ) : (
          <p className="mb-2 text-xs text-ink-400">
            {agent.trim() ? 'No known tools for this agent. Type the tool it used.' : 'Choose an agent to see its known tools, or type any tool.'}
          </p>
        )}
        {knownTools.length > 0 && (
          <label className="mt-3 block text-xs text-ink-400" htmlFor="tool">Or type a custom tool</label>
        )}
        <input
          id="tool"
          className="input mt-1.5"
          aria-label={knownTools.length ? undefined : 'Tool'}
          placeholder={knownTools.length ? 'e.g. Playwright + residential proxy' : 'Tool, e.g. WebFetch'}
          value={knownTools.some((t) => t.tool === tool) ? '' : tool}
          maxLength={120}
          onChange={(e) => setTool(e.target.value)}
        />
      </fieldset>

      <div className="mt-4 flex flex-col gap-3 sm:flex-row">
        <input
          className="input"
          placeholder="Notes (optional): model version, settings, proxy…"
          aria-label="Notes"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          maxLength={2000}
        />
        <button type="submit" className="btn-primary shrink-0 py-2" disabled={busy}>
          {busy ? 'Adding…' : 'Add subject'}
        </button>
      </div>
      {error && <p className="mt-3 text-sm text-fail">{error}</p>}

      <button type="button" onClick={() => setBrowse((b) => !b)} className="mt-4 text-sm text-signal hover:underline">
        {browse ? '− Hide' : '+ Browse'} all {COMBO_COUNT} known agent + tool combos
      </button>
      {browse && (
        <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {groups.map(([group, agents]) => (
            <div key={group} className="rounded-xl border border-ink-700 bg-ink-950/60 p-4">
              <div className="text-xs font-semibold uppercase tracking-wider text-ink-400">{group}</div>
              {agents.map((a) => (
                <div key={a.agent} className="mt-3">
                  <div className="text-sm font-medium">{a.agent}</div>
                  <div className="mt-1.5 flex flex-wrap gap-1.5">
                    {a.tools.map((t) => (
                      <button
                        key={t.tool}
                        type="button"
                        title={t.note}
                        onClick={() => pickCombo(a, t.tool)}
                        className="rounded-full border border-ink-700 px-2.5 py-0.5 text-xs text-ink-300 hover:border-signal hover:text-signal"
                      >
                        {t.tool}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
    </form>
  )
}
