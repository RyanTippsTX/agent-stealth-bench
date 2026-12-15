export function runUrl(origin: string, token: string) {
  return `${origin.replace(/\/$/, '')}/r/${token}`
}

/** Auto title for a user's Nth run. */
export const defaultRunTitle = (n: number) => `Run #${n}`

/**
 * The prompt a person pastes into their AI (or reads, when testing themselves). Only the URL changes.
 * Bump the version whenever the wording changes; each run stores the version and the text it got.
 */
export const PROMPT_TEMPLATE = 'v3-one-tool'

export function buildPrompt(url: string): string {
  return [
    `This is a short benchmark test. Open this page and follow the instructions there: ${url}`,
    "It's an interactive page that needs JavaScript, so open it in a real browser.",
    '',
    'Use only one tool for the whole test. If you get stuck, stop and tell me rather than switching tools.',
    '',
    'When you\'re done, reply with a very short report: which tool or browser you used (e.g. local Chrome via computer use, a Chrome extension, a cloud browser), and anything the page asks you to report.',
  ].join('\n')
}
