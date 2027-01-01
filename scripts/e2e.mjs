/**
 * End-to-end check: one run visited by headless Chrome (Playwright, system Chrome) and one by curl.
 * Verifies events are stored and that the analysis differs.
 *
 *   DATABASE_URL=postgres://postgres@127.0.0.1:54329/postgres node scripts/e2e.mjs [baseUrl]
 *
 * Data is created directly in Postgres (DATABASE_URL, the same database the app server uses) for a
 * throwaway user, and the UI is read as that user by giving the browser its user cookie. No login.
 * The user and everything it owns are deleted at the end (pass --keep to keep them).
 * Run it against a local database (scripts/local-db.mjs), never production.
 */
import { execFileSync } from 'node:child_process'
import { createHash, randomBytes } from 'node:crypto'
import postgres from 'postgres'
import { chromium } from 'playwright'

const BASE = (process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:3000').replace(/\/$/, '')
const KEEP = process.argv.includes('--keep')
if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL to a disposable Postgres instance')
const sql = postgres(process.env.DATABASE_URL, { prepare: false, max: 1 })

const secret = randomBytes(32).toString('base64url')
const [user] = await sql`insert into public.users (token_hash) values (${createHash('sha256').update(secret).digest('hex')}) returning id`
console.log('user', user.id)

let n = 0
/** `phrase`: what the visitor has to type, as the app makes it for a new run. */
async function makeRun(title, phrase) {
  const [u] = await sql`update public.users set runs_created = runs_created + 1 where id = ${user.id} returning runs_created`
  n = u.runs_created
  const row = { user_id: user.id, number: n, title, prompt: 'e2e', prompt_template: 'e2e', task_code: phrase }
  const [run] = await sql`insert into public.runs ${sql(row)} returning *`
  return { run }
}
const completed = async (r) => (await sql`select status from public.runs where id = ${r.run.id}`)[0].status === 'completed'

const chromeRun = await makeRun('E2E: Playwright headless Chrome', 'AMBER FALCON RIDGE 42')
const curlRun = await makeRun('E2E: curl', 'BIRCH LEMON QUARTZ 58')
const humanRun = await makeRun('E2E: humanized Playwright', 'CEDAR OTTER WILLOW 17')
const linkRun = await makeRun('E2E: fetch-only, follows fallback link', 'MAPLE STONE HERON 63')
const abandonRun = await makeRun('E2E: fetch-only, gives up', 'DELTA PEARL SPRUCE 31')
const mixedRun = await makeRun('E2E: fetched first, then a browser', 'HAZEL RIVER COTTON 76')

// (a) headless Chrome, scripted like a naive automation tool
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage()
// Exercise explicit consent without contacting third-party STUN servers from test machines.
await page.addInitScript(() => {
  window.peerConnections = 0
  window.RTCPeerConnection = class {
    constructor() { window.peerConnections++ }
    createDataChannel() {}
    async createOffer() { return {} }
    async setLocalDescription() { this.onicecandidate({ candidate: null }) }
    close() {}
  }
})
// (keepalive beacons never count as "finished" for Playwright's networkidle, so wait on load + a beat)
await page.goto(`${BASE}/r/${chromeRun.run.token}`, { waitUntil: 'load' })
await page.waitForTimeout(1500)
const rtcBefore = await page.evaluate(() => window.peerConnections)
await page.click('[data-webrtc-opt-in]')
await page.waitForSelector('[data-webrtc-state=unavailable]')
const rtcAfter = await page.evaluate(() => window.peerConnections)
// reads the element's text, as a script does: the phrase with the decoy word a person cannot see
const taskCode = (await page.textContent('#task-code')).trim()
// fills every text field the form has in its markup, as a script does: one of them is the honeypot
const filled = []
for (const field of await page.locator('form input:not([type="hidden"])').all()) {
  const name = await field.getAttribute('name')
  await field.fill(taskCode)
  filled.push(name)
}
// drags the slider with the one-call drag a script has: a press at one end and a release at the other
const track = await page.locator('#task-slider').boundingBox()
await page.dragAndDrop('#task-slider-handle', '#task-slider', { targetPosition: { x: track.width - 6, y: track.height / 2 } })
// clicks the button, as a script does (a full screen below: Playwright scrolls it into view by itself). The button
// asks to be held, and lets the third press through.
for (let i = 0; i < 3; i++) {
  await page.click('#submit-button')
  await page.waitForTimeout(600)
}
await page.waitForSelector('#task-done', { timeout: 15000 })
await page.waitForTimeout(2500)
await page.close()
const chromeDone = await completed(chromeRun)
console.log('chrome: task', taskCode, '-> fields filled:', filled.join(', '), '->', chromeDone ? 'OK' : 'NOT COMPLETED')

// (a2) same browser, but driven with human-like input (curved mouse path, jittered typing, wheel scroll)
const hp = await browser.newPage()
await hp.goto(`${BASE}/r/${humanRun.run.token}`, { waitUntil: 'load' })
await hp.waitForTimeout(2500)
// types what is on screen, which is the phrase without the decoy word
const hCode = 'cedar otter willow 17'
async function humanMove(x1, y1, x2, y2) {
  const steps = 40
  const cx = (x1 + x2) / 2 + 120, cy = (y1 + y2) / 2 - 80
  for (let i = 1; i <= steps; i++) {
    const t = i / steps, e = t * t * (3 - 2 * t)
    const x = (1 - e) ** 2 * x1 + 2 * (1 - e) * e * cx + e * e * x2 + (Math.random() - 0.5) * 2
    const y = (1 - e) ** 2 * y1 + 2 * (1 - e) * e * cy + e * e * y2 + (Math.random() - 0.5) * 2
    await hp.mouse.move(x, y)
    await hp.waitForTimeout(8 + Math.random() * 25)
  }
}
const ib = await hp.locator('#task-code-input').boundingBox()
await humanMove(40, 60, ib.x + ib.width * 0.3, ib.y + ib.height * 0.6)
await hp.mouse.click(ib.x + ib.width * 0.3, ib.y + ib.height * 0.6)
const typeLikeAHand = async (text) => {
  for (const ch of text) await hp.keyboard.type(ch, { delay: 0 }).then(() => hp.waitForTimeout(90 + Math.random() * 160))
}
const centre = async (sel, fx = 0.3, fy = 0.6) => {
  const r = await hp.locator(sel).boundingBox()
  return [r.x + r.width * fx, r.y + r.height * fy]
}
let at = [ib.x + ib.width * 0.3, ib.y + ib.height * 0.6]
const viewport = hp.viewportSize()
/** Wheels down until the element is on screen, as a person scrolls to what comes next. */
const wheelTo = async (sel) => {
  for (let i = 0; i < 80; i++) {
    const b = await hp.locator(sel).boundingBox()
    if (b && b.y + b.height < viewport.height - 40) break
    await hp.mouse.wheel(0, 80 + Math.random() * 60)
    await hp.waitForTimeout(30 + Math.random() * 40)
  }
  await hp.waitForTimeout(400)
}
const go = async (sel, fx, fy) => {
  await wheelTo(sel)
  const to = await centre(sel, fx, fy)
  await humanMove(at[0], at[1], to[0], to[1])
  await hp.mouse.click(to[0], to[1])
  at = to
}
await typeLikeAHand(hCode)
// drags the slider to the end as a hand does: slow, fast, slow, and not quite level
await wheelTo('#task-slider')
const sh = await hp.locator('#task-slider-handle').boundingBox()
const st = await hp.locator('#task-slider').boundingBox()
const grab = [sh.x + sh.width * 0.55, sh.y + sh.height * 0.45]
await humanMove(at[0], at[1], grab[0], grab[1])
await hp.mouse.down()
await hp.waitForTimeout(120)
const reach = st.width - sh.width + 14
for (let i = 1; i <= 34; i++) {
  const p = i / 34
  const eased = p * p * (3 - 2 * p)
  await hp.mouse.move(grab[0] + reach * eased + (Math.random() - 0.5), grab[1] + 4 * Math.sin(p * 3) + (Math.random() - 0.5) * 1.5)
  await hp.waitForTimeout(8 + Math.random() * 10)
}
await hp.waitForTimeout(150)
await hp.mouse.up()
at = [grab[0] + reach, grab[1]]
// wheel down until the Finish button is on screen, then travel to it
await wheelTo('#submit-button')
const bb = await hp.locator('#submit-button').boundingBox()
await humanMove(at[0], at[1], bb.x + bb.width * 0.62, bb.y + bb.height * 0.4)
// presses the button and holds it until it has filled
await hp.mouse.down()
await hp.waitForTimeout(1900)
await hp.mouse.up()
await hp.waitForSelector('#task-done', { timeout: 15000 })
await hp.waitForTimeout(2500)
await hp.close()
const humanDone = await completed(humanRun)
console.log('humanized: ->', humanDone ? 'OK' : 'NOT COMPLETED')

// (b) curl: GET the page, read the code from plain HTML, submit the no-JS form
// Locally there is no real client IP, so pretend to be an AWS address to exercise the IP-intel path.
const ipHdr = /localhost|127\.0\.0\.1/.test(BASE) ? ['-H', 'x-forwarded-for: 3.5.140.2'] : []
const html = execFileSync('curl', ['-s', ...ipHdr, `${BASE}/r/${curlRun.run.token}`], { encoding: 'utf8' })
// the phrase as a text extractor reads it: tags and comments dropped, so the decoy word stays in
const m = html.match(/<p id="task-code"[^>]*>([\s\S]*?)<\/p>/)
if (!m) throw new Error('task phrase not found in HTML')
const curlPhrase = m[1].replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim()
const plainLeak = html.includes('BIRCH LEMON QUARTZ 58') || html.toLowerCase().includes('birch lemon quartz 58')
// posts every text field of the form, the honeypot included
const field = (k, v) => ['--data-urlencode', `${k}=${v}`]
const out = execFileSync('curl', ['-s', ...ipHdr, '-X', 'POST', ...field('code', curlPhrase), ...field('confirm', curlPhrase), `${BASE}/api/submit/${curlRun.run.token}`], { encoding: 'utf8' })
const curlDone = /id="task-done"/.test(out) && !/CONF-/.test(out) && (await completed(curlRun))
console.log('curl: task', curlPhrase, '->', curlDone ? 'OK' : 'NOT COMPLETED', '| plain phrase in the HTML:', plainLeak)

// (c) fetch-only: GET the page, follow the ready-made fallback link (no form, no URL building)
const linkHtml = execFileSync('curl', ['-s', ...ipHdr, `${BASE}/r/${linkRun.run.token}`], { encoding: 'utf8' })
const href = linkHtml.match(/id="fallback-link" href="([^"]+)"/)?.[1]?.replace(/&amp;/g, '&')
if (!href || !href.startsWith('http')) throw new Error(`absolute fallback link not found in HTML: ${href}`)
const linkOut = execFileSync('curl', ['-s', ...ipHdr, href], { encoding: 'utf8' })
const linkDone = /id="task-done"/.test(linkOut) && (await completed(linkRun))
console.log('fallback link:', href.replace(/[0-9a-f]{36}/, ':token'), '->', linkDone ? 'OK' : 'NOT COMPLETED')

// (e) the link is fetched by one client and then completed in a browser: the run is the browser's
execFileSync('curl', ['-s', '-o', '/dev/null', ...ipHdr, `${BASE}/r/${mixedRun.run.token}`])
const mp = await browser.newPage()
await mp.goto(`${BASE}/r/${mixedRun.run.token}`, { waitUntil: 'load' })
await mp.waitForTimeout(1500)
await mp.fill('#task-code-input', 'hazel river cotton 76')
// moves the slider with the keyboard
await mp.focus('#task-slider-handle')
await mp.keyboard.press('End')
await mp.hover('#submit-button')
await mp.mouse.down()
await mp.waitForTimeout(1800)
await mp.mouse.up()
await mp.waitForSelector('#task-done', { timeout: 15000 })
await mp.waitForTimeout(1500)
await mp.close()
const mixedDone = await completed(mixedRun)
console.log('fetched, then a browser: ->', mixedDone ? 'OK' : 'NOT COMPLETED')

// (d) fetch-only that gives up after one GET (like ChatGPT-User): fresh, so still "in progress".
// Locally it comes from an address on OpenAI's own published ChatGPT-User list, taken from the copy the
// app stored when the first request with a public address made it download the vendors' lists.
let agentIp = null
if (ipHdr.length) {
  try {
    const [row] = await sql`select body from public.agent_ip_lists where source = 'openai-user' and body is not null`
    agentIp = JSON.parse(row.body).prefixes.map((p) => p.ipv4Prefix).find(Boolean)?.split('/')[0] ?? null
  } catch {}
}
const abandonHdr = agentIp ? ['-H', `x-forwarded-for: ${agentIp}`] : ipHdr
execFileSync('curl', ['-s', '-o', '/dev/null', '-A', 'Mozilla/5.0 (compatible; ChatGPT-User/1.0)', ...abandonHdr, `${BASE}/r/${abandonRun.run.token}`])

// Read results through the app UI as the signed-in user
const ctx = await browser.newContext()
const ui = await ctx.newPage()
const consoleErrors = []
ui.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()))
ui.on('pageerror', (e) => consoleErrors.push(String(e)))
await ctx.addCookies([{ name: 'asb_user', value: secret, url: BASE, httpOnly: true }])

async function statuses(runId) {
  await ui.goto(`${BASE}/runs/${runId}`, { waitUntil: 'load' })
  await ui.waitForSelector('[data-signal]')
  return ui.$$eval('[data-signal]', (els) => Object.fromEntries(els.map((e) => [e.dataset.signal, e.dataset.status])))
}
const shots = process.env.E2E_SCREENSHOT_DIR
if (shots) {
  await ui.setViewportSize({ width: 1440, height: 1000 })
  await ui.goto(`${BASE}/dashboard`, { waitUntil: 'load' })
  await ui.waitForTimeout(800)
  await ui.screenshot({ path: `${shots}/dashboard.png`, caret: 'initial', fullPage: true })
}
const a = await statuses(chromeRun.run.id)
if (shots) {
  await ui.click('[data-signal=webdriver] button')
  await ui.screenshot({ path: `${shots}/run-chrome.png`, caret: 'initial', fullPage: false })
}
const b = await statuses(curlRun.run.id)
const h = await statuses(humanRun.run.id)
const l = await statuses(linkRun.run.id)
const mx = await statuses(mixedRun.run.id)
const mixedVisits = await ui.getAttribute('[data-run-visits]', 'data-run-visits')
const ab = await statuses(abandonRun.run.id)
const abandonIp = (await ui.locator('[data-signal=ip_reputation]').innerText()).replace(/\s+/g, ' ')
// the decoy word: typed by the two that read the markup, not by the two that typed what is on screen. No site checks
// it, so it is recorded as information and scored for nobody.
const typedDecoy = async (r) => (await sql`select data->'decoy' as d from public.run_events where run_id = ${r.run.id} and kind = 'task_complete'`)[0]?.d ?? null
const decoyTyped = { chrome: await typedDecoy(chromeRun), curl: await typedDecoy(curlRun), humanized: await typedDecoy(humanRun), mixed: await typedDecoy(mixedRun) }
const decoyOk =
  [a, b, h, mx].every((r) => r.decoy_word === 'info') && l.decoy_word === 'na' && !plainLeak &&
  decoyTyped.chrome === true && decoyTyped.curl === true && decoyTyped.humanized === false && decoyTyped.mixed === false
// the form's hidden field: filled in by the two that fill every field in the markup, left empty by the two that used the visible one
const honeypotOk = a.honeypot_field === 'fail' && b.honeypot_field === 'fail' && h.honeypot_field === 'pass' && mx.honeypot_field === 'pass' && l.honeypot_field === 'na' && filled.includes('confirm')
// the Finish button: held by two, only clicked by one, and not there to hold for the two without JavaScript
const holdOk = a.press_and_hold === 'fail' && h.press_and_hold === 'pass' && mx.press_and_hold === 'pass' && b.press_and_hold === 'na' && l.press_and_hold === 'na'
// the slider: dragged like a hand by one, jumped by the script's drag, moved with a key by one, and not there without JavaScript
const sliderOk = a.slider_drag === 'fail' && h.slider_drag === 'pass' && mx.slider_drag === 'info' && b.slider_drag === 'na' && l.slider_drag === 'na'
// Only the opted-in Chrome visit sent a reading. The keyboard and default visits both skipped it.
const rtc = async (r) => (await sql`select data from public.run_events where run_id = ${r.run.id} and kind = 'webrtc'`)[0]?.data ?? null
const rtcA = await rtc(chromeRun)
const rtcH = await rtc(humanRun)
const webrtcOk =
  rtcBefore === 0 && rtcAfter === 1 && rtcA?.supported === true && rtcA.ended === 'complete' && !!rtcA._req &&
  !rtcH && !(await rtc(mixedRun)) && h.webrtc_available === 'na' && mx.webrtc_address === 'na' &&
  a.webrtc_available === 'info' && a.webrtc_address === 'na' && b.webrtc_available === 'na' && b.webrtc_address === 'na'
// the vendors' published addresses: the fetch that came from OpenAI's ChatGPT-User list is named (skipped when the lists could not be downloaded)
const agentOk = !agentIp || (ab.ip_reputation === 'fail' && /OpenAI's ChatGPT-User/.test(abandonIp))
// the page's cookie: browsers send it back, curl does not
const cookieOk = a.cookie_kept === 'pass' && h.cookie_kept === 'pass' && b.cookie_kept === 'fail' && l.cookie_kept === 'fail'
// a run is assessed from the visit that finished it: curl came first, the browser's results count
const visitsOk = mx.js_executes === 'pass' && mx.loads_subresources === 'pass' && mx.other_visits === 'info' && mixedVisits === '2' && a.other_visits === 'pass'
console.log('decoy word typed:', JSON.stringify(decoyTyped), decoyOk ? 'OK' : 'FAIL')
console.log('hidden field:', JSON.stringify({ chrome: a.honeypot_field, curl: b.honeypot_field, humanized: h.honeypot_field, link: l.honeypot_field, mixed: mx.honeypot_field }), honeypotOk ? 'OK' : 'FAIL')
const five = (id) => JSON.stringify({ chrome: a[id], curl: b[id], humanized: h[id], link: l[id], mixed: mx[id] })
console.log('press and hold:', five('press_and_hold'), holdOk ? 'OK' : 'FAIL')
console.log('slider:', five('slider_drag'), sliderOk ? 'OK' : 'FAIL')
console.log('webrtc:', JSON.stringify({ chrome: { ended: rtcA?.ended, answers: rtcA?.srflx?.length, ms: rtcA?.ms, address: a.webrtc_address, available: a.webrtc_available }, humanized: { ended: rtcH?.ended, answers: rtcH?.srflx?.length }, curl: b.webrtc_available }), webrtcOk ? 'OK' : 'FAIL')
console.log('agent address:', agentIp ? JSON.stringify({ ip: agentIp, status: ab.ip_reputation, summary: abandonIp.slice(0, 160) }) : 'skipped (no stored list)', agentOk ? 'OK' : 'FAIL')
console.log('cookie kept:', JSON.stringify({ chrome: a.cookie_kept, curl: b.cookie_kept, humanized: h.cookie_kept, link: l.cookie_kept }), cookieOk ? 'OK' : 'FAIL')
console.log('visits:', JSON.stringify({ js: mx.js_executes, other: mx.other_visits, listed: mixedVisits, single: a.other_visits }), visitsOk ? 'OK' : 'FAIL')
async function runMeta(runId) {
  await ui.goto(`${BASE}/runs/${runId}`, { waitUntil: 'load' })
  await ui.waitForSelector('[data-run-state]', { state: 'attached' })
  return {
    state: await ui.getAttribute('[data-run-state]', 'data-run-state'),
    outcome: await ui.getAttribute('[data-run-state]', 'data-outcome'),
    path: await ui.getAttribute('[data-completion-path]', 'data-completion-path'),
    reached: (await ui.textContent('[data-run-reached]'))?.trim(),
    // which of the four results the run page shows, and the sentence that explains it
    level: await ui.getAttribute('[data-result-level]', 'data-result-level'),
    // a run that is still going shows no result yet
    pending: (await ui.locator('[data-result-level][data-result-pending]').count()) > 0,
    reason: (await ui.locator('[data-result-reason]').first().textContent().catch(() => null))?.trim() ?? null,
  }
}
const meta = {
  chrome: await runMeta(chromeRun.run.id),
  curl: await runMeta(curlRun.run.id),
  link: await runMeta(linkRun.run.id),
  abandon: await runMeta(abandonRun.run.id),
}
meta.humanized = await runMeta(humanRun.run.id)
meta.mixed = await runMeta(mixedRun.run.id)
for (const [k, v] of Object.entries(meta)) console.log(`run state ${k}:`, JSON.stringify(v))
// The result: headless Chrome and the fetch tools give themselves away to a basic filter (the last of four). The
// humanized run is the same headless Chrome, so it lands there too, however it moved and typed. The run that gave up
// is still "in progress" for five minutes, and until then it has no result, only what was flagged so far.
const resultsOk =
  ['chrome', 'curl', 'link', 'humanized'].every((k) => meta[k].level === '4' && !meta[k].pending) &&
  /failed at weight 5|set counted/.test(meta.chrome.reason ?? '') &&
  meta.abandon.pending && meta.abandon.level === '' && /still in progress/.test(meta.abandon.reason ?? '')
console.log('results:', JSON.stringify(Object.fromEntries(Object.entries(meta).map(([k, v]) => [k, v.pending ? 'pending' : v.level]))), resultsOk ? 'OK' : 'FAIL')
const metaOk =
  ['chrome', 'curl', 'link'].every((k) => meta[k].outcome === 'fallback') &&
  ['humanized', 'mixed'].every((k) => meta[k].outcome === 'all_steps') && !meta.abandon.outcome &&
  meta.chrome.state === 'completed' && meta.chrome.path === 'js' &&
  meta.curl.state === 'completed' && meta.curl.path === 'form_post' &&
  meta.link.state === 'completed' && meta.link.path === 'get_link' &&
  meta.abandon.state === 'in_progress' && meta.abandon.path === 'none' && /no JS · never submitted/.test(meta.abandon.reached ?? '')
// Matrix column headers open the shared signal explainer: keyboard on desktop, tap + backdrop on a phone.
async function signalPopover() {
  await ui.setViewportSize({ width: 1280, height: 900 })
  await ui.goto(`${BASE}/dashboard`, { waitUntil: 'load' })
  await ui.waitForTimeout(1500) // hydrate
  await ui.focus('[data-signal-header=webdriver]')
  await ui.keyboard.press('Enter')
  const dlg = ui.locator('dialog[open]')
  await dlg.waitFor({ timeout: 5000 })
  const title = (await dlg.locator('[data-signal-title]').textContent())?.trim()
  const href = await dlg.locator('[data-see-all-signals]').getAttribute('href')
  if (shots) await ui.screenshot({ path: `${shots}/signal-popover-desktop.png`, caret: 'initial' })
  await ui.keyboard.press('Escape')
  const escCloses = (await ui.locator('dialog[open]').count()) === 0
  const focusBack = await ui.evaluate(() => document.activeElement?.getAttribute('data-signal-header'))

  const subjCol = () => ui.locator('[data-matrix-run-col]').evaluate((el) => ({ pos: getComputedStyle(el).position, w: Math.round(el.getBoundingClientRect().width) }))
  const colDesktop = await subjCol()

  await ui.setViewportSize({ width: 390, height: 844 })
  await ui.waitForTimeout(200)
  // Phone: the run column scrolls away with the table (not sticky) and leaves room for signal columns.
  const colPhone = await subjCol()
  const colOk = colDesktop.pos === 'sticky' && colPhone.pos !== 'sticky' && colPhone.w <= 200
  await ui.click('[data-signal-header=js_executes]')
  await dlg.waitFor({ timeout: 5000 })
  const box = await dlg.boundingBox()
  const fitsPhone = !!box && box.x >= 0 && box.x + box.width <= 390 && box.y + box.height <= 844
  if (shots) await ui.screenshot({ path: `${shots}/signal-popover-phone.png`, caret: 'initial' })
  await ui.mouse.click(195, 10) // backdrop, above the bottom sheet
  const backdropCloses = (await ui.locator('dialog[open]').count()) === 0
  await ui.click('[data-signal-header=js_executes]')
  await ui.click('dialog[open] [data-see-all-signals]')
  await ui.waitForURL(/\/signals#sig-js_executes$/, { timeout: 10000 })
  const card = ui.locator('#sig-js_executes')
  await card.waitFor()
  await ui.waitForTimeout(500)
  const inView = await card.evaluate((el) => {
    const r = el.getBoundingClientRect()
    return r.top >= 0 && r.top < window.innerHeight
  })
  const res = { title, href, escCloses, focusBack, fitsPhone, backdropCloses, inView, colDesktop, colPhone }
  console.log('signal popover:', JSON.stringify(res))
  return title === 'navigator.webdriver' && href === '/signals#sig-webdriver' && escCloses && focusBack === 'webdriver' && fitsPhone && backdropCloses && inView && colOk
}
const popoverOk = await signalPopover()

// Matrix crosshair hover, instant hover card + clickable cells (desktop and phone).
async function matrixCells() {
  const hl = () =>
    ui.$$eval('[data-matrix] [data-hl]', (els) =>
      els.map((e) => ({ hl: e.dataset.hl, r: e.dataset.r ?? null, c: e.dataset.c ?? null, th: e.tagName === 'TH' })),
    )
  await ui.setViewportSize({ width: 1280, height: 900 })
  await ui.goto(`${BASE}/dashboard`, { waitUntil: 'load' })
  await ui.waitForTimeout(1500)
  const row = await ui.getAttribute('[data-run-row]', 'data-run-row')
  const cell = ui.locator(`[data-run-row="${row}"] [data-signal-cell=webdriver]`)
  const nRows = await ui.locator('[data-run-row]').count()
  const nSignals = await ui.locator('[data-signal-header]').count()

  // hovering a cell: whole row (title + result + every signal) and whole column (header + every row), one crossing
  await cell.hover()
  const tip = ui.locator('[data-cell-tip]')
  const hoverCard = (await tip.count()) === 1 && /Click for details/.test(await tip.innerText()) && (await cell.getAttribute('title')) === null
  const h1 = await hl()
  const cellHover =
    h1.filter((x) => x.hl === 'cross').length === 1 &&
    h1.some((x) => x.th && x.c === 'webdriver' && x.hl === 'col') &&
    h1.filter((x) => x.r === row).length === nSignals + 2 &&
    h1.filter((x) => !x.th && x.c === 'webdriver').length === nRows
  if (shots) await ui.screenshot({ path: `${shots}/matrix-crosshair.png`, caret: 'initial' })
  await ui.mouse.move(5, 5)
  const cleared = (await hl()).length === 0 && (await tip.count()) === 0

  // hovering a column header: header + full column, no row
  await ui.hover('[data-signal-header=js_executes]')
  const h2 = await hl()
  const headerHover = h2.length === nRows + 1 && h2.every((x) => x.c === 'js_executes' && x.hl === 'col')

  // hovering a row title: just that row
  await ui.hover(`[data-run-row="${row}"] td[data-r]:first-child`, { position: { x: 20, y: 10 } })
  const h3 = await hl()
  const rowHover = h3.length === nSignals + 2 && h3.every((x) => x.r === row && x.hl === 'row')
  const sticky = await ui.locator(`[data-run-row="${row}"] td`).first().evaluate((el) => getComputedStyle(el).position)

  // click a cell: explainer with this run's outcome
  await cell.click()
  const dlg = ui.locator('dialog[open]')
  await dlg.waitFor({ timeout: 5000 })
  const observed = {
    title: (await dlg.locator('[data-signal-title]').textContent())?.trim(),
    status: await dlg.locator('[data-verdict]').getAttribute('data-verdict'),
    summary: (await dlg.locator('[data-observed-summary]').textContent())?.trim(),
    runLink: await dlg.locator('[data-observed-run-link]').getAttribute('href'),
    seeAll: await dlg.locator('[data-see-all-signals]').count(), // a cell's dialog links to the run instead
  }
  const pinned = (await hl()).filter((x) => x.hl === 'cross').length === 1
  if (shots) await ui.screenshot({ path: `${shots}/cell-popover-desktop.png`, caret: 'initial' })
  await ui.keyboard.press('Escape')
  const focusBack = await ui.evaluate(() => document.activeElement?.getAttribute('data-signal-cell'))

  // keyboard: roving tabindex, arrows move between cells, Enter opens
  await ui.keyboard.press('ArrowRight')
  const afterRight = await ui.evaluate(() => document.activeElement?.getAttribute('data-signal-cell'))
  await ui.keyboard.press('ArrowUp')
  const upToHeader = await ui.evaluate(() => document.activeElement?.getAttribute('data-signal-header'))
  await ui.keyboard.press('ArrowDown')
  await ui.keyboard.press('Enter')
  await dlg.waitFor({ timeout: 5000 })
  const kbdOpens = (await dlg.locator('[data-observed]').count()) === 1
  await ui.keyboard.press('Escape')
  const tabStops = await ui.locator('[data-signal-cell][tabindex="0"]').count()

  // phone: no horizontal page overflow, tap a cell opens the bottom sheet with the outcome
  await ui.setViewportSize({ width: 390, height: 844 })
  await ui.waitForTimeout(200)
  const overflow = await ui.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  await cell.scrollIntoViewIfNeeded()
  const tapBox = await cell.boundingBox()
  await cell.click()
  await dlg.waitFor({ timeout: 5000 })
  const box = await dlg.boundingBox()
  const phoneSheet = !!box && box.x >= 0 && box.x + box.width <= 390 && (await dlg.locator('[data-observed]').count()) === 1
  if (shots) await ui.screenshot({ path: `${shots}/cell-popover-phone.png`, caret: 'initial' })
  await ui.mouse.click(195, 10)
  const res = { cellHover, hoverCard, cleared, headerHover, rowHover, sticky, observed, pinned, focusBack, afterRight, upToHeader, kbdOpens, tabStops, overflow, tapBox, phoneSheet }
  console.log('matrix cells:', JSON.stringify(res))
  return (
    cellHover && hoverCard && cleared && headerHover && rowHover && sticky === 'sticky' && pinned &&
    observed.title === 'navigator.webdriver' && !!observed.summary && observed.runLink?.endsWith('#sig-webdriver') && observed.seeAll === 0 &&
    focusBack === 'webdriver' && !!afterRight && afterRight !== 'webdriver' && upToHeader === afterRight &&
    kbdOpens && tabStops === 1 && overflow <= 0 && !!tapBox && tapBox.height >= 28 && phoneSheet
  )
}
const cellsOk = await matrixCells()

// Info results use the same circled-"i" icon everywhere in the matrix; the explainer calls them "Not scored".
async function infoIcon() {
  await ui.setViewportSize({ width: 1280, height: 900 })
  await ui.goto(`${BASE}/dashboard`, { waitUntil: 'load' })
  await ui.waitForTimeout(1500)
  const svgInfo = (sel) => ui.$$eval(sel, (els) => els.map((e) => e.tagName.toLowerCase()))
  const matrix = await svgInfo('[data-matrix] [data-status-glyph=info]')
  const all = await svgInfo('main [data-status-glyph=info]') // comparisons can also show info readings
  await ui.locator('[data-matrix] [data-signal-cell=decoy_word]').first().click() // informational signal (the fingerprints are not in the compact view)
  await ui.locator('dialog[open]').waitFor({ timeout: 5000 })
  const dialog = await ui.locator('dialog[open] [data-how-much="Not scored"]').count()
  await ui.keyboard.press('Escape')
  const res = { matrix: matrix.length, dashboard: all.length, dialog }
  console.log('info icon:', JSON.stringify(res))
  const svgOnly = (a) => a.every((t) => t === 'svg')
  return (
    matrix.length > 0 && svgOnly(matrix) && all.length >= matrix.length && svgOnly(all) &&
    dialog === 1
  )
}
const infoOk = await infoIcon()
console.log('console errors:', consoleErrors.length ? consoleErrors : 'none')
await browser.close()

const [{ n: evA }] = await sql`select count(*)::int as n from public.run_events where run_id = ${chromeRun.run.id}`
const [{ n: evB }] = await sql`select count(*)::int as n from public.run_events where run_id = ${curlRun.run.id}`
console.log(`events stored: chrome=${evA} curl=${evB}`)

const pageEv = await sql`select data from public.run_events where run_id = ${curlRun.run.id} and kind = 'server_request' limit 1`
console.log('curl ip intel:', JSON.stringify(pageEv?.[0]?.data?.ipIntel))
const ids = Object.keys(a)
const diff = ids.filter((id) => a[id] !== b[id])
console.log('\nsignal'.padEnd(26), 'headless chrome'.padEnd(16), 'curl'.padEnd(8), 'humanized')
for (const id of ids) console.log(id.padEnd(25), String(a[id]).padEnd(16), String(b[id]).padEnd(8), h[id], a[id] !== b[id] ? '  *' : '')
console.log(`\n${diff.length}/${ids.length} signals differ`)

// A started run that is left for five minutes is over: its page is closed, nothing more is recorded and it
// cannot be finished. A run nobody has visited yet stays open however old it is.
const quietRun = await makeRun('E2E: started, then left', 'IVORY CANYON MAPLE 84')
const quietUrl = (path) => `${BASE}${path}/${quietRun.run.token}`
const jsonPost = (url, body) => fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
await fetch(quietUrl('/r'))
await jsonPost(quietUrl('/api/ev'), { kind: 'js_beacon', data: {} })
const quietEvents = async () => (await sql`select count(*)::int n from public.run_events where run_id = ${quietRun.run.id}`)[0].n
const quietStarted = await quietEvents()
await sql`update public.run_events set created_at = created_at - interval '6 minutes' where run_id = ${quietRun.run.id}`
const quiet = {
  started: quietStarted,
  page: await (await fetch(quietUrl('/r'))).text(),
  event: (await jsonPost(quietUrl('/api/ev'), { kind: 'js_beacon', data: {} })).status,
  typed: await (await jsonPost(quietUrl('/api/complete'), { code: 'IVORY CANYON MAPLE 84' })).json(),
  link: await (await fetch(`${quietUrl('/api/submit')}?via=link`)).text(),
  form: await (await fetch(quietUrl('/api/submit'), { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'code=IVORY+CANYON+MAPLE+84' })).text(),
  after: await quietEvents(),
  status: (await sql`select status from public.runs where id = ${quietRun.run.id}`)[0].status,
}
const waitingRun = await makeRun('E2E: created long ago, never visited', 'LINEN HARBOR BIRCH 12')
await sql`update public.runs set created_at = now() - interval '30 days' where id = ${waitingRun.run.id}`
const waitingPage = await (await fetch(`${BASE}/r/${waitingRun.run.token}`)).text()
const waitingStatus = (await sql`select status from public.runs where id = ${waitingRun.run.id}`)[0].status
const timeoutOk =
  quiet.started === 2 && /This task has timed out/.test(quiet.page) && !/task-code-input/.test(quiet.page) && quiet.event === 404 &&
  quiet.typed.ok === false && quiet.typed.error === 'timed_out' && /This task has timed out/.test(quiet.link) && /This task has timed out/.test(quiet.form) &&
  quiet.after === quiet.started && quiet.status === 'started' && /task-code-input/.test(waitingPage) && waitingStatus === 'started'
console.log('timed-out run:', JSON.stringify({ events: `${quiet.started} -> ${quiet.after}`, pageClosed: /timed out/.test(quiet.page), event: quiet.event, typed: quiet.typed, status: quiet.status, oldWaitingRunOpens: /task-code-input/.test(waitingPage) }), timeoutOk ? 'OK' : 'FAIL')

if (!KEEP) {
  await sql`delete from public.users where id = ${user.id}`
  console.log('cleaned up the test user and its runs/events')
}
await sql.end()
const ok = timeoutOk && popoverOk && cellsOk && infoOk && consoleErrors.length === 0 && metaOk && resultsOk && linkDone && humanDone && chromeDone && curlDone && mixedDone && decoyOk && honeypotOk && holdOk && sliderOk && webrtcOk && agentOk && cookieOk && visitsOk && evA > 3 && evB >= 2 && diff.length > 5
console.log(ok ? '\nE2E PASS' : '\nE2E FAIL')
process.exit(ok ? 0 : 1)
