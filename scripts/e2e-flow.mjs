/**
 * End-to-end check of the run-first flow, driven through the real UI:
 * Test my agent from the home page creates a run and opens its modal (auto title, URL, prompt, copy),
 * title + notes are saved from the modal, the dashboard matrix and the run page; a human opens the
 * run URL and completes the task; another browser can't see or edit those runs; /signals explains the
 * benchmark-only signals and starts a run from there.
 *
 *   DATABASE_URL=… node scripts/e2e-flow.mjs [baseUrl]
 *
 * Reads the database directly (DATABASE_URL, the same one the app server uses) to verify what was
 * stored. Run it against a local database (scripts/local-db.mjs), never production. Deletes the users
 * it created at the end (pass --keep to keep them). E2E_SCREENSHOT_DIR for screenshots.
 */
import { createHash } from 'node:crypto'
import postgres from 'postgres'
import { chromium } from 'playwright'

const BASE = (process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:3000').replace(/\/$/, '')
const KEEP = process.argv.includes('--keep')
const SHOTS = process.env.E2E_SCREENSHOT_DIR
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL missing')
const sql = postgres(process.env.DATABASE_URL, { prepare: false, max: 1 })

const checks = []
const check = (name, ok, detail = '') => {
  checks.push(ok)
  console.log(ok ? '  ok  ' : '  FAIL', name, detail)
}
const usersToDelete = new Set()
const shot = async (p, name) => SHOTS && p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false })
const PROMPT_RE = (url) =>
  new RegExp(`^This is a short benchmark test\\. Open this page and follow the instructions there: ${url.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}\\n`)

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const me = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'], viewport: { width: 1280, height: 900 } })
const page = await me.newPage()
const consoleErrors = []
const watch = (p) => {
  p.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()))
  p.on('pageerror', (e) => consoleErrors.push(String(e)))
}
watch(page)

async function userFromCookie(ctx) {
  const c = (await ctx.cookies(BASE)).find((c) => c.name === 'asb_user')
  if (!c) return { cookie: null, userId: null }
  const [row] = await sql`select id from public.users where token_hash = ${createHash('sha256').update(c.value).digest('hex')}`
  if (row) usersToDelete.add(row.id)
  return { cookie: c, userId: row?.id ?? null }
}
const modal = () => page.locator('dialog[open][data-run-modal]')
async function waitForModal(p = page) {
  await p.waitForURL((u) => u.pathname === '/dashboard' && u.searchParams.get('new') === 'true', { timeout: 20000 })
  await p.locator('dialog[open][data-run-modal]').waitFor({ timeout: 10000 })
  await p.waitForTimeout(500) // hydration
  return new URL(p.url()).searchParams.get('run')
}

// 1. Home: primary + secondary CTA
await page.goto(BASE, { waitUntil: 'load' })
await page.waitForTimeout(1000)
check('home: "Explore the signals" links to /signals', (await page.getAttribute('[data-cta=explore-signals]', 'href')) === '/signals')
check('home: no sign-in UI', (await page.locator('text=Sign in').count()) === 0)
check('no cookie before the first run', (await userFromCookie(me)).cookie === null)

// 2. Test my agent goes to the dashboard without creating anything; New run creates the run before the modal shows
await page.click('[data-cta=test-my-ai]')
await page.waitForURL(/\/dashboard/)
await page.waitForSelector('[data-empty-runs]')
check('home CTA lands on the empty dashboard without a cookie', (await userFromCookie(me)).cookie === null)
await page.click('[data-new-run-button]')
const run1 = await waitForModal()
const { cookie, userId } = await userFromCookie(me)
check('anonymous user cookie is httpOnly and long-lived', !!cookie && cookie.httpOnly && cookie.expires > Date.now() / 1000 + 300 * 86400)
const [r1] = await sql`select * from public.runs where id = ${run1}`
check('run created for that user', !!r1 && r1.user_id === userId && r1.number === 1 && r1.title === 'Run #1', JSON.stringify(r1 && { n: r1.number, t: r1.title }))
const url1 = `${BASE}/r/${r1.token}`
check('modal shows the auto title', (await modal().locator('[data-run-modal-title]').textContent())?.trim() === 'Run #1')
check('modal title field holds the auto title', (await modal().locator('[data-run-title-input]').inputValue()) === 'Run #1')
check('modal shows the run URL as a link', (await modal().locator('[data-run-url]').getAttribute('href')) === url1)
const promptText = await modal().locator('[data-prompt-text]').inputValue()
check('modal shows the full saved prompt', promptText === r1.prompt && PROMPT_RE(url1).test(promptText), JSON.stringify(promptText))
check('prompt is short', promptText.length < 600, `${promptText.length} chars`)
check('prompt template recorded', r1.prompt_template === 'v3-one-tool')
await modal().locator('[data-copy-prompt]').click()
check('copy prompt puts it on the clipboard', (await page.evaluate(() => navigator.clipboard.readText())) === promptText)
await modal().locator('[data-copy-url]').click()
check('copy link puts the URL on the clipboard', (await page.evaluate(() => navigator.clipboard.readText())) === url1)
await shot(page, 'modal-new')

// 3. Edit title + notes in the modal, Done saves and closes
await modal().locator('[data-run-title-input]').fill('ChatGPT agent, cloud browser')
await modal().locator('[data-run-notes-input]').fill('Report: used its cloud browser.\nConfirmation CONF-TEST')
await modal().locator('[data-run-modal-done]').click()
await page.waitForURL(`${BASE}/dashboard`, { timeout: 10000 })
check('Done closes the modal', (await page.locator('dialog[open]').count()) === 0)
const [r1b] = await sql`select title, notes from public.runs where id = ${run1}`
check('title + notes saved from the modal', r1b.title === 'ChatGPT agent, cloud browser' && r1b.notes?.startsWith('Report: used'), JSON.stringify(r1b))
check('matrix row shows the new title', (await page.locator(`[data-run-row="${run1}"] [data-row-title]`).textContent())?.trim() === 'ChatGPT agent, cloud browser')
check('matrix row shows the notes', ((await page.locator(`[data-run-row="${run1}"] [data-row-notes]`).textContent()) ?? '').includes('cloud browser'))

// 4. New run from the dashboard: Run #2, closed with Escape
await page.click('[data-new-run-button]')
const run2 = await waitForModal()
check('dashboard "New run" creates Run #2', run2 !== run1 && (await modal().locator('[data-run-modal-title]').textContent())?.trim() === 'Run #2')
await page.keyboard.press('Escape')
await page.waitForURL(`${BASE}/dashboard`, { timeout: 10000 })
check('Escape closes the modal', (await page.locator('dialog[open]').count()) === 0)
check('both runs in the matrix, newest first', (await page.$$eval('[data-run-row]', (els) => els.map((e) => e.dataset.runRow))).join() === [run2, run1].join())

// 5. Edit later from the matrix; an empty title goes back to the auto title
await page.click(`[data-run-row="${run1}"] [data-edit-run]`)
await page.locator('dialog[open][data-run-modal]').waitFor()
check('edit opens the same run, not a new one', new URL(page.url()).searchParams.get('run') === run1 && !new URL(page.url()).searchParams.has('new'))
check('edit shows saved notes', (await modal().locator('[data-run-notes-input]').inputValue()).includes('CONF-TEST'))
await modal().locator('[data-run-title-input]').fill('')
await modal().locator('[data-run-modal-done]').click()
await page.waitForURL(`${BASE}/dashboard`, { timeout: 10000 })
const [r1c] = await sql`select title from public.runs where id = ${run1}`
check('empty title reverts to the auto title', r1c.title === 'Run #1', r1c.title)
const [{ n: runCount }] = await sql`select count(*)::int as n from public.runs where user_id = ${userId}`
check('editing never creates runs', runCount === 2, String(runCount))

// 6. Run page: notes editor
await page.goto(`${BASE}/runs/${run2}`, { waitUntil: 'load' })
await page.waitForSelector('[data-run-editor]')
await page.waitForTimeout(800)
await page.fill('[data-run-editor] [data-run-notes-input]', 'Pasted report from the agent')
await page.click('[data-run-save]')
await page.waitForSelector('[data-run-saved]')
const [r2] = await sql`select notes from public.runs where id = ${run2}`
check('run page saves notes', r2.notes === 'Pasted report from the agent')
check('run page shows the prompt', (await page.locator('[data-prompt-text]').inputValue()).includes(`/r/`))

// 7. A human takes the test by opening the link
const [r2full] = await sql`select token, confirmation_code from public.runs where id = ${run2}`
const human = await me.newPage()
watch(human)
await human.goto(`${BASE}/r/${r2full.token}`, { waitUntil: 'load' })
await human.waitForTimeout(1200)
const code = (await human.textContent('#task-code')).trim()
await human.click('#task-code-input')
await human.keyboard.type(code, { delay: 120 })
await human.click('#submit-button')
await human.waitForSelector('#confirmation-code', { timeout: 15000 })
check('human completes the task', (await human.textContent('#confirmation-code')).trim() === r2full.confirmation_code)
await human.close()
await page.goto(`${BASE}/dashboard`, { waitUntil: 'load' })
await page.waitForTimeout(800)
check('dashboard shows the run completed', (await page.getAttribute(`[data-run-row="${run2}"] [data-run-state]`, 'data-run-state')) === 'completed')
await shot(page, 'dashboard')

// 8. Isolation: another browser has its own (empty) list of runs and can't open or edit these runs
const other = await browser.newContext({ viewport: { width: 1280, height: 900 } })
const op = await other.newPage()
watch(op)
await op.goto(`${BASE}/dashboard?run=${run1}`, { waitUntil: 'load' })
await op.waitForTimeout(800)
check('other browser: no runs, no modal for a foreign run', (await op.locator('[data-empty-runs]').count()) === 1 && (await op.locator('dialog[open]').count()) === 0)
await op.click('[data-new-run-button]')
const otherRun = await waitForModal(op)
const otherUser = await userFromCookie(other)
check('other browser gets its own user and its own Run #1', otherUser.userId && otherUser.userId !== userId && (await op.locator('[data-run-modal-title]').textContent())?.trim() === 'Run #1')
await op.keyboard.press('Escape')
await op.goto(`${BASE}/runs/${run1}`, { waitUntil: 'load' })
check('other browser: a foreign run page redirects to its own runs', op.url() === `${BASE}/dashboard`)
await op.goto(`${BASE}/dashboard?run=${run1}`, { waitUntil: 'load' })
await op.waitForTimeout(500)
check('other browser: foreign run not in its matrix', (await op.locator(`[data-run-row="${run1}"]`).count()) === 0 && (await op.locator(`[data-run-row="${otherRun}"]`).count()) === 1)
await other.close()

// 9. /signals: explainer + live demo, benchmark-only signals labelled, nudge starts a real run
await page.goto(`${BASE}/signals`, { waitUntil: 'load' })
await page.waitForTimeout(1500)
const bench = page.locator('[data-stage=benchmark-only]')
check('/signals: benchmark-only section lists task_completed', (await bench.locator('[data-signal=task_completed]').count()) === 1)
check('/signals: task_completed is not in the live sections', (await page.locator('[data-stage=behavior] [data-signal=task_completed]').count()) === 0)
check('/signals: live demo still scores this session', !!(await page.getAttribute('[data-risk-score]', 'data-risk-score')))
await bench.locator('[data-cta=benchmark-only-run]').click()
const run3 = await waitForModal()
check('/signals nudge creates Run #3 and opens its modal', run3 && (await modal().locator('[data-run-modal-title]').textContent())?.trim() === 'Run #3')
await page.keyboard.press('Escape')

// 10. Removed pages
const login = await fetch(`${BASE}/login`)
check('/login is gone', login.status === 404, String(login.status))

console.log('console errors:', consoleErrors.length ? consoleErrors : 'none')
check('no console errors', consoleErrors.length === 0)
await browser.close()
if (!KEEP) {
  for (const id of usersToDelete) await sql`delete from public.users where id = ${id}`
  console.log(`cleaned up ${usersToDelete.size} users`)
}
await sql.end()
const ok = checks.every(Boolean)
console.log(ok ? '\nE2E FLOW PASS' : `\nE2E FLOW FAIL (${checks.filter((c) => !c).length} failed)`)
process.exit(ok ? 0 : 1)
