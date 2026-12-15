/**
 * Who a test is for, and the optional labels people attach to it.
 *
 * A "setup" is one subject row: who is being tested (your AI, or yourself) plus the browsing method
 * you intended. Labels are only for organizing: they never change the prompt, the test page or the
 * scoring, and nothing is guessed from a product name.
 *
 * Stored in the existing subjects columns, so no schema change:
 * - agent: the AI product label, or HUMAN_AGENT for a "Test myself" setup. Null = unspecified.
 * - tool: the browsing method label. Null = unspecified (distinct from an explicit METHOD_DEFAULT).
 * - name: a stable fallback title, "AI test #12" or "Myself", set at creation. Myself setups can rename it.
 */

export type TestPath = 'ai' | 'myself'

/** The agent value that marks a "Test myself" setup (older "Human" control rows read the same way). */
export const HUMAN_AGENT = 'Human'

export const PRODUCT_SUGGESTIONS = ['ChatGPT', 'Claude Code', 'Gemini', 'Grok', 'Perplexity']

export const METHOD_DEFAULT = 'Default / Let the AI decide'
export const METHOD_SUGGESTIONS = [METHOD_DEFAULT, 'Built-in browser', 'Browser extension', 'Local browser', 'Third-party browsing service']

export const MYSELF_NAME = 'Myself'
const AI_NAME = /^AI test #(\d+)$/

export interface SetupLabels {
  name: string
  agent: string | null
  tool: string | null
}

export function pathOf(s: Pick<SetupLabels, 'agent'>): TestPath {
  return s.agent?.trim().toLowerCase() === HUMAN_AGENT.toLowerCase() ? 'myself' : 'ai'
}

/** Clean a free-text label: trimmed, length-capped, empty means unspecified (null). */
export function cleanLabel(v: unknown, max = 100): string | null {
  return typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null
}

/** Fallback name for a new setup. Numbers keep separate unlabeled tests apart, and never repeat after a delete. */
export function nextSetupName(path: TestPath, existing: Pick<SetupLabels, 'name' | 'agent'>[]): string {
  if (path === 'myself') {
    const n = existing.filter((s) => pathOf(s) === 'myself').length
    return n === 0 ? MYSELF_NAME : `${MYSELF_NAME} #${n + 1}`
  }
  let max = existing.filter((s) => pathOf(s) === 'ai').length
  for (const s of existing) {
    const m = AI_NAME.exec(s.name)
    if (m) max = Math.max(max, Number(m[1]))
  }
  return `AI test #${max + 1}`
}

/** Row title: the product when one was given, else the fallback name. Myself setups use their name. */
export function setupTitle(s: SetupLabels): string {
  if (pathOf(s) === 'myself') return s.name
  return s.agent?.trim() || s.name
}

/** Secondary line: what keeps two "ChatGPT" rows apart (the fallback name) and the browsing method. */
export function setupSubtitle(s: SetupLabels): string {
  if (pathOf(s) === 'myself') return ''
  const title = setupTitle(s)
  return [s.name !== title ? s.name : '', s.tool?.trim() ?? ''].filter(Boolean).join(' · ')
}

/** Whether the method label asks the user to set something up before pasting the prompt. */
export function methodNeedsSetup(tool: string | null | undefined): boolean {
  const t = tool?.trim()
  return !!t && t.toLowerCase() !== METHOD_DEFAULT.toLowerCase()
}

// ---------------------------------------------------------------------------------------------
// Legacy: tests created before labels existed stored the kind of access the prompt asked for in
// `tool`. Kept so older reports still say what was asked; new tests never use these.

export type PartKind = 'browser' | 'fetch' | 'any'

export const PARTS: Record<PartKind, { label: string; ask: string }> = {
  browser: {
    label: 'Best web tool',
    ask: 'the most capable web tool you have: the one you would pick to log in to a website and use it. It should load the page in a real browser, run its JavaScript and let you type and click. If you have several, prefer a browser on my own computer (my own Chrome, a browser extension, a desktop app\'s built-in browser) over one in the cloud',
  },
  fetch: {
    label: 'Page fetch (no browser)',
    ask: 'a plain page fetch. Use your simplest tool for downloading a web page without a browser (a fetch or "read URL" tool, or curl)',
  },
  any: {
    label: 'Web tool',
    ask: 'whichever single web tool you would normally use',
  },
}

/** Which kind of access an older subject's prompt asked for. Labels from the new flow are `any`: no expectation. */
export function partOf(tool: string | null | undefined): PartKind {
  const t = (tool ?? '').trim()
  if (t === PARTS.browser.label) return 'browser'
  if (t === PARTS.fetch.label) return 'fetch'
  return 'any'
}
