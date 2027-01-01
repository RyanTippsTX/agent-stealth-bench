/**
 * Produce an original captioned 4:5 video from curated observations and two public UI excerpts.
 * Start the app on loopback first. Node 24+, Playwright Chromium and FFmpeg with libx264.
 * node scripts/launch/video.mjs http://localhost:3000 [--stills]
 */
import { strict as assert } from 'node:assert'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
import { base, example, fonts, logo, runs, same, sampleSize, total } from './assets.mjs'

const local = new URL(process.argv.find((a) => a.startsWith('http')) ?? 'http://localhost:3000')
assert.ok(['127.0.0.1', 'localhost', '[::1]'].includes(local.hostname), 'Capture only from a local build')
const site = new URL(process.env.VITE_SITE_URL || 'https://agent-stealth-bench.vercel.app')
const out = new URL('dist/launch/', base)
mkdirSync(out, { recursive: true })
const stills = process.argv.includes('--stills')
const width = 1080
const height = 1350
const fps = 24
const [human, skydive] = runs
const browserUse = example('browser-use-b')
const grok = example('grokbot')

// The DOM only needs to render while something moves. FFmpeg receives every frame.
async function captureUI(browser) {
  const p = await browser.newPage({ viewport: { width: 560, height: 1100 }, deviceScaleFactor: 2.4 })
  await p.route('**/*', (route) => {
    const url = new URL(route.request().url())
    return url.origin === local.origin && route.request().method() === 'GET' ? route.continue() : route.abort()
  })
  async function shot(path, selector, parent) {
    await p.goto(new URL(path, local).href, { waitUntil: 'networkidle' })
    await p.evaluate(() => document.fonts.ready)
    const box = p.locator(selector).locator(parent)
    const png = await box.screenshot({ animations: 'disabled' })
    return `data:image/png;base64,${png.toString('base64')}`
  }
  const signals = await shot('/benchmarks', '[data-compared-signal=typing_rhythm]', '../..')
  assert.equal(await p.locator('[data-compared-signal]').count(), total - same)
  const controls = await shot('/', '[data-cta=test-my-ai]', '..')
  await p.close()
  return { signals, controls }
}

const css = `
${fonts}
*{box-sizing:border-box;margin:0}
body{font:500 37px/1.34 inter;color:#f0f4fa;background:#07090c;--teal:#5eead4;--violet:#c4b4ff;--dim:#b3c0d3;--gold:#fcd37a}
article{height:1350px;position:relative;display:flex;flex-direction:column;padding:60px 68px 70px;
  background:radial-gradient(ellipse at 110% 10%,#123c3a80,transparent 55%),linear-gradient(90deg,#202a3655 1px,transparent 1px) 0 0 /60px 60px,
  linear-gradient(#202a3655 1px,transparent 1px) 0 0 /60px 60px,#07090c}
header,.row{display:flex;align-items:center;justify-content:space-between;gap:18px}
header{font:650 36px space-grotesk;letter-spacing:-1.2px;justify-content:start}
header svg{width:54px;height:54px}
small,.mono,.topic{font:500 26px jetbrains-mono;color:var(--dim);letter-spacing:0}
small{margin-left:auto}
.topic{margin-top:64px;color:var(--teal);letter-spacing:2.8px;text-transform:uppercase}
h1,h2,strong{font-family:space-grotesk;line-height:1.04;letter-spacing:-.047em;font-weight:650}
h1{font-size:80px;margin-top:20px;max-width:940px;text-wrap:balance}
h2{font-size:56px}strong{font-size:86px}em{color:var(--teal);font-style:normal}
main{flex:1;min-height:0;display:flex;flex-direction:column;justify-content:center;gap:24px;padding:28px 0}
section{padding:36px 42px;background:#0d131cf5;border:2px solid #273545;border-radius:28px}
p{font-size:35px;color:var(--dim);line-height:1.4}
footer{font-size:37px;line-height:1.36;letter-spacing:-.5px;min-height:153px;padding:24px 0 0 28px;position:relative;text-wrap:pretty}
footer:before{position:absolute;left:0;top:30px;bottom:6px;width:5px;background:var(--teal);border-radius:4px;content:""}
nav{position:absolute;bottom:42px;left:68px;right:68px;display:flex;gap:9px}
nav i{background:#253242;height:5px;flex:1;border-radius:12px}
nav i.done{background:var(--teal)}
b{font-weight:650;color:#f5f7fc}
.teal{--tone:var(--teal)}.violet{--tone:var(--violet)}
.ink{color:var(--tone)}.gold{color:var(--gold)}
.dots{display:grid;grid-template-columns:repeat(13,1fr);gap:13px;margin:36px 0}
.dots i{height:47px;border-radius:9px;background:var(--teal)}
.dots .different{background:var(--gold);border:4px solid #b18330}
.flow{display:flex;align-items:center;gap:28px}
.flow+.flow{margin-top:32px;border-top:2px solid #263242;padding-top:30px}
.flow .mono{height:58px;width:58px;border:2px solid #375652;color:var(--teal);border-radius:15px;display:grid;place-items:center}
.step{flex:1} .step p{font-size:31px}
.mock,.phrase{font:500 40px jetbrains-mono;white-space:nowrap;letter-spacing:-1px}
.mock{height:90px;border-radius:13px;border:2px solid #41526a;position:relative;margin-top:15px;display:flex;align-items:center;padding:0 20px;background:#080e15}
#slider{position:absolute;left:9px;top:9px;width:75px;height:68px;background:var(--teal);color:#091412;border-radius:10px;text-align:center;line-height:64px}
#fill{position:absolute;inset:0;border-radius:11px;background:#175951;transform-origin:left}
.match{padding:22px 0;font-size:34px;border-bottom:1px solid #304052}
.match:last-child{border:0}.match span+span{font:500 28px jetbrains-mono;color:var(--teal)}
.ui{display:block;width:100%;border-radius:20px}
.reading{font:600 36px space-grotesk;color:var(--tone)}
.number{display:flex;align-items:baseline;gap:20px;margin:8px 0 14px}
.number span{font:500 28px inter;color:var(--dim)}
.keys{display:flex;gap:7px;height:32px;margin:12px 0}
.keys i{flex:1;border-radius:6px;background:#303c4b}
.keys i.short{background:var(--tone)}
.compact{padding:26px 38px}
.axis{display:flex;justify-content:space-between;font:500 26px jetbrains-mono;color:var(--dim)}
.track{position:relative;height:34px;margin:16px 0 10px;border-radius:6px;background:#222d3c}
.track i{display:block;height:100%;border-radius:6px;position:absolute;background:var(--tone);transform-origin:left}
mark{padding:3px 8px;background:#392f56;color:#d8ccff;border-radius:8px}
.phrase{margin-top:14px;font-size:45px}
.under{font-size:30px;margin-top:9px;color:var(--dim)}
.stat{font:600 44px space-grotesk;letter-spacing:-1px}
.token{font:500 46px jetbrains-mono;color:#d2dcec}
`

const tone = (i) => i === 0 ? 'teal' : 'violet'
const items = (n, render) => Array.from({ length: n }, (_, i) => render(i)).join('')

function keyboard({ name, metrics }, i) {
  const gaps = metrics.gapCounts.reduce((sum, n) => sum + n, 0)
  const short = metrics.gapCounts[0]
  return `<section class="${tone(i)} compact" data-in="${0.4 + 1.2 * i}">
    <div class="reading">${name}</div>
    <div class="number"><strong>${metrics.medianHoldMs} ms</strong><span>median key hold</span></div>
    <div class="keys">${items(gaps, (j) => `<i class="${j < short ? 'short' : ''}" data-in="${0.9 + i * 1.2 + j * 0.035}"></i>`)}</div>
    <p><b>${short} of ${gaps}</b> gaps under 5 ms</p>
  </section>`
}

function rhythm({ name, metrics }, i) {
  const { minGapMs: lo, maxGapMs: hi, medianHoldMs } = metrics
  return `<section class="${tone(i)} compact" data-in="${0.4 + i}">
    <div class="reading">${name}</div>
    <p class="under">Median key hold · ${medianHoldMs} ms</p>
    <div class="stat" style="margin-top:11px">Gaps of ${lo}–${hi} ms</div>
    <div class="track"><i data-grow="${0.85 + i}" style="left:${lo / 10}%;width:${(hi - lo) / 10}%"></i></div>
    <div class="axis"><span>0 ms</span><span>500</span><span>1,000</span></div>
  </section>`
}

function sliderChart() {
  const pair = [human, browserUse]
  const y = (value) => 345 - value * 3.2
  return `<section>
    <div class="row">${pair.map((r, i) => `<div class="${tone(i)}">
      <div class="reading">${r.name}</div><h2 style="margin-top:10px">${r.metrics.slider.ms} ms</h2>
    </div>`).join('')}</div>
    <svg viewBox="0 0 860 380" width="100%" style="margin:18px 0 -8px">
      <defs><clipPath id="reveal"><rect x="68" y="0" height="380" width="780"/></clipPath></defs>
      ${[0, 25, 50, 75, 100].map((v) => `<path d="M88 ${y(v)}H836" stroke="#344253" stroke-width="2"/>
      <text font-size="25" font-family="jetbrains-mono" text-anchor="end" fill="#b3c0d3" x="74" y="${y(v) + 8}">${v}%</text>`).join('')}
      <path d="M462 25V345" stroke="#647386" stroke-dasharray="6 7" stroke-width="2"/>
      <g clip-path="url(#reveal)">${pair.map((r, i) => {
        const points = r.metrics.slider.progress.map((v, j) => `${88 + j * 37.4},${y(v)}`).join(' ')
        const mid = r.metrics.slider.progress[10]
        return `<polyline points="${points}" class="${tone(i)} ink" stroke="currentColor" stroke-width="7" stroke-linecap="round" stroke-linejoin="round" stroke-dasharray="${i ? '14 14' : 'none'}" fill="none"/>
          <circle cx="462" cy="${y(mid)}" r="12" fill="var(--${tone(i)})"/>
          <text x="437" y="${y(mid) - 16}" text-anchor="end" fill="var(--${tone(i)})" font-family="jetbrains-mono" font-size="34">${mid}%</text>`
      }).join('')}</g>
    </svg>
    <div class="axis" style="margin-left:82px"><span>Press</span><span>Halfway</span><span>Release</span></div>
    <div class="under">Horizontal progress through each drag</div>
  </section>`
}

function storyboard(ui) {
  const difference = total - same
  const delta = human.metrics.slider.ms - browserUse.metrics.slider.ms
  return [
    {
      seconds: 7, topic: 'The experiment', title: 'Can a site spot an AI using <em>Chrome?</em>',
      body: `<section><div class="row"><strong>${same} / ${total}</strong><p>signal statuses<br>matched</p></div>
        <div class="dots">${items(total, (i) => `<i data-in="${i < same ? i * 0.015 : 1.28 + (i - same) * 0.18}" class="${i < same ? '' : 'different'}"></i>`)}</div>
        <div class="row"><div class="reading teal">Human · Chrome</div><div class="reading violet">Skydive in Chrome</div></div></section>`,
      caption: `Only <b class="gold">${difference} checks</b> came back differently. All of them measured how the visitors used the page.`,
    },
    {
      seconds: 7, topic: 'Task illustration · sample phrase', title: 'One task.<br><em>Two separate visits.</em>',
      body: `<section>
        <div class="flow"><span class="mono">01</span><div class="step"><p>Enter a phrase</p><div class="mock" id="typed"></div></div></div>
        <div class="flow"><span class="mono">02</span><div class="step"><p>Move the slider</p><div class="mock"><i id="slider">→</i></div></div></div>
        <div class="flow"><span class="mono">03</span><div class="step"><p>Hold the button for 1.5 seconds</p><div class="mock" style="justify-content:center"><i id="fill"></i><b style="position:relative">Finish</b></div></div></div>
      </section>`,
      caption: 'I built a site that records what the browser reports and how the visitor interacts with the task.',
    },
    {
      seconds: 8, topic: 'Human and Skydive · Chrome', title: 'The browser readings <em>matched.</em>',
      body: `<section class="compact">${['IP address and User-Agent', 'TLS fingerprint (JA4)', 'Canvas, WebGL and audio'].map((label, i) =>
        `<div class="row match" data-in="${0.4 + i * 0.4}"><span>${label}</span><span>Match</span></div>`).join('')}</section>
        <img class="ui" data-in="2" alt="The three signal differences in Agent Stealth Bench" src="${ui.signals}">`,
      caption: 'The differences came down to movement before clicks, typing rhythm and key hold time.',
    },
    {
      seconds: 9, topic: 'Typing · key down to key up', title: 'How long did a key <em>stay down?</em>',
      body: runs.map(keyboard).join(''),
      caption: 'Skydive also pressed the next key almost immediately. Each purple bar marks a gap under 5 ms.',
    },
    {
      seconds: 9, topic: 'Slider · human and Browser Use', title: `Two drags, just <em>${delta} ms apart.</em>`,
      body: sliderChart(),
      caption: 'Halfway through, the person had covered 26% of the distance. Browser Use was at 54% and moved at a steadier pace.',
    },
    {
      seconds: 8, topic: 'Hidden word · sample phrase', title: 'The page had an <em>extra word.</em>',
      body: `<section><p>Visible on screen</p><div class="phrase">silver oak river</div></section>
        <section data-in="1.1"><p>In the page markup</p><div class="phrase">silver <mark>breeze</mark> oak river</div></section>
        <div class="row" data-in="2.3"><span class="reading violet">Browser Use · A and B</span><span class="mono">0 character key presses</span></div>`,
      caption: 'Both Browser Use visits included the hidden word. Either answer works. This observation carries no points.',
    },
    {
      seconds: 9, topic: 'Typing · time between presses', title: 'A similar hold.<br><em>A different rhythm.</em>',
      body: [human, grok].map(rhythm).join(''),
      caption: 'The key holds looked similar. All 19 gaps between the agent’s key presses fell within a 5 ms range.',
    },
    {
      seconds: 8, topic: 'Earlier study · two Safari visits', title: 'My rule flagged <em>Safari by mistake.</em>',
      body: `<section><p>Missing request header</p><div class="token" style="margin:18px 0 30px">Upgrade-Insecure-Requests</div>
        ${['Safari on Mac', 'Safari on iPhone'].map((s, i) => `<div class="row match" data-in="${0.5 + i * 0.45}"><span>${s}</span><b class="gold">Warning</b></div>`).join('')}</section>
        <section data-in="2"><div class="reading teal">Revised check</div><p style="margin-top:12px">Allow this header to be absent on Safari.</p></section>`,
      caption: 'Both browsers omitted a header I expected. The mistake was in my assumption about normal browser behavior.',
    },
    {
      seconds: 7, topic: 'Interpretation', title: 'Would a website <em>block the agent?</em>',
      body: `<section><h2>Automation</h2><p style="margin-top:15px">Input timing and browser signals can offer clues.</p></section>
        <section data-in="1.3"><h2>Permission</h2><p style="margin-top:15px">A site may welcome an agent that acts with permission.</p></section>`,
      caption: 'The experimental Stealth Score summarizes the evidence here. It can’t predict another site’s decision.',
    },
    {
      seconds: 8, topic: 'Try Agent Stealth Bench', title: 'What does <em>your agent</em> look like?',
      body: `<section><p>Start two separate runs</p><img class="ui" style="margin-top:28px" alt="The two buttons on the homepage" src="${ui.controls}"></section>
        <section data-in="1"><div class="reading teal">Explore ${sampleSize} selected visits</div><div class="token" style="margin-top:16px;font-size:41px">${site.hostname}</div></section>`,
      caption: 'Compare your results with the public examples. I’d love to hear which differences surprised you.',
    },
  ]
}

// All times are in seconds. Keep the held frames identical so a paused video is easy to read.
function paint(t) {
  const unit = (x) => Math.min(1, Math.max(0, x))
  const ease = (x) => 1 - (1 - unit(x)) ** 3
  for (const el of document.querySelectorAll('[data-in]')) {
    const progress = ease((t - Number(el.dataset.in)) / 0.55)
    el.style.opacity = String(el.closest('.dots') ? 0.58 + 0.42 * progress : progress)
    el.style.transform = `translateY(${(1 - progress) * 16}px)`
  }
  for (const el of document.querySelectorAll('[data-grow]')) {
    el.style.transform = `scaleX(${ease((t - Number(el.dataset.grow)) / 1.1)})`
  }
  const typed = document.querySelector('#typed')
  if (typed) {
    const text = 'silver oak river'
    typed.textContent = text.slice(0, Math.round(text.length * unit((t - 0.25) / 1.6)))
    const slider = document.querySelector('#slider')
    slider.style.left = `${9 + (slider.parentNode.clientWidth - 93) * ease((t - 2.1) / 1.3)}px`
    document.querySelector('#fill').style.transform = `scaleX(${unit((t - 3.8) / 1.5)})`
  }
  const plot = document.querySelector('#reveal rect')
  if (plot) plot.setAttribute('width', String(780 * unit((t - 0.5) / 3.2)))
}

const browser = await chromium.launch()
let encoder
try {
  const scenes = storyboard(await captureUI(browser))
  const page = await browser.newPage({ viewport: { width, height } })
  if (!stills) {
    encoder = spawn(process.env.FFMPEG || 'ffmpeg', [
      '-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(fps), '-vcodec', 'mjpeg', '-i', 'pipe:0',
      '-an', '-c:v', 'libx264', '-threads', '4', '-preset', 'medium', '-crf', '17', '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart', fileURLToPath(new URL('agent-stealth-bench.mp4', out)),
    ], { stdio: ['pipe', 'ignore', 'inherit'] })
    await once(encoder, 'spawn')
  }
  let seconds = 0
  for (const [i, scene] of scenes.entries()) {
    const n = String(i + 1).padStart(2, '0')
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>${css}</style>
      <article>
        <header>${logo}Agent Stealth Bench <small>${n} / ${scenes.length}</small></header>
        <div class="topic">${scene.topic}</div><h1>${scene.title}</h1>
        <main>${scene.body}</main>
        <footer>${scene.caption}</footer>
        <nav>${items(scenes.length, (j) => `<i class="${j <= i ? 'done' : ''}"></i>`)}</nav>
      </article>`)
    await page.evaluate(() => document.fonts.ready)
    await page.evaluate(paint, scene.seconds)
    const limits = await page.evaluate(() => {
      const main = document.querySelector('main')
      const footer = document.querySelector('footer')
      return {
        space: Math.round(footer.getBoundingClientRect().top - main.lastElementChild.getBoundingClientRect().bottom),
        top: Math.round(main.firstElementChild.getBoundingClientRect().top - main.getBoundingClientRect().top),
        width: document.documentElement.scrollWidth,
        lines: Math.round((footer.offsetHeight - 24) / 50),
        overflow: Array.from(document.querySelectorAll('section, .phrase, .token, .row')).filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent.slice(0, 15)),
      }
    })
    console.log(n, seconds, scene.topic, JSON.stringify(limits))
    const image = () => page.screenshot({ type: 'jpeg', quality: 96 })
    const hold = await image()
    writeFileSync(new URL(`scene-${n}.jpg`, out), hold)
    if (limits.space < 10 || limits.top < 10 || limits.overflow.length || limits.width > width) {
      if (encoder) throw new Error('Scene overflow ' + n)
      process.exitCode = 1
    }
    if (encoder) {
      const moving = await page.evaluate(() => Math.max(
        document.querySelector('#typed') ? 5.35 : 0,
        document.querySelector('#reveal') ? 3.75 : 0,
        ...Array.from(document.querySelectorAll('[data-in]'), (e) => Number(e.dataset.in) + 0.6),
        ...Array.from(document.querySelectorAll('[data-grow]'), (e) => Number(e.dataset.grow) + 1.15),
      ))
      for (let frame = 0; frame < scene.seconds * fps; frame++) {
        const t = frame / fps
        let jpeg = hold
        if (t < moving) {
          await page.evaluate(paint, t)
          jpeg = await image()
        }
        if (!encoder.stdin.write(jpeg)) await once(encoder.stdin, 'drain')
      }
    }
    seconds += scene.seconds
  }
  if (encoder) {
    encoder.stdin.end()
    const [code] = await once(encoder, 'close')
    assert.equal(code, 0)
    console.log(`${seconds} seconds · ${width}×${height} · ${fps} fps`)
  }
} finally {
  if (encoder && !encoder.stdin.writableEnded) encoder.kill()
  await browser.close()
}
