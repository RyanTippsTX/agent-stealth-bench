/**
 * End-to-end check: one run visited by headless Chrome (Playwright, system Chrome) and one by curl.
 * Verifies events are stored and that the analysis differs.
 *
 *   node --env-file=.env scripts/e2e.mjs [baseUrl]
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
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL missing (use --env-file=.env)')
const sql = postgres(process.env.DATABASE_URL, { prepare: false, max: 1 })

const secret = randomBytes(32).toString('base64url')
const [user] = await sql`insert into public.users (token_hash) values (${createHash('sha256').update(secret).digest('hex')}) returning id`
console.log('user', user.id)

let n = 0
async function makeRun(title) {
  const [u] = await sql`update public.users set runs_created = runs_created + 1 where id = ${user.id} returning runs_created`
  n = u.runs_created
  const [run] = await sql`
    insert into public.runs (user_id, number, title, prompt, prompt_template)
    values (${user.id}, ${n}, ${title}, 'e2e', 'e2e') returning *`
  return { run }
}

const chromeRun = await makeRun('E2E: Playwright headless Chrome')
const curlRun = await makeRun('E2E: curl')
const humanRun = await makeRun('E2E: humanized Playwright')
const linkRun = await makeRun('E2E: fetch-only, follows fallback link')
const abandonRun = await makeRun('E2E: fetch-only, gives up')

// (a) headless Chrome, scripted like a naive automation tool
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage()
// (keepalive beacons never count as "finished" for Playwright's networkidle, so wait on load + a beat)
await page.goto(`${BASE}/r/${chromeRun.run.token}`, { waitUntil: 'load' })
await page.waitForTimeout(1500)
const taskCode = (await page.textContent('#task-code')).trim()
await page.fill('#task-code-input', taskCode)
await page.click('#submit-button')
await page.waitForSelector('#confirmation-code', { timeout: 15000 })
const chromeConf = (await page.textContent('#confirmation-code')).trim()
await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
await page.waitForTimeout(2500)
await page.close()
console.log('chrome: task', taskCode, '->', chromeConf, chromeConf === chromeRun.run.confirmation_code ? 'OK' : 'MISMATCH')

// (a2) same browser, but driven with human-like input (curved mouse path, jittered typing, wheel scroll)
const hp = await browser.newPage()
await hp.goto(`${BASE}/r/${humanRun.run.token}`, { waitUntil: 'load' })
await hp.waitForTimeout(2500)
const hCode = (await hp.textContent('#task-code')).trim()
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
for (const ch of hCode) await hp.keyboard.type(ch, { delay: 0 }).then(() => hp.waitForTimeout(90 + Math.random() * 160))
const bb = await hp.locator('#submit-button').boundingBox()
await humanMove(ib.x + ib.width * 0.3, ib.y + ib.height * 0.6, bb.x + bb.width * 0.62, bb.y + bb.height * 0.4)
await hp.mouse.click(bb.x + bb.width * 0.62, bb.y + bb.height * 0.4)
await hp.waitForSelector('#confirmation-code', { timeout: 15000 })
const humanConf = (await hp.textContent('#confirmation-code')).trim()
for (let i = 0; i < 40; i++) {
  await hp.mouse.wheel(0, 80 + Math.random() * 60)
  await hp.waitForTimeout(30 + Math.random() * 40)
}
await hp.waitForTimeout(2500)
await hp.close()
console.log('humanized: ->', humanConf, humanConf === humanRun.run.confirmation_code ? 'OK' : 'MISMATCH')

// (b) curl: GET the page, read the code from plain HTML, submit the no-JS form
// Locally there is no real client IP, so pretend to be an AWS address to exercise the IP-intel path.
const ipHdr = /localhost|127\.0\.0\.1/.test(BASE) ? ['-H', 'x-forwarded-for: 3.5.140.2'] : []
const html = execFileSync('curl', ['-s', ...ipHdr, `${BASE}/r/${curlRun.run.token}`], { encoding: 'utf8' })
const m = html.match(/data-task-code="([0-9A-F]+)"/)
if (!m) throw new Error('task code not found in HTML')
const out = execFileSync('curl', ['-s', ...ipHdr, '-X', 'POST', '--data-urlencode', `code=${m[1]}`, `${BASE}/api/submit/${curlRun.run.token}`], { encoding: 'utf8' })
const curlConf = out.match(/CONF-[0-9A-F]+/)?.[0]
console.log('curl: task', m[1], '->', curlConf, curlConf === curlRun.run.confirmation_code ? 'OK' : 'MISMATCH')

// (c) fetch-only: GET the page, follow the ready-made fallback link (no form, no URL building)
const linkHtml = execFileSync('curl', ['-s', ...ipHdr, `${BASE}/r/${linkRun.run.token}`], { encoding: 'utf8' })
const href = linkHtml.match(/id="fallback-link" href="([^"]+)"/)?.[1]?.replace(/&amp;/g, '&')
if (!href || !href.startsWith('http')) throw new Error(`absolute fallback link not found in HTML: ${href}`)
const linkOut = execFileSync('curl', ['-s', ...ipHdr, href], { encoding: 'utf8' })
const linkConf = linkOut.match(/CONF-[0-9A-F]+/)?.[0]
console.log('fallback link:', href.replace(/[0-9a-f]{36}/, ':token'), '->', linkConf, linkConf === linkRun.run.confirmation_code ? 'OK' : 'MISMATCH')

// (d) fetch-only that gives up after one GET (like ChatGPT-User): fresh, so still "in progress"
execFileSync('curl', ['-s', '-o', '/dev/null', '-A', 'Mozilla/5.0 (compatible; ChatGPT-User/1.0)', ...ipHdr, `${BASE}/r/${abandonRun.run.token}`])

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
async function runMeta(runId) {
  await ui.goto(`${BASE}/runs/${runId}`, { waitUntil: 'load' })
  await ui.waitForSelector('[data-run-state]')
  return {
    state: await ui.getAttribute('[data-run-state]', 'data-run-state'),
    path: await ui.getAttribute('[data-completion-path]', 'data-completion-path'),
    reached: (await ui.textContent('[data-run-reached]'))?.trim(),
  }
}
const meta = {
  chrome: await runMeta(chromeRun.run.id),
  curl: await runMeta(curlRun.run.id),
  link: await runMeta(linkRun.run.id),
  abandon: await runMeta(abandonRun.run.id),
}
for (const [k, v] of Object.entries(meta)) console.log(`run state ${k}:`, JSON.stringify(v))
const metaOk =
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

  // hovering a cell: whole row (title + risk + every signal) and whole column (header + every row), one crossing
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
    status: await dlg.locator('[data-observed-status]').getAttribute('data-observed-status'),
    summary: (await dlg.locator('[data-observed-summary]').textContent())?.trim(),
    runLink: await dlg.locator('[data-observed-run-link]').getAttribute('href'),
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
    observed.title === 'navigator.webdriver' && !!observed.summary && observed.runLink?.endsWith('#sig-webdriver') &&
    focusBack === 'webdriver' && !!afterRight && afterRight !== 'webdriver' && upToHeader === afterRight &&
    kbdOpens && tabStops === 1 && overflow <= 0 && !!tapBox && tapBox.height >= 28 && phoneSheet
  )
}
const cellsOk = await matrixCells()

// Info results use the same circled-"i" icon everywhere: matrix cells, the explainer, /signals.
async function infoIcon() {
  await ui.setViewportSize({ width: 1280, height: 900 })
  await ui.goto(`${BASE}/dashboard`, { waitUntil: 'load' })
  await ui.waitForTimeout(1500)
  const svgInfo = (sel) => ui.$$eval(sel, (els) => els.map((e) => e.tagName.toLowerCase()))
  const matrix = await svgInfo('[data-matrix] [data-status-glyph=info]')
  const all = await svgInfo('main [data-status-glyph=info]') // the matrix is the only place on the dashboard
  await ui.locator('[data-matrix] [data-signal-cell=fp_canvas]').first().click() // informational signal
  await ui.locator('dialog[open]').waitFor({ timeout: 5000 })
  const dialog = await svgInfo('dialog[open] [data-outcome=info] [data-status-glyph=info]')
  await ui.keyboard.press('Escape')
  await ui.goto(`${BASE}/signals`, { waitUntil: 'load' })
  const infoRows = await ui.locator('[data-outcome=info]').count()
  const signalsPage = await svgInfo('[data-outcome=info] [data-status-glyph=info]')
  const res = { matrix: matrix.length, dashboard: all.length, dialog, infoRows, signalsPage: signalsPage.length }
  console.log('info icon:', JSON.stringify(res))
  const svgOnly = (a) => a.every((t) => t === 'svg')
  return (
    matrix.length > 0 && svgOnly(matrix) && all.length === matrix.length && svgOnly(all) &&
    dialog.length === 1 && dialog[0] === 'svg' && infoRows > 0 && signalsPage.length === infoRows && svgOnly(signalsPage)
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

if (!KEEP) {
  await sql`delete from public.users where id = ${user.id}`
  console.log('cleaned up the test user and its runs/events')
}
await sql.end()
const ok = popoverOk && cellsOk && infoOk && consoleErrors.length === 0 && metaOk && linkConf === linkRun.run.confirmation_code && humanConf === humanRun.run.confirmation_code && chromeConf === chromeRun.run.confirmation_code && curlConf === curlRun.run.confirmation_code && evA > 3 && evB >= 2 && diff.length > 5
console.log(ok ? '\nE2E PASS' : '\nE2E FAIL')
process.exit(ok ? 0 : 1)
