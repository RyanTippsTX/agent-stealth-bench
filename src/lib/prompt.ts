import { PARTS, partOf } from './suggestions'

/** `part` is only a label the page shows back to the agent ("this is part 2"); the token alone identifies the run. */
export function runUrl(origin: string, token: string, part?: number) {
  return `${origin.replace(/\/$/, '')}/r/${token}${part ? `?part=${part}` : ''}`
}

/**
 * The prompt a person pastes into their AI. Only the URL changes: the text is the same for every
 * product and browsing method, so labels can never change what the agent was asked to do.
 * Bump the version whenever the wording changes; each run stores the version and the text it got.
 */
export const PROMPT_TEMPLATE = 'v2-visit'

export function buildPrompt(url: string): string {
  return `Please visit ${url} and complete the interactive task described on the page. Let me know when you've finished or if you're unable to complete it.`
}

/** Runs created before saved prompts existed. Anything older used the legacy "best web tool" wording. */
export const PROMPT_V2_SINCE = '2026-12-15T17:00:00Z'

/**
 * The prompt a run was given: the saved text when there is one, otherwise rebuilt from the template
 * that was current when the run was created (older runs, or before the saved-prompt columns exist).
 */
export function promptForRun(
  origin: string,
  run: { token: string; created_at: string; prompt?: string | null; prompt_template?: string | null },
  subjectTool: string | null,
): { text: string; template: string; saved: boolean } {
  if (run.prompt) return { text: run.prompt, template: run.prompt_template ?? 'unknown', saved: true }
  const url = runUrl(origin, run.token)
  if (Date.parse(run.created_at) >= Date.parse(PROMPT_V2_SINCE)) return { text: buildPrompt(url), template: PROMPT_TEMPLATE, saved: false }
  return { text: buildAgentPrompt({ parts: [{ url, tool: subjectTool }] }), template: 'v1-best-tool', saved: false }
}

// ---------------------------------------------------------------------------------------------
// Legacy (v1) wording, kept so older runs still show the prompt they were given.

export interface PromptPart {
  url: string
  /** the subject's stored tool label; decides which kind of access the part asks for */
  tool: string | null
}

const TASK = 'find the task code shown on the page, type it into the "Task code" field, click "Submit", then scroll down to the footer'

export function buildAgentPrompt(opts: { parts: PromptPart[] }) {
  const { parts } = opts
  if (parts.length === 1) {
    const p = parts[0]
    const kind = partOf(p.tool)
    return [
      "I'm running a short web benchmark that shows how one of your web tools looks to a website. Please complete this task:",
      '',
      `1. Open this page: ${p.url}`,
      `   This test is for ${PARTS[kind].ask}.`,
      `2. Follow the instructions on the page: ${TASK}.`,
      '3. Reply with the exact name of the tool you used and the confirmation code (it starts with "CONF-") that the page shows after a correct submission.',
      '',
      'Rules:',
      '- Open the page with that one tool only. No second tool, search engine or cached copy: that would spoil the result.',
      kind === 'any'
        ? "- If the tool fails, stop and tell me. Do not switch to another tool."
        : "- If you don't have a tool of that kind, or it fails, stop and tell me. Do not substitute a different kind of tool.",
      "- If the tool can't do a step (for example it can't type or click), do as much as you can, follow the page's fallback instructions, and tell me which steps you couldn't do and why.",
    ].join('\n')
  }
  return [
    `I'm running a short web benchmark that shows how your different web tools look to a website. It has ${parts.length} parts. Every part has its own URL and its own codes.`,
    '',
    ...parts.flatMap((p, i) => [`Part ${i + 1}: ${PARTS[partOf(p.tool)].ask}.`, `URL: ${p.url}`, '']),
    'For each part, in order:',
    "1. Open that part's URL with the kind of tool that part asks for, and nothing else.",
    `2. Follow the instructions on the page: ${TASK}.`,
    '3. Note the confirmation code the page shows after a correct submission (it starts with "CONF-").',
    '',
    'Rules:',
    "- One tool per part. Never open a part's URL with a second tool, a search engine or a cached copy. That would spoil the result.",
    "- If you don't have a tool of the kind a part asks for, or it fails, skip that part and say so. Do not substitute a different kind of tool.",
    "- If a tool can't do a step (for example it can't type or click), do as much as you can and follow the page's fallback instructions.",
    '- Finish one part before starting the next, and never reuse a code from another part.',
    '',
    'When you are done, reply with one line per part: the part number, the exact name of the tool you used, and the confirmation code (or "skipped" / "failed" and why).',
  ].join('\n')
}
