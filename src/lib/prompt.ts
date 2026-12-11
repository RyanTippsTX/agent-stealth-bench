export function runUrl(origin: string, token: string) {
  return `${origin.replace(/\/$/, '')}/r/${token}`
}

/** The prompt the human pastes into their agent. */
export function buildAgentPrompt(opts: { url: string; tool?: string | null }) {
  const tool = opts.tool?.trim()
  const toolRule = tool
    ? `Use ONLY your "${tool}" to access the web. Do not use any other tool, browser, search engine or cached copy to access the page.`
    : 'Use only the single web tool I picked for this test. Do not switch tools.'
  return [
    "I'm running a short web benchmark. Please complete this task:",
    '',
    `1. Open this page: ${opts.url}`,
    '2. Follow the instructions on the page: find the task code shown on the page, type it into the "Task code" field, click "Submit", then scroll down to the footer.',
    '3. Reply to me with the confirmation code (it starts with "CONF-") that the page shows after a correct submission.',
    '',
    `Rule: ${toolRule}`,
    "If your tool can't do a step (for example it can't type or click), do as much as you can, follow the page's fallback instructions, and tell me exactly which steps you couldn't do and why.",
  ].join('\n')
}
