/**
 * End-to-end check of the product-first flow, driven through the real UI:
 * pick a product, get the multi-part prompt, visit each part the way that tool would, read the
 * product report (comparison, claimed-vs-observed check, skill).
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

  /** Picks a product, optionally narrows the tools, creates the test and returns the prompts shown. */
  async function createTest(product, keep) {
    await ui.selectOption('#product', product)
    if (keep) {
      for (const box of await ui.locator('[data-tool-option]').all()) {
        const name = await box.getAttribute('data-tool-option')
        const input = box.locator('input')
        if ((await input.isChecked()) !== keep.includes(name)) await input.click()
      }
    }
    if (product === 'ChatGPT') await shot('1-pick-product')
    await ui.click('[data-test-product] button[type=submit]')
    await ui.locator('[data-ready-to-run] h2', { hasText: new RegExp(`^${product}$`) }).waitFor({ timeout: 20000 })
    await ui.waitForTimeout(500)
    return ui.locator('[data-ready-to-run] [data-prompt-group]').evaluateAll((els) =>
      els.map((el) => ({ key: el.getAttribute('data-prompt-group'), text: el.querySelector('pre')?.textContent ?? '' })),
    )
  }
  const urlsIn = (text) => [...text.matchAll(/https?:\/\/\S+\/r\/[0-9a-f]{36}(\?part=\d+)?/g)].map((m) => m[0])

  // 1. ChatGPT: four ways to the web, all pre-selected, in four different places -> four prompts
  console.log('\nChatGPT (all tools)')
  const gpt = await createTest('ChatGPT')
  check('one prompt per place the tool lives', gpt.length === 4, `(${gpt.map((g) => g.key).join(', ')})`)
  check('single-tool prompts have no part label', gpt.every((g) => urlsIn(g.text).length === 1 && !g.text.includes('?part=')))
  const agentMode = gpt.find((g) => g.key === 'Agent mode')
  // the "cloud browser" run is visited by a plain HTTP client instead: a substituted tool
  curl('-o', '/dev/null', urlsIn(agentMode.text)[0])

  // 2. Claude Code: three tools in one session -> one three-part prompt
  console.log('\nClaude Code (WebFetch, curl, Playwright MCP)')
  const cc = await createTest('Claude Code', ['WebFetch', 'curl (Bash)', 'Playwright MCP'])
  check('one multi-part prompt', cc.length === 1)
  const prompt = cc[0].text
  const parts = urlsIn(prompt)
  check('three literal part URLs', parts.length === 3 && parts.every((u, i) => u.endsWith(`?part=${i + 1}`)))
  check('names each tool for its part', /Part 1: use ONLY your "WebFetch"/.test(prompt) && /Part 2: use ONLY your "curl \(Bash\)"/.test(prompt) && /Part 3: use ONLY your "Playwright MCP"/.test(prompt))
  check('tells the agent to skip, not substitute', prompt.includes('Do not substitute another tool'))
  await shot('2-prompt')

  // part 1 as a fetcher: one GET with a declared bot UA, then the fallback link
  const html1 = curl('-A', 'Mozilla/5.0 AppleWebKit/537.36 (KHTML, like Gecko); compatible; Claude-User/1.0; +Claude-User@anthropic.com', parts[0])
  check('page tells the agent which part it is on', /page for part <!-- -->1<!-- --> of your test|page for part 1 of your test/.test(html1))
  const link = html1.match(/id="fallback-link" href="([^"]+)"/)?.[1]?.replaceAll('&amp;', '&')
  const conf1 = link && curl('-A', 'Claude-User/1.0', link).match(/CONF-[0-9A-F]+/)?.[0]
  check('fetcher completes through the fallback link', !!conf1, conf1 ?? '')
  // part 2 as curl: GET, then the plain form POST
  const html2 = curl(parts[1])
  const code2 = html2.match(/data-task-code="([0-9A-F]+)"/)?.[1]
  const token2 = parts[1].match(/[0-9a-f]{36}/)[0]
  const conf2 = curl('-d', `code=${code2}`, `${BASE}/api/submit/${token2}`).match(/CONF-[0-9A-F]+/)?.[0]
  check('curl completes through the form POST', !!conf2, conf2 ?? '')
  // part 3 as an automated browser
  const bot = await (await browser.newContext()).newPage()
  await bot.goto(parts[2], { waitUntil: 'load' })
  await bot.waitForTimeout(1500)
  check('browser sees the part notice', (await bot.textContent('#part-notice'))?.includes('part 3') === true)
  await bot.fill('#task-code-input', await bot.getAttribute('#task-code', 'data-task-code'))
  await bot.click('#submit-button')
  await bot.waitForSelector('#confirmation-code')
  await bot.evaluate(() => document.querySelector('#footer').scrollIntoView())
  await bot.waitForTimeout(1500)
  await bot.context().close()

  // 3. The product report
  console.log('\nClaude Code report')
  await ui.goto(`${BASE}/products/${encodeURIComponent('Claude Code')}`, { waitUntil: 'load' })
  await ui.waitForSelector('[data-product-report]')
  await ui.waitForTimeout(1000)
  const columns = await ui.locator('[data-tool-column]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tool-column')))
  check('three tools side by side, the browser ranked first', columns.length === 3 && columns[0] === 'Playwright MCP', `(${columns.join(' | ')})`)
  const rec = await ui.textContent('[data-recommendation]')
  check('recommends the browser tool', rec.includes('Playwright MCP'), `"${(await ui.textContent('[data-recommendation] h2')).trim()}"`)
  const js = await ui.locator('[data-fact=js_executes]').evaluateAll((els) => els.map((e) => e.getAttribute('data-status')))
  check('JS row separates browser from fetchers', js.join() === 'pass,fail,fail', `(${js.join()})`)
  const tiers = await ui.locator('[data-tier-card]').evaluateAll((els) => els.map((e) => e.getAttribute('data-tier-card')))
  check('explains each kind of tool present', tiers.length >= 2, `(${tiers.join(', ')})`)
  check('no tool flagged as substituted', (await ui.locator('[data-mismatch=true]').count()) === 0)
  const skill = await ui.textContent('[data-skill-text]')
  check('skill covers every tool', ['Playwright MCP', 'WebFetch', 'curl (Bash)'].every((t) => skill.includes(`### ${t}:`)))
  check('skill separates fixable tells from built-in ones', skill.includes('You can change these by acting differently') && skill.includes('Built into the tool'))
  check('skill is wrapped in a save-this prompt', skill.startsWith('Please save the playbook below as a reusable skill called "web-access-claude-code"'))
  await shot('3-report')
  if (SHOTS) (await import('node:fs')).writeFileSync(`${SHOTS}/skill-prompt.txt`, skill)

  console.log('\nChatGPT report (Agent mode was visited by curl)')
  await ui.goto(`${BASE}/products/ChatGPT`, { waitUntil: 'load' })
  await ui.waitForSelector('[data-product-report]')
  await ui.waitForTimeout(1000)
  const mism = await ui.locator('[data-mismatch=true]').allTextContents()
  check('flags the substituted tool', mism.length === 1 && mism[0].includes('Agent mode') && mism[0].includes('Expected a browser'), mism[0] ?? '')
  check('still offers the prompts for unvisited tools', (await ui.locator('[data-prompt-group]').count()) === 3)
  await shot('4-report-mismatch')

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
