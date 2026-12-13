import { useState } from 'react'
import { ANY_TOOL, HUMAN_AGENT, KNOWN_AGENTS, findAgent, type ToolOption } from '~/lib/suggestions'
import { isTestable } from '~/lib/tiers'
import { TierChip } from './TierChip'

/** Sentinel <select> value for "type your own product name". */
const CUSTOM = '__custom__'

const testable = (tools: ToolOption[]) => tools.filter((t) => isTestable(t.tier)).map((t) => t.tool)

/**
 * Product-first test setup. People know which AI product they use, not which web tools it has, so
 * they pick the product and this lists the ways it reaches the web, all selected by default.
 */
export function TestProduct({ onCreate }: { onCreate: (v: { agent: string; tools: string[]; notes: string }) => Promise<void> }) {
  const [choice, setChoice] = useState('')
  const [customAgent, setCustomAgent] = useState('')
  const [picked, setPicked] = useState<string[]>([])
  const [extra, setExtra] = useState<string[]>([])
  const [draft, setDraft] = useState('')
  const [notes, setNotes] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const isCustom = choice === CUSTOM
  const agent = isCustom ? customAgent.trim() : choice
  const known = findAgent(agent)
  const tools = known?.tools ?? []
  const best = tools.filter((t) => t.recommended).map((t) => t.tool)
  const isHuman = known?.agent === HUMAN_AGENT
  // a catch-all part only makes sense when the tools share a conversation the agent can choose within
  const offerAny = !isHuman && !known?.separateSessions
  const selected = picked.filter((t) => t === ANY_TOOL || extra.includes(t) || tools.some((o) => o.tool === t))

  function chooseProduct(next: string) {
    setChoice(next)
    setExtra([])
    setError(null)
    const k = next === CUSTOM ? undefined : findAgent(next)
    if (!k) setPicked([ANY_TOOL])
    else if (k.agent === HUMAN_AGENT) setPicked([k.tools[0].tool])
    else setPicked(testable(k.tools))
  }

  const toggle = (t: string) => setPicked((p) => (p.includes(t) ? p.filter((x) => x !== t) : [...p, t]))

  function addExtra() {
    const t = draft.trim().slice(0, 100)
    if (!t) return
    if (![...tools.map((o) => o.tool), ...extra].some((x) => x.toLowerCase() === t.toLowerCase())) setExtra((e) => [...e, t])
    setPicked((p) => (p.includes(t) ? p : [...p, t]))
    setDraft('')
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!agent) return setError(isCustom ? 'Type the product name.' : 'Choose a product.')
    if (!selected.length) return setError('Pick at least one way it reaches the web.')
    setBusy(true)
    setError(null)
    try {
      // keep catalog order so the prompt's parts read naturally, catch-all last
      const order = [...tools.map((o) => o.tool), ...extra, ANY_TOOL]
      await onCreate({ agent, tools: order.filter((t) => selected.includes(t)), notes })
      setChoice('')
      setCustomAgent('')
      setPicked([])
      setExtra([])
      setNotes('')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the test')
    } finally {
      setBusy(false)
    }
  }

  const row = (t: string, o?: ToolOption) => {
    const on = selected.includes(t)
    const off = o ? !isTestable(o.tier) : false
    return (
      <label
        key={t}
        data-tool-option={t}
        className={`flex gap-3 rounded-lg border px-3 py-2.5 ${off ? 'border-ink-800 opacity-60' : on ? 'border-signal bg-signal/10 cursor-pointer' : 'border-ink-600 bg-ink-850 hover:border-ink-400 cursor-pointer'}`}
      >
        <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-[var(--color-signal)]" checked={on && !off} disabled={off} onChange={() => toggle(t)} />
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="text-sm font-medium text-ink-100">{t}</span>
            {o && <TierChip tier={o.tier} />}
            {o?.recommended && <span className="rounded-full bg-signal/15 px-2 py-0.5 text-[11px] text-signal">Most capable</span>}
          </span>
          <span className="mt-0.5 block text-xs text-ink-400">
            {t === ANY_TOOL
              ? 'A catch-all part: the agent uses any web tool it has that is not listed here, and tells you its name.'
              : o
                ? o.note
                : 'Your own tool.'}
            {off && ' Cannot be tested: a search tool never opens the page itself.'}
            {o?.session && !off && <span className="text-ink-300"> Separate prompt: lives in {o.session}.</span>}
          </span>
        </span>
      </label>
    )
  }

  return (
    <form onSubmit={submit} className="card p-5 sm:p-6" data-test-product>
      <h2 className="font-display text-lg font-semibold">Test an AI product</h2>
      <p className="mt-1 text-sm text-ink-400">Pick the product you use. We list the ways it can reach the web and write one prompt that tests them.</p>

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
            {isHuman
              ? 'Which browser will you use?'
              : tools.length > 1
                ? `${known!.agent} can reach the web ${tools.length} ways. Which do you want to test?`
                : tools.length === 1
                  ? `${known!.agent} reaches the web one way`
                  : 'Which web tools does it have?'}
          </legend>
          <p className="mt-1 text-xs text-ink-400">
            {isHuman
              ? 'A control run you complete by hand. Agents are compared against it.'
              : tools.length > 1
                ? "They look very different to a website, so each one is tested on its own. Not sure which you have? Leave them all on: the agent skips any it doesn't have."
                : tools.length === 1
                  ? 'Add another below if your setup has more.'
                  : "We don't know this product's tools. Add the ones you know below, or leave the catch-all on and the agent will use its usual web tool and name it."}
          </p>
          {tools.length > 1 && !isHuman && (
            <div className="mt-2 flex flex-wrap gap-2 text-xs">
              <button type="button" className="btn-ghost py-1" onClick={() => setPicked([...testable(tools), ...extra])}>All (recommended)</button>
              {best.length > 0 && (
                <button type="button" className="btn-ghost py-1" onClick={() => setPicked(best)}>Most capable only</button>
              )}
            </div>
          )}
          <div className="mt-3 grid gap-2 sm:grid-cols-2">
            {tools.map((o) => row(o.tool, o))}
            {extra.map((t) => row(t))}
            {offerAny && row(ANY_TOOL)}
          </div>
          {!isHuman && (
            <div className="mt-3 flex max-w-md gap-2">
              <input
                className="input"
                placeholder="Add a tool we didn't list, e.g. Playwright + proxy"
                aria-label="Add a tool"
                value={draft}
                maxLength={100}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    addExtra()
                  }
                }}
              />
              <button type="button" className="btn-ghost shrink-0" onClick={addExtra}>Add</button>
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
          {busy ? 'Creating…' : selected.length > 1 ? `Create test (${selected.length} tools)` : 'Create test'}
        </button>
      </div>
      {error && <p className="mt-3 text-sm text-fail">{error}</p>}
    </form>
  )
}
