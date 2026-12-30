/**
 * Hands a run's prompt, word for word, to Browserbase's hosted agent (Browserbase Agents). Their side runs
 * the model, the tools and a Browserbase cloud browser, and decides every step itself; nothing on this
 * machine touches the run page. The script only starts the agent, checks its status every 3 s, and prints
 * its reply when it is done. Paste that reply into the run's notes.
 *
 * Unlike the fixed scripts here this is a real agent, so two runs can differ. The browser is left at
 * Browserbase's defaults (no proxy, so it visits from their cloud provider's addresses).
 *
 *   node scripts/baselines/browserbase-agent.mjs "<whole prompt>"
 *
 * Needs BROWSERBASE_API_KEY (in the environment or the repo's .env). Browserbase closes the run's browser
 * session when the run ends. The run is stopped if it is still going after 8 minutes.
 *
 * API: https://docs.browserbase.com/platform/agents/integrate-api-sdk (POST /v1/agents/runs, GET
 * /v1/agents/runs/{id}, POST /v1/agents/runs/{id}/stop).
 */
import { fileURLToPath } from 'node:url'

try {
  process.loadEnvFile(fileURLToPath(new URL('../../.env', import.meta.url)))
} catch {}

const API = 'https://api.browserbase.com/v1/agents/runs'
const key = process.env.BROWSERBASE_API_KEY?.trim()
if (!key) {
  console.error('BROWSERBASE_API_KEY is not set.')
  process.exit(2)
}
const task = process.argv.slice(2).join(' ').trim()
if (!/https?:\/\/[^\s"'<>]+\/r\/[0-9a-f]{36}/.test(task)) {
  console.error('Pass the whole prompt the app gave for the run (it must contain the run link).')
  process.exit(2)
}
const headers = { 'X-BB-API-Key': key, 'Content-Type': 'application/json' }
const getJson = async (url) => (await fetch(url, { headers })).json().catch(() => ({}))

const res = await fetch(API, { method: 'POST', headers, body: JSON.stringify({ task }) })
const run = await res.json().catch(() => ({}))
if (!res.ok || !run.runId) {
  console.error('Could not start the agent:', res.status, JSON.stringify(run).slice(0, 400))
  process.exit(1)
}
console.log('agent run', run.runId, run.status)

const DONE = ['COMPLETED', 'FAILED', 'STOPPED', 'TIMED_OUT', 'PAUSED']
const deadline = Date.now() + 8 * 60_000
let current = run
while (!DONE.includes(current.status)) {
  if (Date.now() > deadline) {
    const stop = await fetch(`${API}/${run.runId}/stop`, { method: 'POST', headers })
    console.log('stopped after 8 minutes:', stop.status)
    await new Promise((r) => setTimeout(r, 3000))
    current = await getJson(`${API}/${run.runId}`)
    break
  }
  await new Promise((r) => setTimeout(r, 3000))
  current = await getJson(`${API}/${run.runId}`)
}

const seconds = current.startedAt && current.endedAt ? Math.round((Date.parse(current.endedAt) - Date.parse(current.startedAt)) / 1000) : null
const { status, result, cause, sessionId } = current
// with no result schema, `result` is { stepsTaken, summary, taskDuration }: the summary is the agent's reply
console.log(JSON.stringify({ status, seconds, sessionId, steps: result?.stepsTaken, cause, reply: result?.summary ?? result }, null, 2))
