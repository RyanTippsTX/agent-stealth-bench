import { useState } from 'react'
import { HUMAN_AGENT, KNOWN_AGENTS, findAgent, mainPart } from '~/lib/suggestions'

/** Sentinel <select> value for "type your own product name". */
const CUSTOM = '__custom__'

export interface NewTest {
  agent: string
  label: string
  notes: string
  fetch: boolean
}

/**
 * Product-first test setup: pick the product, get one prompt that asks it to use its best web tool.
 * Everything else (a title for a variant, a note, the extra page-fetch run) is optional and tucked away.
 */
export function TestProduct({ onCreate }: { onCreate: (v: NewTest) => Promise<void> }) {
  const [choice, setChoice] = useState('')
  const [customAgent, setCustomAgent] = useState('')
  const [label, setLabel] = useState('')
  const [notes, setNotes] = useState('')
  const [fetch, setFetch] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const isCustom = choice === CUSTOM
  const agent = isCustom ? customAgent.trim() : choice
  const known = findAgent(agent)
  const isAgent = mainPart(agent) === 'browser'

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!agent) return setError(isCustom ? 'Type the product name.' : 'Choose a product.')
    setBusy(true)
    setError(null)
    try {
      await onCreate({ agent, label, notes, fetch: fetch && isAgent })
      setChoice('')
      setCustomAgent('')
      setLabel('')
      setNotes('')
      setFetch(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the test')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form onSubmit={submit} className="card p-5 sm:p-6" data-test-product>
      <h2 className="font-display text-lg font-semibold">Test an AI product</h2>
      <p className="mt-1 text-sm text-ink-400">Pick the product you use. The prompt asks it to visit a test page with the best web tool it has.</p>

      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-start">
        <div className="min-w-0 flex-1 sm:max-w-md">
          <label className="label" htmlFor="product">Product</label>
          <select id="product" className="input cursor-pointer" value={choice} onChange={(e) => { setChoice(e.target.value); setError(null) }}>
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
        <button type="submit" className="btn-primary shrink-0 py-2 sm:mt-[1.625rem]" disabled={busy || !choice}>
          {busy ? 'Creating…' : 'Create test'}
        </button>
      </div>
      {known?.selfRun && (
        <p className="mt-2 text-xs text-ink-400">
          {known.agent === HUMAN_AGENT
            ? 'A control run: open the test page in your everyday browser and do the task yourself. Agents are compared against it.'
            : 'Point your script or framework at the test page. The report works out what kind of client it was.'}
        </p>
      )}
      {error && <p className="mt-3 text-sm text-fail">{error}</p>}

      <details className="mt-4 text-sm" data-more-options>
        <summary className="cursor-pointer text-ink-400 hover:text-ink-100">More options</summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="test-label">Title for this setup (optional)</label>
            <input
              id="test-label"
              className="input"
              placeholder="e.g. traffic via home network"
              value={label}
              maxLength={60}
              onChange={(e) => setLabel(e.target.value)}
            />
            <p className="mt-1.5 text-xs text-ink-400">Testing the same product twice with different settings? Give each one a title so you can tell them apart.</p>
          </div>
          <div>
            <label className="label" htmlFor="test-notes">Notes (optional)</label>
            <input id="test-notes" className="input" placeholder="Model version, settings, proxy…" value={notes} maxLength={2000} onChange={(e) => setNotes(e.target.value)} />
          </div>
        </div>
        {isAgent && (
          <label className="mt-3 flex cursor-pointer items-start gap-2 text-ink-300" data-fetch-option>
            <input type="checkbox" className="mt-1 h-4 w-4 accent-[var(--color-signal)]" checked={fetch} onChange={(e) => setFetch(e.target.checked)} />
            <span>
              Also test a plain page fetch
              <span className="block text-xs text-ink-400">
                Adds a second part to the prompt: how the product looks when it only downloads a link, without a browser. Useful for comparison; not needed for the main result.
              </span>
            </span>
          </label>
        )}
      </details>
    </form>
  )
}
