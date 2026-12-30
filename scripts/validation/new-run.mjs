/**
 * Creates a run on the owner's dashboard, through the dashboard's own "add a run" row, and prints the
 * prompt the app gives for it. Only the dashboard and the run's owner page are opened, never the run link,
 * so nothing is recorded against the run before its visitor arrives.
 *
 *   node scripts/validation/new-run.mjs "<run title>"
 *
 * Needs ASB_USER_COOKIE (in the environment or the repo's .env): the owner's `asb_user` cookie value,
 * copied from the browser they use the dashboard in. It is the owner's whole identity, so keep it out of
 * the repo, chat and logs. ASB_BASE overrides the site (default: production).
 */
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

try {
  process.loadEnvFile(fileURLToPath(new URL('../../.env', import.meta.url)))
} catch {}

const BASE = process.env.ASB_BASE ?? 'https://agent-stealth-bench.vercel.app'
const secret = (process.env.ASB_USER_COOKIE ?? '').trim()
const title = process.argv.slice(2).join(' ').trim()
if (!/^[A-Za-z0-9_-]{43}$/.test(secret)) {
  console.error('ASB_USER_COOKIE is missing or is not a 43-character asb_user value.')
  process.exit(2)
}
if (!title) {
  console.error('Pass the run title.')
  process.exit(2)
}

const browser = await chromium.launch({ headless: true })
try {
  const ctx = await browser.newContext()
  await ctx.addCookies([{ name: 'asb_user', value: secret, url: BASE, httpOnly: true, secure: BASE.startsWith('https'), sameSite: 'Lax' }])
  const page = await ctx.newPage()
  await page.goto(`${BASE}/dashboard`, { waitUntil: 'load' })
  await page.waitForSelector('[data-add-row-button], [data-start-card]', { timeout: 20000 })
  await page.waitForTimeout(800) // hydration
  const ids = () => page.$$eval('[data-run-row]', (els) => els.map((e) => e.dataset.runRow))
  const before = new Set(await ids())
  // a cookie the server doesn't know gets a fresh, empty identity, and the runs would land there
  if (!before.size) throw new Error('This cookie has no runs: wrong value, or a new browser identity.')

  await page.click('[data-add-row-button]')
  await page.fill('[data-add-row-input]', title)
  await page.click('[data-add-row-submit]')
  await page.waitForFunction((n) => document.querySelectorAll('[data-run-row]').length > n, before.size, { timeout: 20000 })
  const runId = (await ids()).find((id) => !before.has(id))

  await page.goto(`${BASE}/runs/${runId}`, { waitUntil: 'load' })
  const prompt = (await page.locator('[data-prompt-text]').textContent({ timeout: 20000 })).trim()
  console.log(JSON.stringify({ runId, title, page: `${BASE}/runs/${runId}`, prompt }, null, 2))
} finally {
  await browser.close()
}
