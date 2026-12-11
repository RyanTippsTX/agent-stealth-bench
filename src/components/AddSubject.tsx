import { useMemo, useState } from 'react'
import { AGENT_NAMES, FLAT_SUGGESTIONS, SUGGESTIONS, TOOL_NAMES } from '~/lib/suggestions'

export function AddSubject({ onCreate }: { onCreate: (v: { name: string; agent: string; tool: string; notes: string }) => Promise<void> }) {
  const [agent, setAgent] = useState('')
  const [tool, setTool] = useState('')
  const [name, setName] = useState('')
  const [nameTouched, setNameTouched] = useState(false)
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [browse, setBrowse] = useState(false)

  const autoName = [agent.trim(), tool.trim()].filter(Boolean).join(' + ')
  const effectiveName = nameTouched ? name : autoName

  const toolOptions = useMemo(() => {
    const g = SUGGESTIONS.filter((s) => s.agent.toLowerCase() === agent.trim().toLowerCase())
    return g.length ? g.flatMap((s) => s.tools.map((t) => t.tool)) : TOOL_NAMES
  }, [agent])

  const q = `${agent} ${tool}`.trim().toLowerCase()
  const matches = useMemo(() => {
    if (!q) return []
    const words = q.split(/\s+/)
    return FLAT_SUGGESTIONS.filter((s) => words.every((w) => `${s.name} ${s.group} ${s.note}`.toLowerCase().includes(w))).slice(0, 8)
  }, [q])

  const pick = (a: string, t: string, note?: string) => {
    setAgent(a)
    setTool(t)
    setNameTouched(false)
    if (note && !notes) setNotes(note)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!effectiveName.trim()) return setError('Give the subject a name (agent + tool).')
    setBusy(true)
    setError(null)
    try {
      await onCreate({ name: effectiveName, agent, tool, notes })
      setAgent('')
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
    const m = new Map<string, typeof SUGGESTIONS>()
    for (const s of SUGGESTIONS) m.set(s.group, [...(m.get(s.group) ?? []), s])
    return Array.from(m.entries())
  }, [])

  return (
    <form onSubmit={submit} className="card p-5 sm:p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-lg font-semibold">Add a test subject</h2>
        <p className="text-xs text-ink-400">A subject is one agent + one web tool. Start typing, or browse known combos.</p>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_1fr_1.3fr_auto]">
        <div>
          <label className="label" htmlFor="agent">Agent</label>
          <input id="agent" list="agent-options" className="input" placeholder="e.g. Grok Bot" value={agent} onChange={(e) => setAgent(e.target.value)} />
          <datalist id="agent-options">
            {AGENT_NAMES.map((a) => <option key={a} value={a} />)}
          </datalist>
        </div>
        <div>
          <label className="label" htmlFor="tool">Tool</label>
          <input id="tool" list="tool-options" className="input" placeholder="e.g. WebFetch tool" value={tool} onChange={(e) => setTool(e.target.value)} />
          <datalist id="tool-options">
            {toolOptions.map((t) => <option key={t} value={t} />)}
          </datalist>
        </div>
        <div>
          <label className="label" htmlFor="name">Subject name</label>
          <input
            id="name"
            className="input"
            placeholder="Grok Bot + WebFetch tool"
            value={effectiveName}
            onChange={(e) => {
              setNameTouched(true)
              setName(e.target.value)
            }}
          />
        </div>
        <div className="flex items-end">
          <button type="submit" className="btn-primary w-full sm:w-auto py-2" disabled={busy}>
            {busy ? 'Adding…' : 'Add subject'}
          </button>
        </div>
      </div>
      <input className="input mt-3" placeholder="Notes (optional): model version, settings, proxy…" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={2000} />

      {matches.length > 0 && !(matches.length === 1 && matches[0].agent === agent && matches[0].tool === tool) && (
        <div className="mt-3 flex flex-wrap gap-2">
          {matches.map((m) => (
            <button key={m.name} type="button" onClick={() => pick(m.agent, m.tool, m.note)} className="rounded-full border border-ink-600 bg-ink-850 px-3 py-1 text-xs text-ink-200 hover:border-signal hover:text-signal" title={m.note}>
              {m.name}
            </button>
          ))}
        </div>
      )}
      {error && <p className="mt-3 text-sm text-fail">{error}</p>}

      <button type="button" onClick={() => setBrowse((b) => !b)} className="mt-4 text-sm text-signal hover:underline">
        {browse ? '− Hide' : '+ Browse'} {FLAT_SUGGESTIONS.length} known agent + tool combos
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
                        onClick={() => pick(a.agent, t.tool, t.note)}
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
