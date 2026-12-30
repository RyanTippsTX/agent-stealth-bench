/**
 * Hands a run's prompt, word for word, to Browser Use's cloud agent. Their model does the whole task in
 * their cloud browser and decides every step itself; nothing on this machine touches the run page. The
 * script only starts the agent, checks its status every 5 s, and prints its reply when it is done. Paste
 * that reply into the run's notes.
 *
 * Unlike the other scripts here this is a real agent, not a fixed client, so two runs can differ.
 *
 *   node scripts/baselines/browser-use-agent.mjs "<whole prompt>"
 *
 * Needs BROWSER_USE_API_KEY (in the environment or the repo's .env). Each run is capped at $2 and
 * cancelled after 8 minutes; the Dec 2026 run took 4 steps, 14 s and about 3 cents.
 *
 * API: https://docs.browser-use.com (v4, POST /runs). The model name may go stale: check the docs if the
 * create call refuses it.
 */
import { fileURLToPath } from 'node:url'

try {
  process.loadEnvFile(fileURLToPath(new URL('../../.env', import.meta.url)))
} catch {}

const API = 'https://api.browser-use.com/api/v4'
const MODEL = 'bu-4.0'
const key = process.env.BROWSER_USE_API_KEY?.trim()
if (!key) {
  console.error('BROWSER_USE_API_KEY is not set.')
  process.exit(2)
}
const task = process.argv.slice(2).join(' ').trim()
if (!/https?:\/\/[^\s"'<>]+\/r\/[0-9a-f]{36}/.test(task)) {
  console.error('Pass the whole prompt the app gave for the run (it must contain the run link).')
  process.exit(2)
}
const headers = { 'X-Browser-Use-API-Key': key, 'Content-Type': 'application/json' }

const res = await fetch(`${API}/runs`, { method: 'POST', headers, body: JSON.stringify({ task, model: MODEL, maxCostUsd: 2, keepAlive: 120 }) })
const run = await res.json().catch(() => ({}))
if (!res.ok) {
  console.error('Could not start the agent:', res.status, JSON.stringify(run).slice(0, 400))
  process.exit(1)
}
console.log('agent run', run.id, run.status, run.model)

const deadline = Date.now() + 8 * 60_000
let status = run.status
while (!['completed', 'failed', 'cancelled'].includes(status)) {
  if (Date.now() > deadline) {
    await fetch(`${API}/runs/${run.id}/cancel`, { method: 'POST', headers })
    console.log('cancelled after 8 minutes')
    break
  }
  await new Promise((r) => setTimeout(r, 5000))
  status = (await (await fetch(`${API}/runs/${run.id}/status`, { headers })).json()).status
}
const full = await (await fetch(`${API}/runs/${run.id}`, { headers })).json()
const { status: s, model, stepCount, durationSeconds, totalCostUsd, result, error } = full
console.log(JSON.stringify({ status: s, model, stepCount, durationSeconds, totalCostUsd, result, error }, null, 2))
