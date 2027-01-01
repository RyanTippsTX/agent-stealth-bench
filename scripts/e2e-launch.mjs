/**
 * Check the public comparisons, copy flow and separate personal baseline with a local database.
 * The browser is automation throughout, including the baseline button test.
 */
import { strict as assert } from 'node:assert'
import { createHash } from 'node:crypto'
import { chromium } from 'playwright'
import postgres from 'postgres'

const base = new URL(process.argv[2] ?? 'http://localhost:3000')
const db = new URL(process.env.DATABASE_URL)
for (const url of [base, db]) assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname), 'Use a local app and disposable local database')
const sql = postgres(db.href, { prepare: false, max: 1 })
const browser = await chromium.launch({ channel: 'chrome' })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 920 }, permissions: ['clipboard-read', 'clipboard-write'] })
const errors = []
const external = new Set()
ctx.on('page', (p) => {
  p.on('pageerror', (e) => errors.push(e.message))
  p.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
})
ctx.on('request', (r) => {
  if (/^https?:/i.test(r.url()) && new URL(r.url()).origin !== base.origin) external.add(new URL(r.url()).hostname)
})
const page = await ctx.newPage()
page.setDefaultTimeout(12000)
const desktop = { width: 1280, height: 920 }
const phone = { width: 375, height: 800 }
const go = async (path) => {
  const response = await page.goto(new URL(path, base).href)
  assert.ok(response.ok(), path)
  await page.waitForLoadState('networkidle')
  return response
}
const clipboard = () => page.evaluate(() => navigator.clipboard.readText())
const ownerCookie = async () => (await ctx.cookies(base.href)).find((c) => c.name === 'asb_user')
const owner = async () => {
  const cookie = await ownerCookie()
  if (!cookie) return null
  const [user] = await sql`select id from public.users where token_hash = ${createHash('sha256').update(cookie.value).digest('hex')}`
  return user?.id
}
const privateRuns = async () => sql`select id, number, token, title, task_code, prompt from public.runs where user_id = ${await owner()} order by number`
const widthCheck = async (name) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Horizontal overflow on ' + name)

try {
  await go('/')
  assert.equal(await page.locator('[data-featured-comparison] [data-behavior-chart=slider]').count(), 1)
  assert.match(await page.locator('meta[property="og:image"]').getAttribute('content'), /^https:\/\/.+\/social-comparison\.png$/)
  await page.click('[data-chart-view=typing]')
  assert.match(await page.innerText('[data-featured-comparison]'), /104\.3 ms/)
  await page.click('[data-cta=benchmarks]')
  await page.waitForSelector('[data-comparison]')
  assert.equal(await page.locator('[data-example]').count(), 11)
  assert.match(await page.innerText('[data-status-match]'), /62 of 65/)
  assert.equal(await page.locator('[data-compared-signal]').count(), 3)
  await page.click('[data-compared-signal=typing_rhythm] button')
  assert.match(await page.innerText('[data-compared-signal=typing_rhythm]'), /What else could cause this\?/i)
  await page.uncheck('[data-diff-only]')
  assert.equal(await page.locator('[data-compared-signal]').count(), 65)
  await page.check('[data-diff-only]')
  await page.click('[data-case=browser-use-b]')
  await page.waitForSelector('[data-behavior-chart=slider]')
  assert.match(await page.innerText('[data-behavior-chart]'), /841 ms/)
  await page.click('[data-copy-comparison]')
  await page.waitForSelector('[data-copy-comparison]:has-text("copied")')
  const shared = new URL(await clipboard())
  assert.equal(shared.origin, base.origin)
  assert.deepEqual(Object.fromEntries(shared.searchParams), { left: 'human-chrome', right: 'browser-use-b', view: 'slider' })
  await go(shared.href)
  assert.equal(await page.inputValue('[data-compare=right]'), 'browser-use-b')
  assert.equal(await page.locator('[data-behavior-chart=slider] polyline').count(), 2)
  await page.selectOption('[data-compare=right]', 'browserbase')
  await page.waitForSelector('[data-comparison-outcome=fallback]')
  assert.match(await page.innerText('[data-comparison]'), /835 \/ 1500 ms/)
  await page.selectOption('[data-compare=left]', 'browserbase')
  await page.waitForFunction(() => document.querySelector('[data-compare=right]').value === 'human-chrome')
  await page.click('[data-example=grokbot]')
  await page.click('[data-chart-view=typing]')
  await page.waitForSelector('[data-behavior-chart=typing]')
  assert.match(await page.innerText('[data-comparison]'), /96–101 ms/)
  assert.equal(await ownerCookie(), undefined)
  console.log('Public visits, differences, chart deep links, fallbacks and no cookie before run creation passed')

  await page.setViewportSize(phone)
  for (const path of ['/benchmarks?left=private&right=unknown&view=bad', '/methodology', '/privacy', '/signals', '/fingerprint', '/']) {
    await go(path)
    await widthCheck(path)
    if (path.startsWith('/benchmarks')) {
      assert.equal(await page.inputValue('[data-compare=left]'), 'human-chrome')
      await page.click('[data-copy-comparison]')
      await page.waitForSelector('[data-copy-comparison]:has-text("copied")')
      assert.doesNotMatch(await clipboard(), /private|unknown|bad/)
    }
    if (path === '/signals') assert.equal(await page.locator('[data-webrtc-state=off]').count(), 1)
  }
  assert.deepEqual([...external], [])
  console.log('Mobile layouts and no external browser requests by default passed')

  await page.click('[data-cta=test-my-ai]')
  await page.waitForSelector('[data-prompt-status=copied]')
  const [agent] = await privateRuns()
  assert.equal(await clipboard(), agent.prompt)
  assert.equal(new URL(page.url()).pathname, '/runs/' + agent.id)
  await widthCheck('waiting result')
  // Use a separate browser for the prompt. It cannot see the owner's return link.
  const visitor = await browser.newPage()
  await visitor.goto(new URL('/r/' + agent.token, base).href)
  await visitor.waitForSelector('[data-webrtc-state=off]')
  await visitor.fill('#task-code-input', agent.task_code)
  await visitor.press('#task-slider-handle', 'End')
  await visitor.focus('#submit-button')
  await visitor.keyboard.down('Space')
  await visitor.waitForSelector('#task-done')
  await visitor.keyboard.up('Space')
  assert.equal(await visitor.locator('[data-baseline-return]').count(), 0)
  await visitor.close()
  await page.waitForSelector('[data-outcome=all_steps]')
  await widthCheck('finished result')
  await page.click('[data-cta=try-myself]')
  await page.waitForSelector('#task-code-input')
  const [first, second] = await privateRuns()
  assert.equal(agent.id, first.id)
  assert.equal(second.title, 'My browser')
  assert.notEqual(first.token, second.token)
  assert.equal(new URL(page.url()).pathname, '/r/' + second.token)
  await widthCheck('baseline task')
  await page.fill('#task-code-input', second.task_code)
  await page.press('#task-slider-handle', 'End')
  await page.focus('#submit-button')
  await page.keyboard.down('Space')
  await page.waitForSelector('[data-baseline-return]')
  await page.keyboard.up('Space')
  await page.click('[data-baseline-return]')
  await page.waitForSelector('[data-outcome=all_steps]')
  assert.equal(new URL(page.url()).pathname, '/runs/' + second.id)
  assert.equal(await page.getAttribute('[data-signal=slider_drag]', 'data-status'), 'info')
  await page.waitForSelector('[data-cta=test-my-ai]')
  await page.click('[data-compare-run]')
  await page.waitForSelector('#compare')
  assert.equal(await page.inputValue('[data-compare=right]'), second.id)
  assert.equal(await page.inputValue('[data-compare=left]'), first.id)
  await page.selectOption('[data-compare=left]', 'human-chrome')
  assert.equal(await page.locator('[data-copy-comparison]').count(), 0)
  await widthCheck('personal comparison')
  const response = await go('/dashboard')
  assert.match(response.headers()['cache-control'], /no-store/)
  assert.match(response.headers()['x-robots-tag'], /noindex/)
  await go('/benchmarks')
  const html = await page.content()
  for (const r of [first, second]) for (const sensitive of [r.token, r.id, r.task_code]) assert.ok(!html.includes(sensitive))
  console.log('Separate tasks, actual clipboard, keyboard completion, private results and ownership passed')

  await page.setViewportSize(desktop)
  await go('/benchmarks?left=human-chrome&right=skydive&view=typing&extra=private')
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined })
    document.execCommand = () => { throw new Error('Copy blocked') }
  })
  await page.click('[data-copy-comparison]')
  const manual = await page.inputValue('[data-manual-copy]')
  assert.equal(manual, new URL('/benchmarks?left=human-chrome&right=skydive&view=typing', base).href)
  assert.equal(await page.locator('body > textarea').count(), 0)
  await page.click('[data-case=grokbot]')
  await page.waitForSelector('[data-manual-copy]', { state: 'detached' })
  await go('/')
  await page.evaluate(() => {
    Object.defineProperty(navigator, 'clipboard', { value: undefined })
    document.execCommand = () => false
  })
  await page.click('[data-cta=test-my-ai]')
  await page.waitForSelector('[data-prompt-status=manual]')
  const runs = await privateRuns()
  assert.equal(runs.length, 3)
  assert.equal(await page.inputValue('[aria-label="Prompt to copy"]'), runs[2].prompt)
  assert.deepEqual(errors, [])
  console.log('Manual copy recovery passed. No page or console errors.')

  // Simulate a browser that refuses to store/send the HTTP-only cookie on the creation requests.
  const blocked = await browser.newPage()
  await blocked.addInitScript(() => {
    const fetch = window.fetch.bind(window)
    window.fetch = (input, init) => fetch(input, { ...init, credentials: 'omit' })
  })
  const runCount = async () => (await sql`select count(*)::int n from public.runs`)[0].n
  const before = await runCount()
  for (const kind of ['try-myself', 'test-my-ai']) {
    await blocked.goto(base.href, { waitUntil: 'networkidle' })
    await blocked.click('[data-cta=' + kind + ']')
    await blocked.waitForSelector('[role=alert]:has-text("No task was created")', { timeout: 8000 })
    assert.equal(new URL(blocked.url()).pathname, '/')
    assert.equal(await runCount(), before)
  }
  await blocked.close()
  console.log('Blocked creator cookie cannot launch a recording or release an agent prompt')
} finally {
  const id = await owner()
  await browser.close()
  if (id) await sql`delete from public.users where id = ${id}`
  await sql.end()
}
