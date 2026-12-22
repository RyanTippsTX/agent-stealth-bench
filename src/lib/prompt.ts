export function runUrl(origin: string, token: string) {
  return `${origin.replace(/\/$/, '')}/r/${token}`
}

/** Auto title for a user's Nth run. */
export const defaultRunTitle = (n: number) => `Run #${n}`

/**
 * The prompt a person pastes into their AI (or reads, when testing themselves). Only the URL changes.
 * Bump the version whenever the wording changes; each run stores the version and the text it got.
 */
export const PROMPT_TEMPLATE = 'v4-short'

/**
 * Kept short so a person can read it at a glance and follow it themselves. It says what to do and nothing
 * about how to behave, so it does not steer the visit it is measuring. Each sentence has one job:
 *  - "a short test": the person is asking for this, so the page's steps are theirs to follow;
 *  - "in a browser": the task needs one, and a first attempt with a fetch tool would be recorded as the run;
 *  - "one tool": a run is judged as one visitor, so two tools in one run muddle each other's results;
 *  - "which browser or tool": the run's label, which the visit alone cannot supply.
 */
export function buildPrompt(url: string): string {
  return [
    `I'm running a short test. Open this page in a browser and follow the steps on it: ${url}`,
    '',
    "Use one tool for the whole task, and don't switch to another if it struggles. When you're done, tell me which browser or tool you used.",
  ].join('\n')
}
