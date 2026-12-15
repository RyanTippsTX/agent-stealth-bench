/**
 * End-to-end check of the no-login test flow, driven through the real UI:
 * Test my AI from the home page (no account), prompt + copy + live status, optional labels with
 * autosave, Run again / Duplicate & edit, Test myself, clipboard failure, no visit / partial visit,
 * then creating an account (tests move to it), signing out (bench empty) and back in (tests back).
 *
 *   node --env-file=.env scripts/e2e-flow.mjs [baseUrl]
 *
 * Reads the database directly (DATABASE_URL, the same one the app server uses) to verify what was
 * stored. Signs up one throwaway e2e-<ts>@example.invalid account (needs email confirmation OFF).
 * Deletes the owners it created at the end (pass --keep to keep them). E2E_SCREENSHOT_DIR for screenshots.
 */
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import postgres from 'postgres'
import { chromium } from 'playwright'

const BASE = (process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:3000').replace(/\/$/, '')
const KEEP = process.argv.includes('--keep')
const SHOTS = process.env.E2E_SCREENSHOT_DIR
if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL missing (use --env-file=.env)')
const sql = postgres(process.env.DATABASE_URL, { prepare: false, max: 1 })

const checks = []
const check = (name, ok, detail = '') => {
  checks.push(ok)
  console.log(ok ? '  ok  ' : '  FAIL', name, detail)
}
const ownersToDelete = new Set()
const isLocal = /localhost|127\.0\.0\.1/.test(BASE)
const ipHdr = isLocal ? ['-H', 'x-forwarded-for: 3.5.140.2'] : []
const curl = (...args) => execFileSync('curl', ['-s', ...ipHdr, ...args], { encoding: 'utf8' })
const shot = async (p, name) => SHOTS && p.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true })
const expectedPrompt = (url) =>
  `Please visit ${url} and complete the interactive task described on the page. Let me know when you've finished or if you're unable to complete it.`

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const me = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'], viewport: { width: 1280, height: 900 } })
const page = await me.newPage()
const consoleErrors = []
page.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()))
page.on('pageerror', (e) => consoleErrors.push(String(e)))

async function ownerFromCookie() {
  const c = (await me.cookies(BASE)).find((c) => c.name === 'asb_owner')
  if (!c) return { cookie: null, ownerId: null }
  const [row] = await sql`select owner_id from public.owner_credentials where kind = 'browser' and key = ${createHash('sha256').update(c.value).digest('hex')}`
  return { cookie: c, ownerId: row?.owner_id ?? null }
}
const counts = async (ownerId) => {
  const [r] = await sql`select (select count(*)::int from public.subjects where owner_id = ${ownerId}) as subjects,
    (select count(*)::int from public.runs r join public.subjects s on s.id = r.subject_id where s.owner_id = ${ownerId}) as runs`
  return r
}
const runIdFromUrl = () => page.url().match(/\/runs\/([0-9a-f-]{36})/)?.[1]
async function waitForRunPage() {
  await page.waitForURL(/\/runs\/[0-9a-f-]{36}/, { timeout: 20000 })
  await page.waitForSelector('[data-what-you-told-us]')
  await page.waitForTimeout(800) // hydration
  return runIdFromUrl()
}
async function agentVisit(token) {
  const agent = await browser.newPage()
  await agent.goto(`${BASE}/r/${token}`, { waitUntil: 'load' })
  await agent.waitForTimeout(1200)
  await agent.fill('#task-code-input', (await agent.textContent('#task-code')).trim())
  await agent.click('#submit-button')
  await agent.waitForSelector('#confirmation-code', { timeout: 15000 })
  await agent.close()
}
const signals = () => page.$$eval('[data-signal]', (els) => Object.fromEntries(els.map((e) => [e.dataset.signal, e.dataset.status])))

// ---------------------------------------------------------------------------------------------
console.log('Home, signed out')
await page.goto(`${BASE}/`, { waitUntil: 'load' })
await page.waitForTimeout(1000)
check('primary CTA is Test my AI', (await page.textContent('[data-cta=test-my-ai]'))?.trim() === 'Test my AI')
check('secondary CTA Test myself goes to /signals', (await page.getAttribute('[data-cta=test-myself]', 'href')) === '/signals')
check('explains the comparison', (await page.textContent('body')).includes('You and your AI do the same task, so you can compare what the website observes.'))
check('header offers Sign in and Your bench', (await page.locator('header >> text=Sign in').count()) > 0 && (await page.locator('header >> text=Your bench').count()) > 0)
check('no owner before anything is started', (await ownerFromCookie()).cookie === null)

// double-click must not create two tests
await page.dblclick('[data-cta=test-my-ai]')
const run1 = await waitForRunPage()
const { cookie, ownerId } = await ownerFromCookie()
ownersToDelete.add(ownerId)
check('browser owner cookie is httpOnly', !!cookie?.httpOnly, cookie ? `sameSite=${cookie.sameSite}` : 'no cookie')
check('double-click created exactly one test and one run', JSON.stringify(await counts(ownerId)) === '{"subjects":1,"runs":1}', JSON.stringify(await counts(ownerId)))
check('shows "Your test is ready"', (await page.textContent('[data-prompt-card] h2'))?.trim() === 'Your test is ready')
const [r1] = await sql`select token, prompt, prompt_template from public.runs where id = ${run1}`
const prompt1 = await page.inputValue('[data-prompt-text]')
check('prompt is the template with only the run URL', prompt1 === expectedPrompt(`${BASE}/r/${r1.token}`))
check('prompt and template version are saved with the run', r1.prompt === prompt1 && r1.prompt_template === 'v2-visit')
await page.click('[data-copy-prompt]')
await page.waitForSelector('[data-copy-prompt]:has-text("Copied")', { timeout: 3000 }).catch(() => {})
check('Copy prompt says Copied', (await page.textContent('[data-copy-prompt]'))?.includes('Copied'))
check('clipboard holds the prompt', (await page.evaluate(() => navigator.clipboard.readText())) === prompt1)
check('waiting for a visit', (await page.getAttribute('[data-visit-status]', 'data-visit-status')) === 'waiting')
await page.reload({ waitUntil: 'load' })
await page.waitForTimeout(800)
check('copying and refreshing created no runs', JSON.stringify(await counts(ownerId)) === '{"subjects":1,"runs":1}')
check('labels are shown below the prompt right away', (await page.locator('[data-setup-labels]').count()) === 1)
check('method field is collapsed by default', (await page.locator('[data-method-details]').getAttribute('open')) === null)
await shot(page, '1-test-ready')

console.log('Labels while waiting')
await page.fill('[data-label-product]', 'ChatGPT')
await page.waitForSelector('[data-save-state=saved]', { timeout: 8000 }).catch(() => {})
check('product label autosaves', (await page.getAttribute('[data-save-state]', 'data-save-state')) === 'saved')
await page.click('[data-method-details] summary')
await page.fill('[data-label-method]', 'Browser extension')
check('choosing a method asks to set it up first', (await page.locator('[data-method-setup-hint]').count()) === 1)
await page.waitForSelector('[data-save-state=saved]', { timeout: 8000 }).catch(() => {})
// type without saving, then let the agent visit while the page live-updates
await page.click('[data-label-product]')
await page.keyboard.press('End')
await page.keyboard.type(' Plus', { delay: 20 })
await agentVisit(r1.token)
await page.waitForSelector('[data-visit-status=completed]', { timeout: 20000 }).catch(() => {})
const [{ n: badJson }] = await sql`select count(*)::int as n from public.run_events where run_id = ${run1} and jsonb_typeof(data) <> 'object'`
check('events are stored as JSON objects', badJson === 0, `${badJson} non-object`)
check('status updates on its own when the agent finishes', (await page.getAttribute('[data-visit-status]', 'data-visit-status')) === 'completed')
const typed = await page.inputValue('[data-label-product]')
check('typing survives live updates', typed === 'ChatGPT Plus', typed)
await page.locator('[data-label-product]').blur()
await page.waitForSelector('[data-save-state=saved]', { timeout: 8000 }).catch(() => {})
await page.reload({ waitUntil: 'load' })
await page.waitForTimeout(800)
check('labels persist after refresh', (await page.inputValue('[data-label-product]')) === 'ChatGPT Plus' && (await page.inputValue('[data-label-method]')) === 'Browser extension')
check('prompt stays available after the visit', (await page.inputValue('[data-prompt-text]')) === prompt1)
const before = await signals()
const risk = await page.textContent('main')
check('observed results are shown', Object.keys(before).length > 30 && Object.values(before).some((s) => s !== 'na'), `${Object.keys(before).length} signals, ${Object.values(before).filter((s) => s !== 'na').length} observed`)
await shot(page, '2-completed')

// changing labels after the run leaves URL, prompt, evidence and assessment alone
await page.fill('[data-label-method]', '')
await page.locator('[data-label-method]').blur()
await page.waitForSelector('[data-save-state=saved]', { timeout: 8000 }).catch(() => {})
await page.reload({ waitUntil: 'load' })
await page.waitForTimeout(800)
const [sub1] = await sql`select s.id, s.agent, s.tool from public.subjects s join public.runs r on r.subject_id = s.id where r.id = ${run1}`
check('a blank method is stored as unspecified (null)', sub1.tool === null)
check('what-you-told-us shows Unspecified', (await page.textContent('[data-what-you-told-us]')).includes('Unspecified'))
await page.click('[data-method-details] summary').catch(() => {})
await page.fill('[data-label-method]', 'Default / Let the AI decide')
await page.locator('[data-label-method]').blur()
await page.waitForSelector('[data-save-state=saved]', { timeout: 8000 }).catch(() => {})
const [sub1b] = await sql`select tool from public.subjects where id = ${sub1.id}`
check('an explicit default is stored, distinct from blank', sub1b.tool === 'Default / Let the AI decide')
check('explicit default shows no setup hint', (await page.locator('[data-method-setup-hint]').count()) === 0)
await page.reload({ waitUntil: 'load' })
await page.waitForTimeout(800)
const [r1after] = await sql`select token, prompt from public.runs where id = ${run1}`
check('label edits leave the run URL and saved prompt unchanged', r1after.token === r1.token && r1after.prompt === r1.prompt)
check('label edits leave every signal result unchanged', JSON.stringify(await signals()) === JSON.stringify(before))
check('label edits leave the assessment unchanged', (await page.textContent('main')).includes(risk.match(/Bot risk score\s*\S+/)?.[0] ?? '§'))

// ---------------------------------------------------------------------------------------------
console.log('Dashboard')
await page.goto(`${BASE}/dashboard`, { waitUntil: 'load' })
await page.waitForTimeout(800)
check('row titled by product, numbered underneath', (await page.textContent('[data-row-title]'))?.trim() === 'ChatGPT Plus' && (await page.textContent('[data-row-subtitle]'))?.includes('AI test #1'))
check('says tests are saved in this browser', (await page.locator('[data-guest-hint]').count()) === 1)
await page.click('[data-new-test-button]')
check('+ New test asks who is taking the test', (await page.textContent('[data-new-test] h2'))?.trim() === "Who's taking the test?")
check('opening the chooser created nothing', JSON.stringify(await counts(ownerId)) === '{"subjects":1,"runs":1}')
// keyboard: focus and press Enter
await page.focus('[data-start-path=ai]')
await page.keyboard.press('Enter')
const run2 = await waitForRunPage()
check('a second unnamed test is "AI test #2"', (await page.textContent('[data-setup-title]'))?.trim() === 'AI test #2')
const [r2] = await sql`select token from public.runs where id = ${run2}`
check('two deliberate tests get distinct URLs', r2.token !== r1.token)

await page.goto(`${BASE}/dashboard`, { waitUntil: 'load' })
await page.waitForTimeout(800)
const titles = await page.$$eval('[data-row-title]', (els) => els.map((e) => e.textContent.trim()))
check('unnamed and named tests are distinguishable rows', JSON.stringify(titles) === JSON.stringify(['ChatGPT Plus', 'AI test #2']), JSON.stringify(titles))
await page.locator('[data-subject-row]').first().locator('[data-run-again]').click()
const run3 = await waitForRunPage()
check('Run again opens a fresh run of the same setup', run3 !== run1 && (await page.locator('[data-run-history] a').count()) === 2)
check('Run again keeps the labels', (await page.textContent('[data-setup-title]'))?.trim() === 'ChatGPT Plus')
const [r3] = await sql`select token, subject_id from public.runs where id = ${run3}`
check('Run again appends to the same setup with a new URL', r3.subject_id === sub1.id && r3.token !== r1.token)

await page.goto(`${BASE}/dashboard`, { waitUntil: 'load' })
await page.waitForTimeout(800)
await page.locator('[data-subject-row]').first().locator('[data-duplicate]').click()
await page.waitForSelector('[data-duplicate-draft]')
check('Duplicate & edit copies the labels into a draft', (await page.inputValue('[data-duplicate-draft] [data-label-product]')) === 'ChatGPT Plus')
await page.fill('[data-duplicate-draft] [data-label-product]', 'ChatGPT (work mode)')
await page.click('[data-start-duplicate]')
const run4 = await waitForRunPage()
check('the duplicate starts as its own setup', (await page.textContent('[data-setup-title]'))?.trim() === 'ChatGPT (work mode)')
const [sub1c] = await sql`select agent from public.subjects where id = ${sub1.id}`
check('the original setup is untouched', sub1c.agent === 'ChatGPT Plus')
check('complementary action offered', (await page.textContent('[data-complement]'))?.trim() === 'Compare with myself')

// ---------------------------------------------------------------------------------------------
console.log('Test myself')
await page.click('[data-complement]')
await page.waitForURL(/\/r\/[0-9a-f]{36}\?back=/, { timeout: 20000 })
await page.waitForTimeout(1200)
check('opens the same task directly, with a way back', (await page.locator('#self-test-bar').count()) === 1 && (await page.locator('#task-code').count()) === 1)
const code = (await page.textContent('#task-code')).trim()
await page.click('#task-code-input')
await page.keyboard.type(code, { delay: 60 })
await page.click('#submit-button')
await page.waitForSelector('#confirmation-code', { timeout: 15000 })
await page.click('#self-test-bar a')
const run5 = await waitForRunPage()
check('self test is labelled Myself', (await page.textContent('[data-setup-title]'))?.trim() === 'Myself')
await page.waitForSelector('[data-visit-status=completed]', { timeout: 15000 }).catch(() => {})
check('self test results are recorded', (await page.getAttribute('[data-visit-status]', 'data-visit-status')) === 'completed')
check('offers Test my AI as the complement', (await page.textContent('[data-complement]'))?.trim() === 'Test my AI')
await page.fill('[data-label-name]', 'Me on my laptop')
await page.locator('[data-label-name]').blur()
await page.waitForSelector('[data-save-state=saved]', { timeout: 8000 }).catch(() => {})
await page.reload({ waitUntil: 'load' })
await page.waitForTimeout(800)
check('self test can be renamed', (await page.textContent('[data-setup-title]'))?.trim() === 'Me on my laptop')
await shot(page, '3-myself')

// ---------------------------------------------------------------------------------------------
console.log('Feedback for clipboard failure, no visit and partial visit')
const noClip = await browser.newContext()
await noClip.addCookies([{ name: 'asb_owner', value: cookie.value, url: BASE, httpOnly: true }])
await noClip.addInitScript(() => {
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('denied')) } })
  document.execCommand = () => false
})
const p2 = await noClip.newPage()
await p2.goto(`${BASE}/runs/${run2}`, { waitUntil: 'load' })
await p2.waitForTimeout(1000)
await p2.click('[data-copy-prompt]')
await p2.waitForSelector('[data-copy-failed]', { timeout: 3000 }).catch(() => {})
const sel = await p2.evaluate(() => {
  const t = document.querySelector('[data-prompt-text]')
  return t.value.slice(t.selectionStart, t.selectionEnd)
})
check('clipboard failure is reported, not "Copied"', (await p2.locator('[data-copy-failed]').count()) === 1 && !(await p2.textContent('[data-copy-prompt]')).includes('Copied'))
check('the prompt is selected for copying by hand', sel === (await p2.inputValue('[data-prompt-text]')))
await noClip.close()

// a run nobody visited for 2 hours, and one an agent abandoned after fetching the page
const [old] = await sql`insert into public.runs (subject_id, created_at) values (${sub1.id}, now() - interval '2 hours') returning id, token`
await page.goto(`${BASE}/runs/${old.id}`, { waitUntil: 'load' })
await page.waitForTimeout(800)
check('no visit after the waiting window says "No visit recorded"', (await page.getAttribute('[data-visit-status]', 'data-visit-status')) === 'no_visit' && (await page.textContent('[data-visit-status]')).includes('No visit recorded'))
const [partial] = await sql`insert into public.runs (subject_id) values (${sub1.id}) returning id, token`
curl('-o', '/dev/null', '-A', 'Mozilla/5.0 (compatible; ChatGPT-User/1.0)', `${BASE}/r/${partial.token}`)
await sql`update public.run_events set created_at = now() - interval '10 minutes' where run_id = ${partial.id}`
await page.goto(`${BASE}/runs/${partial.id}`, { waitUntil: 'load' })
await page.waitForTimeout(800)
const partialState = await page.getAttribute('[data-visit-status]', 'data-visit-status')
const partialReached = await page.textContent('[data-run-reached]')
check('a partial visit keeps its findings and says it stopped', partialState === 'not_completed' && partialReached.includes('Page fetched'), `${partialState} / ${partialReached}`)

// ---------------------------------------------------------------------------------------------
console.log('Optional account')
const [{ n: before_ }] = await sql`select count(*)::int as n from public.subjects where owner_id = ${ownerId}`
const email = `e2e-${Date.now()}@example.invalid`
const password = `e2e-${Math.random().toString(36).slice(2)}A1!`
await page.goto(`${BASE}/login`, { waitUntil: 'load' })
await page.waitForTimeout(1000)
await page.click('button:has-text("Create account")')
await page.fill('#email', email)
await page.fill('#password', password)
await page.click('button[type=submit]')
await page.waitForURL(/\/dashboard/, { timeout: 20000 }).catch(async (e) => {
  console.error('sign-up failed; page says:', (await page.textContent('body')).slice(0, 400))
  throw e
})
await page.waitForTimeout(800)
check(`banner says ${before_} tests moved`, (await page.textContent('main')).includes(`Moved ${before_} tests from this browser into your account.`))
check('browser secret is gone after login', (await ownerFromCookie()).cookie === null)
const creds = await sql`select kind, key from public.owner_credentials where owner_id = ${ownerId} order by kind`
check('the account now reaches the same owner; no browser credential left', creds.length === 1 && creds[0].kind === 'auth' && creds[0].key.startsWith('supabase:'), JSON.stringify(creds.map((c) => c.kind)))
check('all tests are on the bench while signed in', (await page.locator('[data-subject-row]').count()) === before_)

await page.click('header button:has-text("Sign out")')
await page.waitForURL(`${BASE}/`, { timeout: 15000 })
await page.goto(`${BASE}/dashboard`, { waitUntil: 'load' })
await page.waitForTimeout(800)
check('after sign out the bench is empty', (await page.locator('[data-subject-row]').count()) === 0 && (await page.locator('[data-new-test]').count()) === 1)
check('and nothing is stored in this browser', (await ownerFromCookie()).cookie === null)

// signed out again: one more test, then sign in to the same account -> it merges in
await page.click('[data-start-path=ai]')
await waitForRunPage()
const { ownerId: owner2 } = await ownerFromCookie()
ownersToDelete.add(owner2)
await page.goto(`${BASE}/login`, { waitUntil: 'load' })
await page.waitForTimeout(1000)
await page.fill('#email', email)
await page.fill('#password', password)
await page.click('button[type=submit]')
await page.waitForURL(/\/dashboard/, { timeout: 20000 })
await page.waitForTimeout(800)
check('signing in brings the account tests back and merges the new one', (await page.locator('[data-subject-row]').count()) === before_ + 1)
const [{ n: gone }] = await sql`select count(*)::int as n from public.owners where id = ${owner2}`
check('the merged browser owner is removed', gone === 0)
await shot(page, '4-signed-in')

// home page Test myself -> /signals, which offers Test my AI
await page.goto(`${BASE}/signals`, { waitUntil: 'load' })
check('signals page offers Test my AI', (await page.locator('[data-cta=test-my-ai]').count()) === 1)

const relevantErrors = consoleErrors.filter((e) => !/Failed to load resource/.test(e))
check('no console errors', relevantErrors.length === 0, relevantErrors.slice(0, 3).join(' | '))
await browser.close()

if (!KEEP) {
  for (const id of ownersToDelete) if (id) await sql`delete from public.owners where id = ${id}`
  console.log('cleaned up test owners and their tests (the throwaway Supabase account remains)')
}
await sql.end()
const ok = checks.every(Boolean)
console.log(ok ? '\nE2E PASS' : `\nE2E FAIL (${checks.filter((c) => !c).length} of ${checks.length} checks failed)`)
process.exit(ok ? 0 : 1)
