/**
 * Repeated scripted controls on the local three-step task. No human, vendor or remote runs.
 * Requires Playwright Firefox and WebKit plus system Chrome. Runs on a disposable local DB.
 */
import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { chromium, firefox, webkit } from 'playwright'
import postgres from 'postgres'

const base = new URL(process.argv[2] || 'http://localhost:3000')
const db = new URL(process.env.DATABASE_URL)
for (const url of [base, db]) assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Use loopback only')
const sql = postgres(db.href, { prepare: false, max: 1 })
const configurations = [
  ['Chrome', chromium, { channel: 'chrome' }, {}],
  ['Firefox', firefox, {}, {}],
  ['WebKit', webkit, {}, {}],
  ['WebKit mobile emulation', webkit, {}, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true }],
]

for (const [name, engine, launch, options] of configurations) {
  let browser
  let userId
  try {
    browser = await engine.launch(launch)
    // The production build sets Secure cookies. Allow a self-signed certificate on local HTTPS.
    const ctx = await browser.newContext({ ...options, ignoreHTTPSErrors: base.protocol === 'https:' })
    const page = await ctx.newPage()
    page.setDefaultTimeout(15000)
    const errors = []
    page.on('pageerror', (e) => errors.push(e.message))
    const readings = []
    await page.goto(new URL('/benchmarks', base).href, { waitUntil: 'networkidle' })
    await page.press('[data-case=browser-use-b]', 'Enter')
    await page.waitForSelector('[data-behavior-chart=slider]')
    assert.equal(await page.locator('polyline').count(), 2)
    for (let i = 0; i < 3; i++) {
      await page.goto(base.href, { waitUntil: 'networkidle' })
      await page.press('[data-cta=try-myself]', 'Enter')
      await page.waitForSelector('[data-webrtc-state=off]')
      const cookie = (await ctx.cookies()).find((c) => c.name === 'asb_user')
      assert.ok(cookie?.httpOnly, 'Owner cookie unavailable')
      // Use the visible words and give the probes time to start before the first input.
      await page.waitForSelector('[data-webrtc-opt-in]:enabled')
      const phrase = await page.locator('#task-code').evaluate((el) => Array.from(el.childNodes)
        .filter((node) => node.nodeType === Node.TEXT_NODE).map((node) => node.textContent).join(''))
      await page.fill('#task-code-input', phrase)
      await page.press('#task-slider-handle', 'End')
      await page.focus('#submit-button')
      await page.keyboard.down('Space')
      await page.waitForSelector('[data-baseline-return]')
      await page.keyboard.up('Space')
      await page.press('[data-baseline-return]', 'Enter')
      await page.waitForSelector('[data-outcome=all_steps]')
      const [u] = await sql`select id from public.users where token_hash = ${createHash('sha256').update(cookie.value).digest('hex')}`
      userId = u.id
      const [r] = await sql`select id from public.runs where user_id=${u.id} order by number desc limit 1`
      assert.equal(new URL(page.url()).pathname, '/runs/' + r.id)
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Report overflow')
      const status = (id) => page.getAttribute('[data-signal=' + id + ']', 'data-status')
      assert.equal(await status('slider_drag'), 'info')
      assert.equal(await status('press_and_hold'), 'pass')
      assert.equal(await status('webrtc_available'), 'na')
      const [{ n }] = await sql`select count(*)::int n from public.run_events where run_id=${r.id} and kind='webrtc'`
      assert.equal(n, 0)
      readings.push({
        score: Number(await page.getAttribute('[data-result-score]', 'data-result-score')),
        coverage: Number(await page.getAttribute('[data-score-coverage]', 'data-score-coverage')),
        typing: await status('typing_rhythm'), webdriver: await status('webdriver'),
      })
    }
    assert.deepEqual(errors, [])
    console.log(name, browser.version(), JSON.stringify(readings))
  } catch (error) {
    process.exitCode = 1
    console.error(name, error.message.slice(0, 1100))
  } finally {
    await browser?.close()
    if (userId) await sql`delete from public.users where id = ${userId}`
  }
}
await sql.end()
