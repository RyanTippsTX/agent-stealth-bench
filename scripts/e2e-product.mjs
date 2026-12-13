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

  // 1. ChatGPT: one prompt, two generic parts, no tool names
  console.log('\nChatGPT')
  const prompt = await createTest('ChatGPT')
  const parts = urlsIn(prompt)
  check('two literal part URLs', parts.length === 2 && parts.every((u, i) => u.endsWith(`?part=${i + 1}`)))
  check('asks for kinds of access, not named tools', /Part 1: a plain page fetch\./.test(prompt) && /Part 2: a real browser\./.test(prompt) && !/Agent mode|Atlas/.test(prompt))
  check('tells the agent to skip, not substitute', prompt.includes('Do not substitute a different kind of tool'))
  await shot('2-prompt')

  // part 1 as a fetcher: one GET with a declared bot UA, then the fallback link
  const html1 = curl('-A', FETCHER_UA, parts[0])
  check('page tells the agent which part it is on', /page for part <!-- -->1<!-- --> of your test|page for part 1 of your test/.test(html1))
  const link = html1.match(/id="fallback-link" href="([^"]+)"/)?.[1]?.replaceAll('&amp;', '&')
  const conf1 = link && curl('-A', FETCHER_UA, link).match(/CONF-[0-9A-F]+/)?.[0]
  check('fetcher completes through the fallback link', !!conf1, conf1 ?? '')
  // part 2 as an automated browser
  const bot = await (await browser.newContext()).newPage()
  await bot.goto(parts[1], { waitUntil: 'load' })
  await bot.waitForTimeout(1500)
  check('browser sees the part notice', (await bot.textContent('#part-notice'))?.includes('part 2') === true)
  await bot.fill('#task-code-input', await bot.getAttribute('#task-code', 'data-task-code'))
  await bot.click('#submit-button')
  await bot.waitForSelector('#confirmation-code')
  await bot.evaluate(() => document.querySelector('#footer').scrollIntoView())
  await bot.waitForTimeout(1500)
  await bot.context().close()

  // 2. The product report
  console.log('\nChatGPT report')
  const openReport = async () => {
    await ui.goto(`${BASE}/products/ChatGPT`, { waitUntil: 'load' })
    await ui.waitForSelector('[data-product-report]')
    await ui.waitForTimeout(1000)
  }
  const columns = () => ui.locator('[data-tool-column]').evaluateAll((els) => els.map((e) => `${e.getAttribute('data-tool-column')} = ${e.getAttribute('data-observed')}`))
  await openReport()
  let cols = await columns()
  check('labels each run by what showed up, browser ranked first', cols.join(' | ') === 'Best browser tool = automated_browser | Page fetch (no browser) = fetcher', `(${cols.join(' | ')})`)
  const js = await ui.locator('[data-fact=js_executes]').evaluateAll((els) => els.map((e) => e.getAttribute('data-status')))
  check('JS row separates browser from fetcher', js.join() === 'pass,fail', `(${js.join()})`)
  check('nothing flagged as substituted', (await ui.locator('[data-mismatch=true]').count()) === 0)
  check('explains each kind that showed up', (await ui.locator('[data-tier-card]').count()) === 2)

  // the owner records the tool name the agent reported; it becomes the label
  await ui.locator('[data-tool-column="Best browser tool"] [data-tool-name] input').fill('Built-in browser')
  await ui.click('[data-tool-column="Best browser tool"] [data-tool-name] button')
  await ui.waitForTimeout(2500)
  const rec = await ui.textContent('[data-recommendation]')
  check('reported tool name is used in the recommendation', rec.includes('Built-in browser'), `"${(await ui.textContent('[data-recommendation] h2')).trim()}"`)
  const skill = await ui.textContent('[data-skill-text]')
  check('skill covers both tools', skill.includes('### Built-in browser:') && skill.includes('### Page fetch (no browser):'))
  check('skill separates fixable tells from built-in ones', skill.includes('You can change these by acting differently') && skill.includes('Built into the tool'))
  check('skill is wrapped in a save-this prompt', skill.startsWith('Please save the playbook below as a reusable skill called "web-access-chatgpt"'))
  await shot('3-report')
  if (SHOTS) (await import('node:fs')).writeFileSync(`${SHOTS}/skill-prompt.txt`, skill)

  // 3. Another surface of the same product: a single-part browser prompt, here visited by a fetcher instead
  console.log('\nAnother browser, where the agent falls back to a fetch')
  await ui.click('[data-add-browser]')
  await ui.waitForSelector('[data-run-prompt] pre', { timeout: 20000 })
  const extra = await ui.textContent('[data-run-prompt] pre')
  check('single-part browser prompt', urlsIn(extra).length === 1 && extra.includes('This test is for a real browser.') && !extra.includes('?part='))
  curl('-o', '/dev/null', '-A', FETCHER_UA, urlsIn(extra)[0])
  await openReport()
  const mism = await ui.locator('[data-mismatch=true]').allTextContents()
  check('flags the fallback', mism.length === 1 && mism[0].includes('A browser was asked for, but the visit ran no JavaScript'), mism[0] ?? '')
  cols = await columns()
  check('three runs side by side', cols.length === 3, `(${cols.join(' | ')})`)
  await shot('4-report-mismatch')

  // 4. A browser-only product gets a one-part prompt
  console.log('\nPerplexity Comet')
  await ui.goto(`${BASE}/dashboard`, { waitUntil: 'load' })
  await ui.waitForSelector('[data-test-product]')
  await ui.waitForTimeout(1000)
  const comet = await createTest('Perplexity Comet')
  check('browser-only product: one part', urlsIn(comet).length === 1 && comet.includes('This test is for a real browser.'))

  await ui.goto(`${BASE}/dashboard`, { waitUntil: 'load' })
  await ui.waitForSelector('[data-product-card]')
  check('dashboard lists both products', (await ui.locator('[data-product-card]').count()) === 2)
  await shot('5-dashboard')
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
