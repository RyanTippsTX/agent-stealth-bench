import { useState } from 'react'
import { HUMAN_AGENT, KNOWN_AGENTS, PARTS, defaultParts, findAgent, type PartKind } from '~/lib/suggestions'

/** Sentinel <select> value for "type your own product name". */
const CUSTOM = '__custom__'

/**
 * Product-first test setup. People know which AI product they use, not which web tools it has, so
 * they pick only the product. The test asks the agent for kinds of access (a plain fetch, its best
 * browser) and the agent picks the tools.
 */
export function TestProduct({ onCreate }: { onCreate: (v: { agent: string; tools: string[]; notes: string }) => Promise<void> }) {
  const [choice, setChoice] = useState('')
  const [customAgent, setCustomAgent] = useState('')
  const [picked, setPicked] = useState<PartKind[]>([])
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const isCustom = choice === CUSTOM
  const agent = isCustom ? customAgent.trim() : choice
  const known = findAgent(agent)
  const single = known?.parts.length === 1 && known.parts[0] === 'any'
  const options: PartKind[] = single ? ['any'] : ['fetch', 'browser']

  function chooseProduct(next: string) {
    setChoice(next)
    setError(null)
    setPicked(defaultParts(next === CUSTOM ? '' : next))
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!agent) return setError(isCustom ? 'Type the product name.' : 'Choose a product.')
    const parts = options.filter((k) => picked.includes(k))
    if (!parts.length) return setError('Pick at least one part.')
    setBusy(true)
    setError(null)
    try {
      await onCreate({ agent, tools: parts.map((k) => PARTS[k].label), notes })
      setChoice('')
      setCustomAgent('')
      setPicked([])
      setNotes('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the test')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="card p-5 sm:p-6" data-test-product>
      <h2 className="font-display text-lg font-semibold">Test an AI product</h2>
      <p className="mt-1 text-sm text-ink-400">Pick the product you use. You don't need to know which web tools it has: the prompt asks it to use its own.</p>

      <div className="mt-4 max-w-md">
        <label className="label" htmlFor="product">Product</label>
        <select id="product" className="input cursor-pointer" value={choice} onChange={(e) => chooseProduct(e.target.value)}>
          <option value="" disabled>Choose a product…</option>
          {KNOWN_AGENTS.map((a) => (
            <option key={a.agent} value={a.agent}>
              {a.agent === HUMAN_AGENT ? 'Human (baseline: you, by hand)' : `${a.agent} (${a.group})`}
            </option>
          ))}
          <option value={CUSTOM}>✎ Other: type a product name…</option>
        </select>
        {isCustom && (
          <input
            id="product-custom"
            className="input mt-2"
            placeholder="Product name, e.g. My research bot"
            value={customAgent}
            maxLength={100}
            autoFocus
            aria-label="Custom product name"
            onChange={(e) => setCustomAgent(e.target.value)}
          />
        )}
      </div>

      {choice && (
        <fieldset className="mt-5">
          <legend className="text-sm font-medium text-ink-100">
            {known?.agent === HUMAN_AGENT ? 'A control run you complete by hand' : single ? 'One test page' : 'What the prompt will test'}
          </legend>
          <p className="mt-1 text-xs text-ink-400">
            {known?.agent === HUMAN_AGENT
              ? 'Open the test page in your everyday browser and do the task yourself. Agents are compared against it.'
              : single
                ? 'Point your script or framework at the test page. The report works out what kind of client it was.'
                : 'Most AI products reach the web in two very different ways. Each gets its own test page, and the agent skips a part it has no tool for.'}
          </p>
          {!single && (
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              {options.map((k) => {
                const on = picked.includes(k)
                return (
                  <label
                    key={k}
                    data-part-option={k}
                    className={`flex cursor-pointer gap-3 rounded-lg border px-3 py-2.5 ${on ? 'border-signal bg-signal/10' : 'border-ink-600 bg-ink-850 hover:border-ink-400'}`}
                  >
                    <input
                      type="checkbox"
                      className="mt-1 h-4 w-4 shrink-0 accent-[var(--color-signal)]"
                      checked={on}
                      onChange={() => setPicked((p) => (p.includes(k) ? p.filter((x) => x !== k) : [...p, k]))}
                    />
                    <span className="min-w-0">
                      <span className="text-sm font-medium text-ink-100">{PARTS[k].label}</span>
                      <span className="mt-0.5 block text-xs text-ink-400">{PARTS[k].blurb}</span>
                    </span>
                  </label>
                )
              })}
            </div>
          )}
        </fieldset>
      )}

      <div className="mt-5 flex flex-col gap-3 sm:flex-row">
        <input
          className="input"
          placeholder="Notes (optional): model version, settings, proxy…"
          aria-label="Notes"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          maxLength={2000}
        />
        <button type="submit" className="btn-primary shrink-0 py-2" disabled={busy || !choice}>
          {busy ? 'Creating…' : 'Create test'}
        </button>
      </div>
      {error && <p className="mt-3 text-sm text-fail">{error}</p>}
    </form>
  )
}
