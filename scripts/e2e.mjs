/**
 * End-to-end check: one run visited by headless Chrome (Playwright, system Chrome) and one by curl.
 * Verifies events are stored and that the analysis differs.
 *
 *   node --env-file=.env scripts/e2e.mjs [baseUrl]
 *
 * Auth: set E2E_EMAIL / E2E_PASSWORD to use an existing account; otherwise a throwaway
 * e2e-<ts>@example.invalid user is signed up (only works when email confirmation is OFF).
 * Test subjects are deleted at the end (pass --keep to keep them).
 */
import { execFileSync } from 'node:child_process'
import { createClient } from '@supabase/supabase-js'
import { chromium } from 'playwright'

const BASE = (process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:3000').replace(/\/$/, '')
const KEEP = process.argv.includes('--keep')
const url = process.env.VITE_SUPABASE_URL
const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY
if (!url || !key) throw new Error('VITE_SUPABASE_URL / VITE_SUPABASE_PUBLISHABLE_KEY missing (use --env-file=.env)')

const sb = createClient(url, key, { auth: { persistSession: false } })
let email = process.env.E2E_EMAIL
let password = process.env.E2E_PASSWORD
if (email && password) {
  const { error } = await sb.auth.signInWithPassword({ email, password })
  if (error) throw error
} else {
  email = `e2e-${Date.now()}@example.invalid`
  password = `e2e-${Math.random().toString(36).slice(2)}A1!`
  const { data, error } = await sb.auth.signUp({ email, password })
  if (error) throw error
  if (!data.session) throw new Error('Sign-up returned no session: email confirmation is ON. Set E2E_EMAIL/E2E_PASSWORD instead.')
}
console.log('signed in as', email)

async function makeRun(name, tool) {
  const { data: subj, error } = await sb.from('subjects').insert({ name, agent: 'E2E', tool }).select().single()
  if (error) throw error
  const { data: run, error: e2 } = await sb.from('runs').insert({ subject_id: subj.id }).select().single()
  if (e2) throw e2
  return { subj, run }
}

const chromeRun = await makeRun('E2E: Playwright headless Chrome', 'Playwright headless')
const curlRun = await makeRun('E2E: curl', 'curl')

// (a) headless Chrome, scripted like a naive automation tool
const browser = await chromium.launch({ channel: 'chrome', headless: true })
const page = await browser.newPage()
await page.goto(`${BASE}/r/${chromeRun.run.token}`, { waitUntil: 'networkidle' })
const taskCode = (await page.textContent('#task-code')).trim()
await page.fill('#task-code-input', taskCode)
await page.click('#submit-button')
await page.waitForSelector('#confirmation-code', { timeout: 15000 })
const chromeConf = (await page.textContent('#confirmation-code')).trim()
await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
await page.waitForTimeout(2500)
await page.close()
console.log('chrome: task', taskCode, '->', chromeConf, chromeConf === chromeRun.run.confirmation_code ? 'OK' : 'MISMATCH')

// (b) curl: GET the page, read the code from plain HTML, submit the no-JS form
const html = execFileSync('curl', ['-s', `${BASE}/r/${curlRun.run.token}`], { encoding: 'utf8' })
const m = html.match(/data-task-code="([0-9A-F]+)"/)
if (!m) throw new Error('task code not found in HTML')
const out = execFileSync('curl', ['-s', '-X', 'POST', '--data-urlencode', `code=${m[1]}`, `${BASE}/api/submit/${curlRun.run.token}`], { encoding: 'utf8' })
const curlConf = out.match(/CONF-[0-9A-F]+/)?.[0]
console.log('curl: task', m[1], '->', curlConf, curlConf === curlRun.run.confirmation_code ? 'OK' : 'MISMATCH')

// Read results through the app UI as the signed-in user
const ctx = await browser.newContext()
const ui = await ctx.newPage()
await ui.goto(`${BASE}/login`)
await ui.fill('#email', email)
await ui.fill('#password', password)
await ui.click('button[type=submit]')
await ui.waitForURL(/\/dashboard/, { timeout: 20000 })

async function statuses(runId) {
  await ui.goto(`${BASE}/runs/${runId}`, { waitUntil: 'networkidle' })
  return ui.$$eval('[data-signal]', (els) => Object.fromEntries(els.map((e) => [e.dataset.signal, e.dataset.status])))
}
const a = await statuses(chromeRun.run.id)
const b = await statuses(curlRun.run.id)
await browser.close()

const { count: evA } = await sb.from('run_events').select('*', { count: 'exact', head: true }).eq('run_id', chromeRun.run.id)
const { count: evB } = await sb.from('run_events').select('*', { count: 'exact', head: true }).eq('run_id', curlRun.run.id)
console.log(`events stored: chrome=${evA} curl=${evB}`)

const ids = Object.keys(a)
const diff = ids.filter((id) => a[id] !== b[id])
console.log('\nsignal'.padEnd(26), 'headless chrome'.padEnd(16), 'curl')
for (const id of ids) console.log(id.padEnd(25), String(a[id]).padEnd(16), b[id], a[id] !== b[id] ? '  *' : '')
console.log(`\n${diff.length}/${ids.length} signals differ`)

if (!KEEP) {
  await sb.from('subjects').delete().in('id', [chromeRun.subj.id, curlRun.subj.id])
  console.log('cleaned up test subjects/runs/events')
}
const ok = chromeConf === chromeRun.run.confirmation_code && curlConf === curlRun.run.confirmation_code && evA > 3 && evB >= 2 && diff.length > 5
console.log(ok ? '\nE2E PASS' : '\nE2E FAIL')
process.exit(ok ? 0 : 1)
