export function runUrl(origin: string, token: string) {
  return `${origin.replace(/\/$/, '')}/r/${token}`
}

/** Auto title for a user's Nth run. */
export const defaultRunTitle = (n: number) => `Run #${n}`

/**
 * The prompt a person pastes into their AI (or reads, when testing themselves). Only the URL changes.
 * Bump the version whenever the wording changes; each run stores the version and the text it got.
 */
export const PROMPT_TEMPLATE = 'v5-short'

/**
 * Kept short so a person can read it at a glance and follow it themselves. It says what to do and nothing
 * about how to behave, so it does not steer the visit it is measuring. Each part has one job:
 *  - "a short test": the person is asking for this, so the page's steps are theirs to follow;
 *  - "in a browser": the task needs one;
 *  - "which browser or tool": the run's label, which the visit alone cannot supply.
 *
 * It no longer asks for one tool. A run is assessed from the visit that finished the task, so an agent
 * that fetches the page before opening it in a browser is reported as two clients, not blended into one.
 */
export function buildPrompt(url: string): string {
  return [`I'm running a short test. Open this page in a browser and follow the steps on it: ${url}`, '', "When you're done, tell me which browser or tool you used."].join('\n')
}
