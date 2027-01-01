/** Regenerate the static link card offline with Node 24+ and Playwright Chromium. */
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { EXAMPLES, SHARED_CHECKS } from '../../src/lib/reference-data.ts'

const base = new URL('../../', import.meta.url)
const logo = readFileSync(new URL('public/favicon.svg', base), 'utf8')
const font = (family) => {
  const path = new URL(`node_modules/@fontsource-variable/${family}/files/${family}-latin-wght-normal.woff2`, base)
  return `@font-face{font-family:${family};font-weight:100 900;src:url(data:font/woff2;base64,${readFileSync(path).toString('base64')})}`
}
const runs = ['human-chrome', 'skydive'].map((id) => EXAMPLES.find((e) => e.slug === id))
const [a, b] = runs.map((run) => Object.fromEntries([SHARED_CHECKS, run.checks].flatMap((checks) =>
  Object.entries(checks).flatMap(([status, ids]) => ids.map((id) => [id, status])),
)))
const total = Object.keys(a).length
const same = Object.keys(a).filter((id) => a[id] === b[id]).length
function card({ name, metrics }) {
  const gaps = metrics.gapCounts.reduce((sum, n) => sum + n, 0)
  const short = metrics.gapCounts[0]
  return `<section>
    <h2>${name}</h2>
    <div class="metric"><strong>${metrics.medianHoldMs} ms</strong> median key hold</div>
    <div class="ticks">${Array.from({ length: gaps }, (_, i) => `<i class="${i < short ? 'hot' : ''}"></i>`).join('')}</div>
    <p><b>${short} of ${gaps}</b> gaps between keys under 5 ms</p>
  </section>`
}

const browser = await chromium.launch()
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 } })
  await page.setContent(`<!doctype html><meta charset="utf-8"><style>
    ${['space-grotesk', 'jetbrains-mono', 'inter'].map(font).join('')}
    *{box-sizing:border-box;margin:0}
    body{min-height:100vh;font:500 24px inter;color:#edf2f8;padding:52px 62px;background:
      radial-gradient(ellipse at top right,#0e393842,transparent 56%),linear-gradient(90deg,#18212a55 1px,transparent 1px) 0 0 /46px 46px,
      linear-gradient(#18212a55 1px,transparent 1px) 0 0 /46px 46px,#07090c}
    header{display:flex;align-items:center;gap:14px;font:600 30px space-grotesk;letter-spacing:-1px}
    svg{width:46px;height:46px}small{margin-left:auto;font:500 19px jetbrains-mono;color:#a7b6c8;letter-spacing:1px}
    h1{font:650 64px/1.1 space-grotesk;letter-spacing:-3.4px;margin:36px 0 14px}
    h1 em{font-style:normal;color:#5eead4}p{color:#afbdd0}b{color:#eef2f8;font-weight:600}
    main{display:flex;gap:24px;margin-top:40px}
    section{flex:1;padding:29px 32px;background:#0e141df5;border:1px solid #344151;border-radius:22px;--color:#5eead4}
    section+section{--color:#c4b4ff}
    h2{font:600 26px space-grotesk;color:var(--color)}
    .metric{margin:13px 0 20px;color:#afbdd0;font-size:21px}
    strong{font:600 57px space-grotesk;letter-spacing:-2.4px;color:#edf2f8;margin-right:9px}
    .ticks{display:flex;gap:5px;height:24px;margin:0 0 15px}
    i{flex:1;background:#303c4b;border-radius:3px}i.hot{background:var(--color)}
    section p{font-size:20px}
  </style>
  <header>${logo}Agent Stealth Bench <small>PUBLIC BENCHMARK · DEC 2026</small></header>
  <h1>Two Chrome visits. <em>Different typing.</em></h1>
  <p><b>${same} of ${total} signal statuses matched.</b> All ${total - same} differences were behavioral.</p>
  <main>${runs.map(card).join('')}</main>`)
  await page.evaluate(() => document.fonts.ready)
  if (await page.evaluate(() => document.documentElement.scrollHeight > innerHeight || document.documentElement.scrollWidth > innerWidth)) throw new Error('Social card overflow')
  await page.screenshot({ path: fileURLToPath(new URL('public/social-comparison.png', base)) })
} finally {
  await browser.close()
}
