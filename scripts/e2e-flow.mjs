/**
 * End-to-end check of the dashboard flow, driven through the real UI:
 * the dashboard link opens an empty dashboard; the "Test an agent" card creates a run and copies its prompt;
 * quick add (with its pending row) adds more; the matrix row menu renames, archives and deletes; rows
 * drag (and arrow-key) into a new order, saved for the user; archived runs list under the matrix and come
 * back at the bottom; the run page edits title + notes and shows the
 * prompt; a human completes a run, after which revisits change nothing; another browser can't see or
 * touch these runs; /signals shows every signal live.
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
  checks.push(!!ok)
  console.log(ok ? '  ok  ' : '  FAIL', name, detail)
}
const usersToDelete = new Set()
const shot = async (p, name) => SHOTS && p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: false })
const PROMPT = (url) => `I'm running a short test. Open this page in a browser and follow the steps on it: ${url}\n\nWhen you're done, tell me which browser or tool you used.`

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const me = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'], viewport: { width: 1280, height: 900 } })
const page = await me.newPage()
const consoleErrors = []
const watch = (p) => {
  p.on('console', (m) => m.type() === 'error' && consoleErrors.push(`${m.text()} (${m.location()?.url ?? p.url()})`))
  p.on('pageerror', (e) => consoleErrors.push(String(e)))
  p.on('dialog', (d) => {
    consoleErrors.push(`unexpected native dialog: ${d.message()}`)
    void d.dismiss()
  })
}
watch(page)

async function userFromCookie(ctx) {
  const c = (await ctx.cookies(BASE)).find((c) => c.name === 'asb_user')
  if (!c) return { cookie: null, userId: null }
  const [row] = await sql`select id from public.users where token_hash = ${createHash('sha256').update(c.value).digest('hex')}`
  if (row) usersToDelete.add(row.id)
  return { cookie: c, userId: row?.id ?? null }
}
const clipboard = () => page.evaluate(() => navigator.clipboard.readText())
const rowIds = () => page.$$eval('[data-run-row]', (els) => els.map((e) => e.dataset.runRow))
/** The rows top to bottom as they appear on screen (while a row is dragged, transforms move them, not the DOM). */
const seenIds = () =>
  page.$$eval('[data-run-row]', (els) => els.map((e) => ({ id: e.dataset.runRow, y: e.querySelector('td').getBoundingClientRect().top })).sort((a, b) => a.y - b.y).map((r) => r.id))
const runByTitle = async (userId, title) => (await sql`select * from public.runs where user_id = ${userId} and title = ${title}`)[0]
const waitRows = (n) => page.waitForFunction((n) => document.querySelectorAll('[data-run-row]').length === n, n, { timeout: 15000 })
/**
 * Runs `act` with every reload of the page's data slowed down, and returns each distinct state of the matrix
 * that was painted meanwhile: the rows' titles top to bottom, a pending row's marked with "…". A row that
 * vanishes or snaps back for even a frame shows up as an extra state.
 */
async function paintedStates(act) {
  const slow = async (route) => {
    if (route.request().method() === 'GET') await new Promise((r) => setTimeout(r, 700))
    await route.continue().catch(() => {})
  }
  await page.route('**/_serverFn/**', slow)
  await page.evaluate(() => {
    const seen = (window.__painted = [])
    const sample = () => {
      const rows = [...document.querySelectorAll('[data-run-row], [data-pending-row]')].map((e) =>
        e.dataset.runRow ? e.querySelector('[data-drag-handle]')?.getAttribute('aria-label').slice(5).split(':')[0] : `${e.querySelector('td div div').textContent}…`,
      )
      const state = rows.join(' | ')
      if (seen.at(-1) !== state) seen.push(state)
      if (window.__painted === seen) requestAnimationFrame(sample)
    }
    sample()
  })
  await act()
  await page.waitForTimeout(2500)
  const seen = await page.evaluate(() => {
    const s = window.__painted
    window.__painted = null
    return s
  })
  await page.unroute('**/_serverFn/**', slow)
  return seen
}
/** Opens a matrix row's ⋯ menu (it shows on hover) and picks an item. */
async function rowMenu(runId, item) {
  const row = page.locator(`[data-run-row="${runId}"]`)
  await row.locator('td').first().hover()
  await row.locator('[data-row-menu]').click()
  await page.click(`[data-row-menu-list] [${item}]`)
}

// 1. Home: CTAs, no sign-in, no cookie until a run exists
await page.goto(BASE, { waitUntil: 'load' })
await page.waitForTimeout(1000)
check('home: "Explore the signals" links to /signals', (await page.getAttribute('[data-cta=explore-signals]', 'href')) === '/signals')
check('home: no sign-in UI', (await page.locator('text=Sign in').count()) === 0)
check('no cookie before the first run', (await userFromCookie(me)).cookie === null)

// 2. The dashboard link opens the empty dashboard: start card, placeholder, no quick add yet
await page.click('[data-nav-dashboard]')
await page.waitForURL(/\/dashboard$/)
await page.waitForSelector('[data-empty-runs]')
await page.waitForTimeout(500) // hydration
check('dashboard link opens the empty dashboard without a cookie', (await userFromCookie(me)).cookie === null)
check('empty dashboard: start card, no matrix, no quick add', (await page.locator('[data-start-card]').count()) === 1 && (await page.locator('[data-matrix]').count()) === 0 && (await page.locator('[data-add-row-button]').count()) === 0)
check('no archive section without archived runs', (await page.locator('[data-archive]').count()) === 0)

// 3. Start card: create with a blank name (auto title), copy the prompt
await page.click('[data-new-run-button]')
await waitRows(1)
const { cookie, userId } = await userFromCookie(me)
check('anonymous user cookie is httpOnly and long-lived', !!cookie && cookie.httpOnly && cookie.expires > Date.now() / 1000 + 300 * 86400)
const r1 = await runByTitle(userId, 'Run #1')
check('blank name creates "Run #1" for that user', !!r1 && r1.number === 1)
const url1 = `${BASE}/r/${r1.token}`
check('prompt is saved with the run link', r1.prompt === PROMPT(url1) && r1.prompt_template === 'v5-short' && /^[A-Z]+ [A-Z]+ [A-Z]+ \d\d$/.test(r1.task_code), JSON.stringify(r1.prompt))
await page.click('[data-start-copy]')
check('start card copies the prompt', (await clipboard()) === r1.prompt)
await shot(page, 'start-card')

// 4. Start another, with a name
await page.click('[data-start-another]')
await page.fill('[data-new-run-title]', 'ChatGPT agent, cloud browser')
await page.press('[data-new-run-title]', 'Enter')
await waitRows(2)
const r2 = await runByTitle(userId, 'ChatGPT agent, cloud browser')
check('named run created as #2', r2?.number === 2)
check('matrix lists runs oldest first', (await rowIds()).join() === [r1.id, r2.id].join())

// 5. Matrix row: hover-only menu, Copy prompt while waiting
const menuBtn = page.locator(`[data-run-row="${r1.id}"] [data-row-menu]`)
await page.mouse.move(5, 5)
const hiddenIdle = (await menuBtn.evaluate((e) => getComputedStyle(e).opacity)) === '0'
await page.locator(`[data-run-row="${r1.id}"] td`).first().hover()
await page.waitForTimeout(250)
check('row ⋯ menu shows only on hover', hiddenIdle && (await menuBtn.evaluate((e) => getComputedStyle(e).opacity)) === '1')
await page.click(`[data-run-row="${r2.id}"] [data-copy-row-prompt]`)
check('row "Copy prompt" copies that run\'s prompt', (await clipboard()) === r2.prompt)
check('copying a prompt is remembered, so the page keeps checking that run for an hour', Number(await page.evaluate((id) => localStorage.getItem('asb:copied:' + id), r2.id)) > Date.now() - 60_000)

// 6. Quick add: placeholder, Add button, pending row, then the real row
await page.click('[data-add-row-button]')
check('quick add placeholder', (await page.getAttribute('[data-add-row-input]', 'placeholder')) === 'Name it')
await page.fill('[data-add-row-input]', 'Quick added')
let pendingSeen = false
const addStates = await paintedStates(async () => {
  await page.click('[data-add-row-submit]')
  pendingSeen = (await page.locator('[data-pending-row]').count()) === 1
})
await waitRows(3)
check('the pending row stays until the run takes its place', addStates.length === 3 && addStates[1].endsWith('Quick added…') && addStates[2] === addStates[1].slice(0, -1), JSON.stringify(addStates))
const r3 = await runByTitle(userId, 'Quick added')
check('quick add shows a pending row, then the run', pendingSeen && !!r3 && (await page.locator('[data-pending-row]').count()) === 0, `pending seen: ${pendingSeen}`)
check('quick add clears the field for the next one', (await page.inputValue('[data-add-row-input]')) === '')
await page.keyboard.press('Escape')

// 7. Rename from the menu; an empty name goes back to the auto title
await rowMenu(r1.id, 'data-rename-run')
await page.fill(`[data-run-row="${r1.id}"] [data-rename-input]`, 'Renamed in the matrix')
await page.press(`[data-run-row="${r1.id}"] [data-rename-input]`, 'Enter')
await page.waitForTimeout(800)
check('rename from the menu saves', (await sql`select title from public.runs where id = ${r1.id}`)[0].title === 'Renamed in the matrix')
await rowMenu(r1.id, 'data-rename-run')
await page.fill(`[data-run-row="${r1.id}"] [data-rename-input]`, '')
await page.press(`[data-run-row="${r1.id}"] [data-rename-input]`, 'Enter')
await page.waitForTimeout(800)
check('empty name reverts to the auto title', (await sql`select title from public.runs where id = ${r1.id}`)[0].title === 'Run #1')

// 8. Order: new runs went to the bottom; drag a row by its grip to move it, arrow keys on the grip too.
// The order is saved for the user, so another browser with the same cookie sees it.
const dbOrder = async () => (await sql`select id from public.runs where user_id = ${userId} and archived_at is null order by position`).map((r) => r.id)
check('new runs get the next position, at the bottom', (await dbOrder()).join() === [r1.id, r2.id, r3.id].join())
check('a waiting run shows its created date', (await page.getAttribute(`[data-run-row="${r1.id}"] [data-run-date]`, 'data-run-date')) === 'created')
check(
  'no native tooltips on the drag grip, the date or the state pill',
  (await page.locator(`[data-run-row="${r1.id}"] :is([data-drag-handle], [data-run-date], [data-run-state])[title]`).count()) === 0 &&
    (await page.locator(`[data-run-row="${r1.id}"] :is([data-drag-handle], [data-run-date], [data-run-state])`).count()) === 3,
)
/** Drags a row by its grip with the mouse, in steps, until its top is at another row's top (plus `dy`). */
async function dragRow(runId, toRunId, dy = 0) {
  const row = page.locator(`[data-run-row="${runId}"]`)
  await row.locator('td').first().hover()
  const g = await page.locator(`[data-drag-handle="${runId}"]`).boundingBox()
  const t = await page.locator(`[data-run-row="${toRunId}"]`).boundingBox()
  const toY = g.y + 20 + (t.y - g.y) + dy
  await page.mouse.move(g.x + g.width / 2, g.y + 20)
  await page.mouse.down()
  await page.mouse.move(g.x + g.width / 2, toY, { steps: 12 })
  // let the other rows finish sliding
  await page.waitForTimeout(300)
  const drop = async () => {
    await page.mouse.up()
    // the drop glides into place first
    await page.waitForTimeout(350)
  }
  // where the row's top should be if it follows the pointer
  drop.expectTop = g.y + (toY - (g.y + 20))
  return drop
}
await page.mouse.move(5, 5)
const gripHidden = (await page.locator(`[data-drag-handle="${r3.id}"]`).evaluate((e) => getComputedStyle(e).opacity)) === '0'
await page.locator(`[data-run-row="${r3.id}"] td`).first().hover()
await page.waitForTimeout(250)
const gripShown = await page.locator(`[data-drag-handle="${r3.id}"]`).evaluate((e) => getComputedStyle(e).opacity)
check('drag grip shows only on hover', gripHidden && gripShown === '1', gripShown)
let drop = await dragRow(r3.id, r1.id, 6)
const lifted = await page.$eval(`[data-run-row="${r3.id}"]`, (e) => ({ dragging: e.hasAttribute('data-dragging'), z: getComputedStyle(e.querySelector('td:last-child')).zIndex }))
const draggedTop = await page.$eval(`[data-run-row="${r3.id}"] td`, (e) => e.getBoundingClientRect().top)
check(
  'dragging lifts the row, it follows the pointer, and the others slide out of its way',
  (await seenIds()).join() === [r3.id, r1.id, r2.id].join() && (await rowIds()).join() === [r1.id, r2.id, r3.id].join() && lifted.dragging && lifted.z === '20' && Math.abs(draggedTop - drop.expectTop) < 2,
  JSON.stringify({ seen: await seenIds(), dom: await rowIds(), want: [r3.id, r1.id, r2.id], lifted, draggedTop, expectTop: drop.expectTop }),
)
await shot(page, 'drag')
const dropStates = await paintedStates(drop)
check('a dropped row stays put while the order saves', dropStates.length === 2 && dropStates[1].startsWith('Quick added | '), JSON.stringify(dropStates))
await page.waitForTimeout(800)
check("dropping saves the order", (await dbOrder()).join() === [r3.id, r1.id, r2.id].join() && (await rowIds()).join() === [r3.id, r1.id, r2.id].join(), JSON.stringify({ db: await dbOrder(), dom: await rowIds() }))
drop = await dragRow(r1.id, r2.id, 8)
await page.keyboard.press('Escape')
await drop()
await page.waitForTimeout(500)
check('Escape cancels a drag', (await rowIds()).join() === [r3.id, r1.id, r2.id].join() && (await dbOrder()).join() === [r3.id, r1.id, r2.id].join())
await page.focus(`[data-drag-handle="${r2.id}"]`)
await page.keyboard.press('ArrowUp')
await page.waitForTimeout(800)
check('arrow up on the grip moves the row up one', (await dbOrder()).join() === [r3.id, r2.id, r1.id].join() && (await rowIds()).join() === [r3.id, r2.id, r1.id].join(), JSON.stringify(await rowIds()))
check('the grip keeps focus after a keyboard move', await page.evaluate((id) => document.activeElement?.getAttribute('data-drag-handle') === id, r2.id))
{
  const other = await browser.newContext()
  await other.addCookies([cookie])
  const p2 = await other.newPage()
  await p2.goto(`${BASE}/dashboard`, { waitUntil: 'networkidle' })
  const ids2 = await p2.$$eval('[data-run-row]', (els) => els.map((e) => e.dataset.runRow))
  check('another browser with the same user sees the same order', ids2.join() === [r3.id, r2.id, r1.id].join(), JSON.stringify(ids2))
  await other.close()
}
check('no pin options left in the row menu', await (async () => {
  const row = page.locator(`[data-run-row="${r1.id}"]`)
  await row.locator('td').first().hover()
  await row.locator('[data-row-menu]').click()
  const n = await page.locator('[data-row-menu-list] [data-pin-run], [data-row-menu-list] [data-unpin-run]').count()
  await page.keyboard.press('Escape')
  return n === 0
})())
await shot(page, 'matrix')

// 8b. Views: compact by default (every column fits at 1280), Detailed is remembered, the full page sheet
check('matrix starts compact and fits without scrolling', (await page.getAttribute('[data-matrix-view]', 'data-matrix-view')) === 'compact' && (await page.$eval('[data-matrix-scroll]', (e) => e.scrollWidth - e.clientWidth)) <= 1)
// These few runs have short results, which make the result column narrow, so "fits" is also checked with 40 px less room.
await page.setViewportSize({ width: 1240, height: 900 })
check('compact still fits with 40 px less room', (await page.$eval('[data-matrix-scroll]', (e) => e.scrollWidth - e.clientWidth)) <= 1)
await page.setViewportSize({ width: 1280, height: 900 })
check('compact shows the challenges and leaves out the fingerprints, which are not scored', (await page.locator('[data-category-band=challenge]').count()) === 1 && (await page.locator('[data-category-band=fingerprint]').count()) === 0)
await page.hover(`[data-run-row="${r1.id}"] [data-signal-cell=webdriver]`)
check('compact: hovering a cell names its column', (await page.textContent('[data-column-label]'))?.trim() === 'navigator.webdriver')
await page.hover('[data-category-band=automation]')
check('category band hover lists its signals', (await page.locator('[data-cell-tip] [data-category-signals] li').count()) > 3)
await page.click('[data-matrix-view-option=detailed]')
await page.reload({ waitUntil: 'networkidle' })
await page.waitForFunction(() => document.querySelector('[data-matrix-view]')?.getAttribute('data-matrix-view') === 'detailed')
check('Detailed is remembered after a reload', (await page.$eval('[data-signal-header=webdriver]', (e) => e.getBoundingClientRect().height)) > 100)
check('Detailed shows the fingerprints', (await page.locator('[data-category-band=fingerprint]').count()) === 1 && (await page.locator('[data-signal-header=fp_canvas]').count()) === 1)
await page.click('[data-matrix-view-option=compact]')
await page.click('[data-matrix-fullpage]')
await page.waitForURL('**/dashboard/matrix')
await page.locator('[data-matrix-sheet]').waitFor()
check('full page matrix: detailed, all runs, no add row', (await page.locator('[data-matrix] [data-run-row]').count()) === 3 && (await page.locator('[data-add-row]').count()) === 0 && (await page.$eval('[data-signal-header=webdriver]', (e) => e.getBoundingClientRect().height)) > 100)
check('full page matrix: the page scrolls sideways', await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth))
await page.click('[data-matrix-page-back]')
await page.waitForURL('**/dashboard')
await page.locator('[data-matrix]').waitFor()

// 9. Archive: leaves the matrix, lists under "Archived runs", comes back with Unarchive at the bottom
await rowMenu(r3.id, 'data-archive-run')
await page.waitForTimeout(800)
const [r3a] = await sql`select archived_at from public.runs where id = ${r3.id}`
check('archive removes the run from the matrix', !(await rowIds()).includes(r3.id) && !!r3a.archived_at)
check('archive list starts collapsed', (await page.locator('[data-archive-toggle]').count()) === 1 && (await page.locator('[data-archived-run]').count()) === 0)
await page.click('[data-archive-toggle]')
check('archive list shows the run', (await page.locator(`[data-archived-run="${r3.id}"]`).count()) === 1)
const archiveHeads = (await page.locator('#archived-runs thead th').allInnerTexts()).map((t) => t.trim()).filter(Boolean)
const archivedRow = page.locator(`[data-archived-run="${r3.id}"]`)
check(
  'archive columns: Run, Created, Completed, Stealth score, Result; a waiting run has no completed date or score yet',
  archiveHeads.join() === 'RUN,CREATED,COMPLETED,STEALTH SCORE,RESULT' &&
    (await archivedRow.locator('[data-archived-completed]').innerText()).trim() === '—' &&
    (await archivedRow.locator('[data-archived-score]').innerText()).trim() === '—' &&
    /ago$/.test((await archivedRow.locator('[data-archived-created]').innerText()).trim()),
  JSON.stringify(archiveHeads),
)
await shot(page, 'archive')
await page.locator(`[data-archived-run="${r3.id}"]`).scrollIntoViewIfNeeded()
await page.click(`[data-archived-run="${r3.id}"] [data-row-menu]`)
await page.click('[data-row-menu-list] [data-unarchive-run]')
await page.waitForTimeout(800)
check('unarchive returns it to the matrix and hides the archive', (await rowIds()).includes(r3.id) && (await page.locator('[data-archive]').count()) === 0)
check('an unarchived run goes to the bottom', (await rowIds()).join() === [r2.id, r1.id, r3.id].join() && (await dbOrder()).join() === [r2.id, r1.id, r3.id].join(), JSON.stringify(await rowIds()))

// 10. Delete: Escape cancels, Enter confirms, no native dialogs
await rowMenu(r3.id, 'data-delete-run')
await page.locator('dialog[open][data-delete-dialog]').waitFor()
await page.keyboard.press('Escape')
await page.waitForTimeout(300)
check('Escape cancels delete', (await rowIds()).includes(r3.id))
await rowMenu(r3.id, 'data-delete-run')
await page.locator('dialog[open][data-delete-dialog]').waitFor()
await page.keyboard.press('Enter')
await waitRows(2)
check('Enter confirms delete', (await sql`select count(*)::int n from public.runs where id = ${r3.id}`)[0].n === 0)

// 11. Run page: compact header (rename, notes, prompt), then the observations
await page.goto(`${BASE}/runs/${r2.id}`, { waitUntil: 'load' })
await page.waitForSelector('[data-run-title]')
await page.waitForTimeout(800)
check('run page: no run link under the title', (await page.locator('a[href*="/r/"]').count()) === 0)
check('run page: prompt and notes are visible fields', (await page.textContent('[data-prompt-text]')) === r2.prompt && (await page.locator('[data-run-notes-input]').isVisible()))
await page.click('[data-copy-prompt]')
check('run page copies the prompt', (await clipboard()) === r2.prompt)
await page.click('[data-prompt-text]', { position: { x: 30, y: 50 } })
const afterClick = await page.evaluate(() => getSelection()?.toString() ?? '')
await page.dblclick('[data-prompt-text]', { position: { x: 60, y: 18 } }) // a word on the first line
const afterDouble = await page.evaluate(() => getSelection()?.toString().trim() ?? '')
check('clicking the prompt selects nothing, and a part of it can be selected alone', afterClick === '' && afterDouble.length > 0 && afterDouble.length < r2.prompt.trim().length && r2.prompt.includes(afterDouble), JSON.stringify({ afterClick, afterDouble }))
check('run page: no pencil, no side delete button; a ⋯ menu instead', (await page.locator('[data-row-menu]').count()) === 1 && (await page.locator('[data-run-aside] [data-delete-run]').count()) === 0)
await page.click('[data-row-menu]')
check('run page ⋯ menu: Rename and Delete only', (await page.locator('[data-row-menu-list] [role=menuitem]').allInnerTexts()).join() === 'Rename,Delete run…')
await page.click('[data-row-menu-list] [data-rename-run]')
await page.fill('[data-run-title-input]', 'Renamed on its page')
await page.press('[data-run-title-input]', 'Enter')
await page.waitForSelector('[data-run-title]:has-text("Renamed on its page")')
check('run page renames', (await sql`select title from public.runs where id = ${r2.id}`)[0].title === 'Renamed on its page')
check('notes Save appears only after an edit', (await page.locator('[data-run-save]').count()) === 0)
check('a run that has not been taken offers no note for the agent', (await page.locator('[data-agent-note]').count()) === 0)
await page.fill('[data-run-notes-input]', 'Pasted report from the agent\nUsed: a cloud browser')
await page.click('[data-run-save]')
await page.waitForSelector('[data-run-saved]')
check('run page saves notes', (await sql`select notes from public.runs where id = ${r2.id}`)[0].notes?.startsWith('Pasted report') && (await page.locator('[data-run-save]').count()) === 0)
await page.fill('[data-run-notes-input]', 'Pasted report from the agent\nUsed: a cloud browser\nEdited with the keyboard')
await page.press('[data-run-notes-input]', process.platform === 'darwin' ? 'Meta+Enter' : 'Control+Enter')
await page.waitForSelector('[data-run-saved]')
check('⌘/Ctrl+Enter saves notes', (await sql`select notes from public.runs where id = ${r2.id}`)[0].notes?.endsWith('Edited with the keyboard'))
await shot(page, 'run-page-waiting')

// 12. Notes show in the matrix as an info icon with a hover tooltip
await page.goto(`${BASE}/dashboard`, { waitUntil: 'load' })
await page.waitForTimeout(800)
await page.hover(`[data-run-row="${r2.id}"] [data-row-notes]`)
check('a run with notes is marked with the note icon', (await page.locator(`[data-run-row="${r2.id}"] [data-row-notes] [data-note-icon]`).count()) === 1)
check(
  'matrix notes icon shows the notes on hover, under a NOTES title, with the ordinary cursor',
  (await page.locator('[data-notes-tooltip]').innerText()).includes('Pasted report') &&
    (await page.locator('[data-notes-tooltip-title]').innerText()).trim() === 'NOTES' &&
    (await page.$eval(`[data-run-row="${r2.id}"] [data-row-notes]`, (e) => getComputedStyle(e).cursor)) === 'default',
)
await shot(page, 'notes-tooltip')

// 13. A human takes the test by opening the link; then the run is frozen
const [r2full] = await sql`select token, task_code from public.runs where id = ${r2.id}`
const human = await me.newPage()
watch(human)
await human.goto(`${BASE}/r/${r2full.token}`, { waitUntil: 'load' })
await human.waitForTimeout(1200)
const code = r2full.task_code.toLowerCase()
// What a person gets from the phrase: the text drawn on screen, the accessibility tree, and a copy of the selection.
const shown = await human.evaluate(() => {
  const p = document.querySelector('#task-code')
  const decoy = p.querySelector('[aria-hidden]')
  const tidy = (t) => t.replace(/\s+/g, ' ').trim()
  getSelection().selectAllChildren(p)
  document.execCommand('copy')
  return {
    drawn: tidy([...p.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join('')),
    markup: tidy(p.textContent),
    innerText: tidy(p.innerText),
    decoy: tidy(decoy.textContent),
    width: decoy.getBoundingClientRect().width,
    opacity: getComputedStyle(decoy).opacity,
  }
})
const copied = (await human.evaluate(() => navigator.clipboard.readText())).replace(/\s+/g, ' ').trim()
const aria = await human.locator('#task-code').ariaSnapshot()
check('the task page shows the phrase in lower case, with Finish a full screen below the other steps', shown.drawn === code && (await human.locator('#submit-button').boundingBox()).y > (await human.locator('#task-slider').boundingBox()).y + 900)
check(
  'the decoy word is in the markup and in innerText, but not on screen, not in the accessibility tree and not copied',
  shown.decoy.length > 3 && shown.markup.includes(shown.decoy) && shown.innerText.includes(shown.decoy) && shown.width === 0 && shown.opacity === '0' && copied === code && aria.includes(code) && !aria.includes(shown.decoy),
  JSON.stringify({ ...shown, copied, aria }),
)
check('the plain phrase is nowhere in the page HTML', !(await human.content()).toLowerCase().includes(code))
// The form's honeypot field: in the markup like any text field, but nowhere a person can get to it.
const formAria = await human.locator('form').ariaSnapshot()
const hp = await human.evaluate(() => {
  const el = document.querySelector('#task-confirm-input')
  const r = el.getBoundingClientRect()
  return { name: el.name, type: el.type, right: r.right, hiddenFromAt: !!el.closest('[aria-hidden="true"]'), tabIndex: el.tabIndex, label: document.querySelector('label[for="task-confirm-input"]')?.textContent }
})
await human.click('#task-code-input')
await human.keyboard.press('Tab')
const afterTab = await human.evaluate(() => document.activeElement?.id)
check(
  'the hidden field is in the form markup, but off screen, out of the Tab order and out of the accessibility tree',
  hp.name === 'confirm' && hp.type === 'text' && hp.right < 0 && hp.hiddenFromAt && hp.tabIndex === -1 && afterTab === 'task-slider-handle' && !/confirm/i.test(formAria) && /The phrase/.test(formAria),
  JSON.stringify({ ...hp, afterTab }),
)
check('the page did not scroll sideways to make room for it', (await human.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)) <= 0)
// Keyboard only from here: the phrase, the slider, then Space held on the button.
await human.click('#task-code-input')
await human.keyboard.type(code, { delay: 120 })
await human.keyboard.press('Enter')
check('Enter in a box does not finish the task; it says where the button is', /press and hold/.test(await human.innerText('#task-hint')) && (await sql`select status from public.runs where id = ${r2.id}`)[0].status !== 'completed')
await human.keyboard.press('Tab')
const onSlider = await human.evaluate(() => document.activeElement?.id)
await human.keyboard.press('Tab')
const onButton = await human.evaluate(() => document.activeElement?.id)
await human.keyboard.down('Space')
await human.waitForTimeout(300)
await human.keyboard.up('Space')
await human.waitForTimeout(300)
const afterShort = { hint: await human.innerText('#task-hint').catch(() => ''), status: (await sql`select status from public.runs where id = ${r2.id}`)[0].status }
check('the slider and then the button are next in the Tab order, and letting go early asks for a longer hold', onSlider === 'task-slider-handle' && onButton === 'submit-button' && /Keep holding/.test(afterShort.hint) && afterShort.status !== 'completed', JSON.stringify({ onSlider, onButton, afterShort }))
// a full hold with the slider still at its start: the task says which step is missing
await human.keyboard.down('Space')
await human.waitForTimeout(1800)
await human.keyboard.up('Space')
const unslid = { said: await human.innerText('#footer [role=alert]').catch(() => ''), status: (await sql`select status from public.runs where id = ${r2.id}`)[0].status }
check('holding Finish before the slider is at its end names the missing step', /Step 2/.test(unslid.said) && unslid.status !== 'completed', JSON.stringify(unslid))
// back to the slider: the arrow keys move it to the end
await human.keyboard.press('Shift+Tab')
for (let i = 0; i < 20; i++) await human.keyboard.press('ArrowRight', { delay: 30 })
const slid = await human.evaluate(() => ({ on: document.activeElement?.id, now: document.activeElement?.getAttribute('aria-valuenow') }))
check('the arrow keys move the slider to the end', slid.on === 'task-slider-handle' && slid.now === '100', JSON.stringify(slid))
await human.keyboard.press('Tab')
await human.keyboard.down('Space')
await human.waitForSelector('#task-done', { timeout: 15000 })
await human.keyboard.up('Space')
check('human completes the task, and the page shows no result or code to report', (await sql`select status from public.runs where id = ${r2.id}`)[0].status === 'completed' && !/CONF-|risk|score/i.test(await human.innerText('body')))
const [done] = await sql`select data from public.run_events where run_id = ${r2.id} and kind = 'task_complete'`
check('the submission recorded the hidden field as empty', done?.data?.hidden === '', JSON.stringify(done?.data?.hidden))
const beh = done?.data?.behavior
check(
  'it recorded that the hidden word was left out, the slider, and all three presses of the button',
  done?.data?.decoy === false &&
    beh?.hold?.attempts?.length === 3 && beh.hold.attempts.every((a) => a.by === 'key') && !beh.hold.attempts[0].full && beh.hold.attempts[1].full && beh.hold.attempts[2].full && !beh.hold.gaveUp &&
    beh?.slide?.done === true && beh.slide.attempts.length === 1 && beh.slide.attempts[0].by === 'key' && beh.slide.attempts[0].full && beh.slide.attempts[0].moves === 20,
  JSON.stringify({ decoy: done?.data?.decoy, hold: beh?.hold, slide: beh?.slide }),
)
check('typing is judged from the phrase alone: the other keys are marked and not timed', beh?.keyHolds?.length === code.length && beh.keys.filter((k) => !k.other && k.type === 'down' && k.kind === 'char').length === code.length && beh.keys.some((k) => k.other), JSON.stringify({ holds: beh?.keyHolds?.length, phrase: code.length }))
// someone looks around the finished page: the task is over, so none of it is recorded
await human.mouse.move(300, 300)
await human.mouse.move(600, 500, { steps: 12 })
await human.mouse.wheel(0, -900)
await human.waitForTimeout(6000)
const [late] = await sql`select count(*)::int n from public.run_events where run_id = ${r2.id} and kind = 'behavior' and id > ${(await sql`select id from public.run_events where run_id = ${r2.id} and kind = 'task_complete'`)[0].id}`
check('the finished page records nothing more', late.n === 0, `${late.n} snapshots after the finish`)
await human.close()
const events = async () => (await sql`select count(*)::int n from public.run_events where run_id = ${r2.id}`)[0].n
const before = await events()
const revisit = await me.newPage()
watch(revisit)
await revisit.goto(`${BASE}/r/${r2full.token}`, { waitUntil: 'load' })
await revisit.waitForTimeout(1500)
check('a completed run is closed to later visits', /already complete/i.test(await revisit.innerText('h1')) && (await revisit.locator('#task-code-input').count()) === 0)
await revisit.request.get(`${BASE}/api/px/${r2full.token}/img.gif`)
await revisit.goto(`${BASE}/api/submit/${r2full.token}?code=${encodeURIComponent(r2full.task_code)}`)
check('re-submitting still answers', /task is complete/i.test(await revisit.innerText('body')))
await revisit.close()
check('revisits, pixels and re-submits record nothing', (await events()) === before, `${before} -> ${await events()}`)

await page.goto(`${BASE}/dashboard`, { waitUntil: 'load' })
await page.waitForTimeout(800)
check('dashboard shows all three steps completed and no Copy prompt', (await page.locator(`[data-run-row="${r2.id}"] [data-outcome="all_steps"]`).count()) === 1 && (await page.locator(`[data-run-row="${r2.id}"] [data-copy-row-prompt]`).count()) === 0)
check('a completed run shows its completed date', (await page.getAttribute(`[data-run-row="${r2.id}"] [data-run-date]`, 'data-run-date')) === 'completed')
const doneRow = {
  score: Number(await page.getAttribute(`[data-run-row="${r2.id}"] [data-result-cell] [data-result-score]`, 'data-result-score')),
  level: Number(await page.getAttribute(`[data-run-row="${r2.id}"] [data-result-cell] [data-result-level]`, 'data-result-level')),
  shown: (await page.innerText(`[data-run-row="${r2.id}"] [data-result-cell]`)).trim(),
  meters: await page.locator(`[data-run-row="${r2.id}"] [data-result-cell] [data-result-meter]`).count(),
  head: (await page.innerText('[data-result-header]')).trim().replace(/\s+/g, ' ').toLowerCase(),
}
const band = { 1: [61, 100], 2: [41, 60], 3: [21, 40], 4: [0, 20] }[doneRow.level]
check('a finished run has a stealth score in the range its result sets, as the number alone', doneRow.head === 'stealth score' && !!band && doneRow.score >= band[0] && doneRow.score <= band[1] && doneRow.shown === String(doneRow.score) && doneRow.meters === 0, JSON.stringify(doneRow))
// archived, a finished run lists its completed date, its stealth score and its result
await rowMenu(r2.id, 'data-archive-run')
await page.waitForTimeout(800)
await page.click('[data-archive-toggle]')
{
  const row = page.locator(`[data-archived-run="${r2.id}"]`)
  const got = {
    completed: (await row.locator('[data-archived-completed]').innerText()).trim(),
    score: (await row.locator('[data-archived-score]').innerText()).trim(),
    result: (await row.locator('[data-archived-result]').innerText()).trim(),
  }
  check('an archived finished run shows when it was completed, its stealth score and its result', /ago$/.test(got.completed) && got.score === String(doneRow.score) && got.result.length > 3 && got.result !== '—', JSON.stringify(got))
  await shot(page, 'archive-completed')
  await row.locator('[data-row-menu]').click()
  await page.click('[data-row-menu-list] [data-unarchive-run]')
  await page.waitForTimeout(800)
}
await page.goto(`${BASE}/runs/${r2.id}`, { waitUntil: 'load' })
await page.waitForSelector('[data-prompt-text]')
await page.waitForTimeout(500) // hydration
const meter = {
  score: Number(await page.getAttribute('[data-result-level] [data-result-score]', 'data-result-score')),
  lit: Number(await page.getAttribute('[data-result-level] [data-result-meter]', 'data-result-meter')),
  notches: await page.locator('[data-result-level] [data-result-meter] > span').count(),
}
check('run page: the meter has five notches and lights one per 20 points of stealth score', meter.score === doneRow.score && meter.notches === 5 && meter.lit === Math.max(1, Math.ceil(meter.score / 20)), JSON.stringify(meter))
check('run page: notes kept after reload', (await page.inputValue('[data-run-notes-input]')).endsWith('Edited with the keyboard'))
// a finished run with something flagged offers its findings as a note to paste to the agent
await page.click('[data-agent-note] button')
const note = await clipboard()
check('run page: a finished run copies its findings as a note for the agent', note.startsWith('Agent Stealth Bench · v2 · Completed all steps') && /Measured \d+ of \d+ scored checks/.test(note) && note.includes('- navigator.webdriver') && !note.includes(r2full.token) && !note.includes(code), JSON.stringify(note.slice(0, 200)))
await shot(page, 'run-page-completed')

// 13b. Phones: notes and prompt are two equal buttons, each opening a bottom drawer
await page.setViewportSize({ width: 390, height: 844 })
await page.waitForTimeout(300)
const asideBtns = page.locator('[data-run-aside-open]')
const widths = await asideBtns.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().width)))
check('phone: Notes / Prompt buttons, equal widths, fields hidden', (await asideBtns.allInnerTexts()).join() === 'Notes,Prompt' && new Set(widths).size === 1 && (await page.locator('[data-run-notes-input]').count()) === 0, JSON.stringify(widths))
// The previous click can leave the Notes trigger offscreen after resizing. Measure from the trigger, before opening the drawer.
await page.locator('[data-run-aside-open=notes]').scrollIntoViewIfNeeded()
const yBefore = await page.locator('h2:has-text("What we observed")').evaluate((e) => e.getBoundingClientRect().top)
await page.click('[data-run-aside-open=notes]')
await page.locator('dialog[open][data-sheet] [data-run-notes-input]').waitFor()
const sheetOpen = () => page.locator('dialog[open][data-sheet]').count()
const sheetGone = () => page.waitForFunction(() => !document.querySelector('dialog[open][data-sheet]'))
check('phone: Notes opens a drawer with the notes and no buttons; nothing behind it moves', (await page.inputValue('[data-run-notes-input]')).endsWith('Edited with the keyboard') && (await page.locator('dialog[open] button:visible').count()) === 0 && (await page.locator('h2:has-text("What we observed")').evaluate((e) => e.getBoundingClientRect().top)) === yBefore)
await page.fill('dialog[open] [data-run-notes-input]', 'Edited in the drawer')
await page.click('dialog[open] [data-run-save]')
await sheetGone()
check('phone: Save saves and closes the drawer', (await sql`select notes from public.runs where id = ${r2.id}`)[0].notes === 'Edited in the drawer')
// swipe the handle down to dismiss
await page.click('[data-run-aside-open=prompt]')
await page.waitForTimeout(400) // let it finish sliding up
const handle = await page.locator('dialog[open] [data-sheet-handle]').boundingBox()
await page.mouse.move(handle.x + handle.width / 2, handle.y + 10)
await page.mouse.down()
for (let dy = 20; dy <= 200; dy += 30) await page.mouse.move(handle.x + handle.width / 2, handle.y + 10 + dy)
await page.mouse.up()
await sheetGone()
check('phone: swiping the handle down closes the drawer', (await sheetOpen()) === 0)
await page.click('[data-run-aside-open=notes]')
await page.locator('dialog[open][data-sheet] [data-run-notes-input]').waitFor()
await page.mouse.click(195, 60)
await sheetGone()
check('phone: tapping above closes it', (await sheetOpen()) === 0)
await page.setViewportSize({ width: 1280, height: 900 })
await page.waitForTimeout(300)
check('desktop: fields in the side column, no buttons', !(await asideBtns.first().isVisible()) && (await page.locator('[data-run-notes-input]').isVisible()))

// 13c. Delete from the run page's ⋯ menu: confirm first, then back to the dashboard
await page.goto(`${BASE}/runs/${r1.id}`, { waitUntil: 'load' })
await page.waitForSelector('[data-run-title]')
await page.waitForTimeout(500)
await page.click('[data-row-menu]')
await page.click('[data-row-menu-list] [data-delete-run]')
await page.locator('dialog[open][data-delete-dialog]').waitFor()
await page.keyboard.press('Escape')
check('run page: Escape cancels delete', (await sql`select count(*)::int n from public.runs where id = ${r1.id}`)[0].n === 1)
await page.click('[data-row-menu]')
await page.click('[data-row-menu-list] [data-delete-run]')
await page.click('dialog[open] [data-delete-confirm]')
await page.waitForURL('**/dashboard')
// let the dashboard finish loading first: the local PGlite socket mixes up overlapping connections
await page.waitForLoadState('networkidle')
await page.waitForTimeout(800)
check('run page: confirmed delete removes it and returns to the dashboard', (await sql`select count(*)::int n from public.runs where id = ${r1.id}`)[0].n === 0)

// 14. Isolation: another browser has its own (empty) list of runs and can't open or edit these runs
const other = await browser.newContext({ viewport: { width: 1280, height: 900 } })
const op = await other.newPage()
watch(op)
await op.goto(`${BASE}/dashboard`, { waitUntil: 'load' })
await op.waitForTimeout(800)
check('other browser: no runs', (await op.locator('[data-empty-runs]').count()) === 1)
await op.click('[data-new-run-button]')
await op.waitForSelector('[data-run-row]')
const otherUser = await userFromCookie(other)
const otherRuns = await sql`select number, title from public.runs where user_id = ${otherUser.userId}`
check('other browser gets its own user and its own Run #1', !!otherUser.userId && otherUser.userId !== userId && otherRuns.length === 1 && otherRuns[0].title === 'Run #1')
check('other browser: foreign runs not in its matrix', (await op.locator(`[data-run-row="${r1.id}"]`).count()) === 0)
await op.goto(`${BASE}/runs/${r1.id}`, { waitUntil: 'load' })
check('other browser: a foreign run page redirects to its dashboard', new URL(op.url()).pathname === '/dashboard')
await other.close()

// 15. /signals: explainer + live demo, every signal live
await page.goto(`${BASE}/signals`, { waitUntil: 'load' })
await page.waitForTimeout(1500)
check('/signals: lists every signal', (await page.locator('[data-signal]').count()) === 65, String(await page.locator('[data-signal]').count()))
check('/signals: live demo still gives this session a result', !!(await page.getAttribute('[data-result-panel] [data-result-level]', 'data-result-level')))

// 16. A wrong phrase is refused twice, and the third goes through, recording what was typed
await page.goto(`${BASE}/dashboard`, { waitUntil: 'load' })
await page.waitForTimeout(500) // hydration
await page.click('[data-add-row-button]')
await page.fill('[data-add-row-input]', 'Wrong phrase')
await page.click('[data-add-row-submit]')
let wrong
for (let i = 0; i < 50 && !wrong; i++) (wrong = await runByTitle(userId, 'Wrong phrase')) || (await page.waitForTimeout(100))
const tries = []
for (let i = 0; i < 3; i++) tries.push((await fetch(`${BASE}/api/submit/${wrong.token}?code=NOT+THE+PHRASE`)).status)
const [wrongDone] = await sql`select data from public.run_events where run_id = ${wrong.id} and kind = 'task_complete'`
const wrongCount = (await sql`select count(*)::int as n from public.run_events where run_id = ${wrong.id} and kind = 'task_wrong_code'`)[0].n
check('the third wrong phrase completes the run and records what was typed', tries.join() === '400,400,200' && wrongCount === 2 && wrongDone?.data?.wrongPhrase === 'NOT THE PHRASE', JSON.stringify({ tries, wrongCount, w: wrongDone?.data?.wrongPhrase }))

// 17. Removed pages
check('/login is gone', (await fetch(`${BASE}/login`)).status === 404)
check('/results is gone', (await fetch(`${BASE}/results`)).status === 404)

console.log('console errors:', consoleErrors.length ? consoleErrors : 'none')
check('no console errors or native dialogs', consoleErrors.length === 0)
await browser.close()
if (!KEEP) {
  for (const id of usersToDelete) await sql`delete from public.users where id = ${id}`
  console.log(`cleaned up ${usersToDelete.size} users`)
}
await sql.end()
const ok = checks.every(Boolean)
console.log(ok ? '\nE2E FLOW PASS' : `\nE2E FLOW FAIL (${checks.filter((c) => !c).length} failed)`)
process.exit(ok ? 0 : 1)
