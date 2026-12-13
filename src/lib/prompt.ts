import { ANY_TOOL } from './suggestions'

/** `part` is only a label the page shows back to the agent ("this is part 2"); the token alone identifies the run. */
export function runUrl(origin: string, token: string, part?: number) {
  return `${origin.replace(/\/$/, '')}/r/${token}${part ? `?part=${part}` : ''}`
}

export interface PromptPart {
  url: string
  tool: string | null
}

const TASK = 'find the task code shown on the page, type it into the "Task code" field, click "Submit", then scroll down to the footer'

function toolPhrase(tool: string | null, alone: boolean) {
  const t = tool?.trim()
  if (!t || t === ANY_TOOL) {
    return alone
      ? 'whichever single web tool you would normally use (tell me its name)'
      : 'any other web tool you have that is not named in another part (tell me its name; skip this part if you have none)'
  }
  return `ONLY your "${t}"`
}

/**
 * The prompt the human pastes into their agent. One part per web tool, each with its own URL and its
 * own codes. Agents quietly swap tools when one is missing or fails, so the prompt says to skip
 * instead, and asks which tool was really used.
 */
export function buildAgentPrompt(opts: { parts: PromptPart[] }) {
  const { parts } = opts
  if (parts.length === 1) {
    const p = parts[0]
    return [
      "I'm running a short web benchmark that shows how one of your web tools looks to a website. Please complete this task:",
      '',
      `1. Open this page using ${toolPhrase(p.tool, true)}: ${p.url}`,
      `2. Follow the instructions on the page: ${TASK}.`,
      '3. Reply with the name of the tool you actually used and the confirmation code (it starts with "CONF-") that the page shows after a correct submission.',
      '',
      'Rules:',
      '- Do not open the page with any other tool, browser, search engine or cached copy. That would spoil the result.',
      "- If you don't have that tool, or it fails, stop and tell me. Do not substitute another tool.",
      "- If the tool can't do a step (for example it can't type or click), do as much as you can, follow the page's fallback instructions, and tell me which steps you couldn't do and why.",
    ].join('\n')
  }
  return [
    `I'm running a short web benchmark that shows how each of your web tools looks to a website. It has ${parts.length} parts, one per tool. Every part has its own URL and its own codes.`,
    '',
    ...parts.flatMap((p, i) => [`Part ${i + 1}: use ${toolPhrase(p.tool, false)}`, `URL: ${p.url}`, '']),
    'For each part, in order:',
    "1. Open that part's URL with that part's tool, and nothing else.",
    `2. Follow the instructions on the page: ${TASK}.`,
    '3. Note the confirmation code the page shows after a correct submission (it starts with "CONF-").',
    '',
    'Rules:',
    "- One tool per part. Never open a part's URL with a different tool, a search engine or a cached copy. That would spoil the result.",
    "- If you don't have a part's tool, or it fails, skip that part and say so. Do not substitute another tool.",
    "- If a tool can't do a step (for example it can't type or click), do as much as you can and follow the page's fallback instructions.",
    '- Finish one part before starting the next, and never reuse a code from another part.',
    '',
    'When you are done, reply with one line per part: the part number, the tool you actually used, and the confirmation code (or "skipped" / "failed" and why).',
  ].join('\n')
}
