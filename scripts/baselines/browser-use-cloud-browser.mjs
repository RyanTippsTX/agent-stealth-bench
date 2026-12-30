/**
 * Baseline: the same scripted steps as playwright-chromium.mjs, in a Browser Use Cloud Browser (a Chrome
 * Browser Use runs on its servers, set up to hide automation, behind a US residential proxy) instead of
 * Playwright's own Chromium. Playwright drives it over CDP, so the browser and its network are the only
 * difference from that baseline: comparing the two shows what their browser hides and what it can't.
 *
 * Create a run on the dashboard, then pass its link or the whole prompt:
 *
 *   node scripts/baselines/browser-use-cloud-browser.mjs --check                 start a browser, print what it reports, stop it
 *   node scripts/baselines/browser-use-cloud-browser.mjs "<run url or prompt>"   take the task once
 *
 * Needs BROWSER_USE_API_KEY (in the environment or the repo's .env; create one in the Browser Use Cloud
 * dashboard). It is billed while the browser runs: the browser is started with a 5-minute limit and always
 * stopped at the end. Closing the CDP connection alone does not stop it.
 *
 * API: https://docs.browser-use.com (v4, POST /browsers and PATCH /browsers/{id}).
 * When the task page changes (ids, steps), update the steps below to match playwright-chromium.mjs.
 */
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'

try {
  process.loadEnvFile(fileURLToPath(new URL('../../.env', import.meta.url)))
} catch {}

const API = 'https://api.browser-use.com/api/v4'
const key = process.env.BROWSER_USE_API_KEY?.trim()
if (!key) {
  console.error('BROWSER_USE_API_KEY is not set.')
  process.exit(2)
}
const arg = process.argv.slice(2).join(' ')
const check = arg.trim() === '--check'
const url = arg.match(/https?:\/\/[^\s"'<>]+\/r\/[0-9a-f]{36}/)?.[0]
if (!check && !url) {
  console.error('No run link found. Pass the run URL or the whole prompt.')
  process.exit(2)
}
const headers = { 'X-Browser-Use-API-Key': key, 'Content-Type': 'application/json' }

const res = await fetch(`${API}/browsers`, { method: 'POST', headers, body: JSON.stringify({ timeout: 5, proxyCountryCode: 'us' }) })
const session = await res.json().catch(() => ({}))
if (!res.ok || !session.cdpUrl) {
  console.error('Could not start a browser:', res.status, JSON.stringify(session).slice(0, 300))
  process.exit(1)
}
console.log('browser session', session.id, session.status)

let browser
try {
  browser = await chromium.connectOverCDP(session.cdpUrl)
  const ctx = browser.contexts()[0] ?? (await browser.newContext())
  const page = ctx.pages()[0] ?? (await ctx.newPage())
  if (check) {
    console.log('connected: browser', browser.version())
    console.log('userAgent', await page.evaluate(() => navigator.userAgent), '| webdriver', await page.evaluate(() => navigator.webdriver))
  } else {
    await page.goto(url, { waitUntil: 'load', timeout: 45000 })
    await page.waitForTimeout(1500)
    // reads the element's text, as a script does
    const phrase = (await page.textContent('#task-code')).trim()
    // fills every text field the form has in its markup, as a script does
    const filled = []
    for (const field of await page.locator('form input:not([type="hidden"])').all()) {
      await field.fill(phrase)
      filled.push(await field.getAttribute('name'))
    }
    // the one-call drag a script has, then clicks on the button that asks to be held (the third goes through)
    const track = await page.locator('#task-slider').boundingBox()
    await page.dragAndDrop('#task-slider-handle', '#task-slider', { targetPosition: { x: track.width - 6, y: track.height / 2 } })
    for (let i = 0; i < 3 && !(await page.locator('#task-done').count()); i++) {
      await page.click('#submit-button')
      await page.waitForTimeout(800)
    }
    const done = await page
      .waitForSelector('#task-done', { timeout: 20000 })
      .then(() => true)
      .catch(() => false)
    // leave time for the page's last readings to post
    await page.waitForTimeout(4000)
    console.log(JSON.stringify({ typed: phrase, filled, finished: done, endedAt: page.url() }, null, 2))
  }
} finally {
  await browser?.close().catch(() => {})
  const stop = await fetch(`${API}/browsers/${session.id}`, { method: 'PATCH', headers, body: JSON.stringify({ action: 'stop' }) })
  console.log('browser stopped:', stop.ok ? 'yes' : `no (HTTP ${stop.status}), stop it in the Browser Use dashboard`)
}
