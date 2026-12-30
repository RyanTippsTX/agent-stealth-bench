/**
 * Baseline: a plain Playwright script driving Playwright's own Chromium, headless (its stripped-down
 * headless shell, the default), with nothing changed from the defaults. It takes a run the way the
 * simplest bot would: reads the phrase from the page's text, fills every field directly (no key presses),
 * drags the slider in one call and clicks the button that asks to be held. Nothing decides anything along
 * the way, so the same run gives the same readings each time: use it to see how a change to the benchmark
 * moves a known, naive client. It should always come out as "Nearly every site can tell".
 *
 * Create a run on the dashboard, then pass its link or the whole prompt:
 *
 *   node scripts/baselines/playwright-chromium.mjs --check                 launch Chrome, print its version, exit
 *   node scripts/baselines/playwright-chromium.mjs "<run url or prompt>"   take the task once
 *
 * Needs Playwright's browser once: pnpm exec playwright install chromium
 *
 * When the task page changes (ids, steps), update the steps below to match.
 */
import { chromium } from 'playwright'

const arg = process.argv.slice(2).join(' ')
const check = arg.trim() === '--check'
const url = arg.match(/https?:\/\/[^\s"'<>]+\/r\/[0-9a-f]{36}/)?.[0]
if (!check && !url) {
  console.error('No run link found. Pass the run URL or the whole prompt.')
  process.exit(2)
}

const browser = await chromium.launch({ headless: true })
try {
  if (check) {
    console.log('Chromium', browser.version(), 'launched headless by Playwright')
  } else {
    const page = await browser.newPage()
    await page.goto(url, { waitUntil: 'load' })
    await page.waitForTimeout(1500)
    // reads the element's text, as a script does
    const phrase = (await page.textContent('#task-code')).trim()
    // fills every text field the form has in its markup, as a script does
    const filled = []
    for (const field of await page.locator('form input:not([type="hidden"])').all()) {
      await field.fill(phrase)
      filled.push(await field.getAttribute('name'))
    }
    // the one-call drag a script has, then clicks on the button that asks to be held (the third goes through)
    const track = await page.locator('#task-slider').boundingBox()
    await page.dragAndDrop('#task-slider-handle', '#task-slider', { targetPosition: { x: track.width - 6, y: track.height / 2 } })
    for (let i = 0; i < 3 && !(await page.locator('#task-done').count()); i++) {
      await page.click('#submit-button')
      await page.waitForTimeout(800)
    }
    const done = await page
      .waitForSelector('#task-done', { timeout: 15000 })
      .then(() => true)
      .catch(() => false)
    // leave time for the page's last readings to post
    await page.waitForTimeout(4000)
    console.log(JSON.stringify({ typed: phrase, filled, finished: done, endedAt: page.url() }, null, 2))
    await page.close()
  }
} finally {
  await browser.close()
}
