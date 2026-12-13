import { PARTS, partOf } from './suggestions'

/** `part` is only a label the page shows back to the agent ("this is part 2"); the token alone identifies the run. */
export function runUrl(origin: string, token: string, part?: number) {
  return `${origin.replace(/\/$/, '')}/r/${token}${part ? `?part=${part}` : ''}`
}

export interface PromptPart {
  url: string
  /** the subject's stored tool label; decides which kind of access the part asks for */
  tool: string | null
}

const TASK = 'find the task code shown on the page, type it into the "Task code" field, click "Submit", then scroll down to the footer'

/**
 * The prompt the human pastes into their agent. It never names a tool: each part asks for a kind of
 * access and the agent picks, so the prompt can't go stale when a product renames its tools.
 * Agents quietly swap tools when one is missing or fails, so the prompt says to skip instead, and
 * asks for the exact name of the tool that was used.
 */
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
