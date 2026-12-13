/**
 * End-to-end check of the product-first flow, driven through the real UI:
 * pick a product, get the two-part prompt (page fetch, best browser), visit each part the way such
 * a tool would, read the product report (comparison, asked-vs-observed check, tool name, skill).
 *
 *   node --env-file=.env scripts/e2e-product.mjs [baseUrl]
 *
 * Always signs up a throwaway e2e-<ts>@example.invalid user (needs email confirmation OFF) and
 * deletes that user's subjects at the end (pass --keep to keep them). Set E2E_SCREENSHOT_DIR for screenshots.
 */
import { execFileSync } from 'node:child_process'
import { createClient } from '@supabase/supabase-js'
import { chromium } from 'playwright'

const BASE = (process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:3000').replace(/\/$/, '')
const KEEP = process.argv.includes('--keep')
const SHOTS = process.env.E2E_SCREENSHOT_DIR
const url = process.env.VITE_SUPABASE_URL
const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY
if (!url || !key) throw new Error('VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY missing (use --env-file=.env)')

const sb = createClient(url, key, { auth: { persistSession: false } })
const email = `e2e-${Date.now()}@example.invalid`
const password = `e2e-${Math.random().toString(36).slice(2)}A1!`
{
  const { data, error } = await sb.auth.signUp({ email, password })
  if (error) throw error
  if (!data.session) throw new Error('Sign-up returned no session: email confirmation is ON.')
}
console.log('signed in as', email)

const checks = []
const check = (name, ok, detail = '') => {
  checks.push(ok)
  console.log(ok ? '  ok  ' : '  FAIL', name, detail)
}
// Locally there is no real client IP; pretend to be an AWS address so IP reputation has something to say.
const isLocal = /localhost|127\.0\.0\.1/.test(BASE)
const ipHdr = isLocal ? ['-H', 'x-forwarded-for: 3.5.140.2'] : []
const curl = (...args) => execFileSync('curl', ['-s', ...ipHdr, ...args], { encoding: 'utf8' })

const browser = await chromium.launch({ channel: 'chrome', headless: true })
const ui = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage()
const consoleErrors = []
ui.on('console', (m) => m.type() === 'error' && consoleErrors.push(m.text()))
ui.on('pageerror', (e) => consoleErrors.push(String(e)))
const shot = async (name) => SHOTS && (await ui.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true }))

try {
  await ui.goto(`${BASE}/login`, { waitUntil: 'load' })
  await ui.waitForTimeout(1500) // let React hydrate so the form submits via the server fn
  await ui.fill('#email', email)
  await ui.fill('#password', password)
  await ui.click('button[type=submit]')
  await ui.waitForURL(/\/dashboard/, { timeout: 20000 })
  await ui.waitForTimeout(1000)

  /** Picks a product, creates the test and returns the prompt shown. */
  async function createTest(product) {
    await ui.selectOption('#product', product)
    if (product === 'ChatGPT') await shot('1-pick-product')
    await ui.click('[data-test-product] button[type=submit]')
    await ui.locator('[data-ready-to-run] h2', { hasText: new RegExp(`^${product}$`) }).waitFor({ timeout: 20000 })
    await ui.waitForTimeout(500)
    return ui.textContent('[data-ready-to-run] [data-run-prompt] pre')
  }
  const urlsIn = (text) => [...text.matchAll(/https?:\/\/\S+\/r\/[0-9a-f]{36}(\?part=\d+)?/g)].map((m) => m[0])
  const FETCHER_UA = 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; ChatGPT-User/1.0; +https://openai.com/bot'
  /** Completes a run the way an automated browser would. */
  async function browse(runPageUrl) {
    const bot = await (await browser.newContext()).newPage()
    await bot.goto(runPageUrl, { waitUntil: 'load' })
    await bot.waitForTimeout(1500)
    await bot.fill('#task-code-input', await bot.getAttribute('#task-code', 'data-task-code'))
    await bot.click('#submit-button')
    await bot.waitForSelector('#confirmation-code')
    await bot.evaluate(() => document.querySelector('#footer').scrollIntoView())
    await bot.waitForTimeout(1500)
    await bot.context().close()
  }
  const openReport = async (product) => {
    await ui.goto(`${BASE}/products/${encodeURIComponent(product)}`, { waitUntil: 'load' })
    await ui.waitForSelector('[data-product-report]')
    await ui.waitForTimeout(1000)
  }
  const columns = () => ui.locator('[data-tool-column]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-tool-column')} = ${e.getAttribute('data-observed')}`))

  // 1. The main flow: pick a product, get one single-part prompt for its best web tool
  console.log('\nChatGPT')
  check('the form offers only the product by default', !(await ui.locator('[data-fetch-option]').isVisible()))
  const prompt = await createTest('ChatGPT')
  const urls = urlsIn(prompt)
  check('one URL, no parts', urls.length === 1 && !prompt.includes('?part=') && !prompt.includes('Part 1'))
  check('asks for the most capable web tool, names none', prompt.includes('the most capable web tool you have') && !/Agent mode|Atlas/.test(prompt))
  check('tells the agent not to substitute', prompt.includes('Do not substitute a different kind of tool'))
  await shot('2-prompt')
  await browse(urls[0])

  await ui.reload({ waitUntil: 'load' })
  await ui.waitForSelector('[data-matrix] [data-subject-row]')
  const rowText = await ui.locator('[data-matrix] [data-subject-row]').first().locator('td').first().textContent()
  check('one matrix row, titled by product and labelled by what showed up', (await ui.locator('[data-matrix] [data-subject-row]').count()) === 1 && rowText.startsWith('ChatGPT') && rowText.includes('Automated browser on your machine'))
  await shot('3-dashboard')

  // 2. The report for that product
  console.log('\nChatGPT report')
  await ui.click('[data-report-link]')
  await ui.waitForSelector('[data-product-report]')
  await ui.waitForTimeout(1000)
  let cols = await columns()
  check('report shows the one test', cols.join(' | ') === 'ChatGPT = automated_browser', `(${cols.join(' | ')})`)
  check('nothing flagged as substituted', (await ui.locator('[data-mismatch=true]').count()) === 0)
  // the owner records the tool name the agent reported
  await ui.locator('[data-tool-name] input').fill('Built-in browser')
  await ui.click('[data-tool-name] button')
  await ui.waitForTimeout(2500)
  const rec = await ui.textContent('[data-recommendation]')
  check('reported tool name is used in the verdict', rec.includes('ChatGPT (Built-in browser)'), `"${(await ui.textContent('[data-recommendation] h2')).trim()}"`)
  const skill = await ui.textContent('[data-skill-text]')
  check('skill covers the test', skill.includes('### ChatGPT (Built-in browser):'))
  check('skill separates fixable tells from built-in ones', skill.includes('You can change these by acting differently') && skill.includes('Built into the tool'))
  check('skill is wrapped in a save-this prompt', skill.startsWith('Please save the playbook below as a reusable skill called "web-access-chatgpt"'))
  await shot('4-report')
  if (SHOTS) (await import('node:fs')).writeFileSync(`${SHOTS}/skill-prompt.txt`, skill)

  // 3. Optional extras: the page fetch, and the same product under another setup
  console.log('\nOptional: page fetch, and a second setup where the agent falls back to a fetch')
  await ui.click('[data-add-fetch]')
  await ui.waitForSelector('[data-run-prompt] pre', { timeout: 20000 })
  const fetchPrompt = await ui.textContent('[data-run-prompt] pre')
  check('page fetch is its own single-part prompt', urlsIn(fetchPrompt).length === 1 && fetchPrompt.includes('This test is for a plain page fetch.'))
  const html = curl('-A', FETCHER_UA, urlsIn(fetchPrompt)[0])
  const link = html.match(/id="fallback-link" href="([^"]+)"/)?.[1]?.replaceAll('&amp;', '&')
  const conf = link && curl('-A', FETCHER_UA, link).match(/CONF-[0-9A-F]+/)?.[0]
  check('fetcher completes through the fallback link', !!conf, conf ?? '')

  await openReport('ChatGPT')
  ui.once('dialog', (d) => d.accept('via home network'))
  await ui.click('[data-add-setup]')
  await ui.waitForSelector('[data-run-prompt] pre', { timeout: 20000 })
  const setupPrompt = await ui.textContent('[data-run-prompt] pre')
  check('second setup gets the same best-tool prompt', setupPrompt.includes('the most capable web tool you have'))
  curl('-o', '/dev/null', '-A', FETCHER_UA, urlsIn(setupPrompt)[0]) // "best tool" turns out to be a fetch
  await openReport('ChatGPT')
  cols = await columns()
  check('three tests side by side, the browser first', cols.length === 3 && cols[0] === 'ChatGPT = automated_browser' && cols.includes('ChatGPT · via home network = fetcher') && cols.includes('ChatGPT · page fetch = fetcher'), `(${cols.join(' | ')})`)
  const mism = await ui.locator('[data-mismatch=true]').allTextContents()
  check('flags the setup whose best tool was not a browser', mism.length === 1 && mism[0].includes('via home network') && mism[0].includes('ran no JavaScript'), mism[0] ?? '')
  await shot('5-report-three')

  // 4. Renaming a test from the dashboard, and the page-fetch option in the form
  console.log('\nRename, and the form option')
  await ui.goto(`${BASE}/dashboard`, { waitUntil: 'load' })
  await ui.waitForSelector('[data-matrix] [data-subject-row]')
  await ui.waitForTimeout(1000)
  ui.once('dialog', (d) => d.accept('ChatGPT · work laptop'))
  await ui.locator('[data-matrix] [data-subject-row]').first().locator('[data-rename]').click()
  await ui.waitForTimeout(2500)
  check('renamed in the matrix', (await ui.locator('[data-matrix] [data-subject-row]').first().locator('td').first().textContent()).startsWith('ChatGPT · work laptop'))
  await ui.click('[data-more-options] summary')
  await ui.selectOption('#product', 'Claude')
  await ui.check('[data-fetch-option] input')
  await ui.fill('#test-label', 'desktop app')
  await ui.click('[data-test-product] button[type=submit]')
  await ui.locator('[data-ready-to-run] h2', { hasText: /^Claude$/ }).waitFor({ timeout: 20000 })
  const two = await ui.textContent('[data-ready-to-run] [data-run-prompt] pre')
  check('with the option on: two parts, best tool first', urlsIn(two).length === 2 && two.indexOf('Part 1: the most capable web tool') < two.indexOf('Part 2: a plain page fetch'))
  await ui.waitForTimeout(1500)
  const names = await ui.locator('[data-matrix] [data-subject-row] td:first-child > div:first-child').allTextContents()
  check('labelled rows', names.includes('Claude · desktop app') && names.includes('Claude · desktop app · page fetch'), `(${names.join(' | ')})`)
  check('no console errors', consoleErrors.length === 0, consoleErrors.join(' | '))
} finally {
  await browser.close()
  if (!KEEP) {
    const { error } = await sb.from('subjects').delete().not('id', 'is', null)
    console.log(error ? `cleanup failed: ${error.message}` : '\ncleaned up test subjects/runs/events')
  }
}
const ok = checks.length > 0 && checks.every(Boolean)
console.log(ok ? 'E2E PASS' : 'E2E FAIL')
process.exit(ok ? 0 : 1)
