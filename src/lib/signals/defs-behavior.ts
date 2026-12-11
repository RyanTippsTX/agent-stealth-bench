import type { SignalDef, SignalContext } from './types'
import { COMPLETION_PATH_LABEL, STALE_AFTER_MS } from '../run-progress'

const na = (summary: string) => ({ status: 'na' as const, summary })
const noBehavior = (ctx: SignalContext) =>
  na(ctx.jsBeacon ? 'No behavior data was reported.' : 'No JavaScript ran, so behavior could not be observed.')

function stats(xs: number[]) {
  if (!xs.length) return { mean: 0, sd: 0, cv: 0 }
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length)
  return { mean, sd, cv: mean ? sd / mean : 0 }
}

export const behaviorSignals: SignalDef[] = [
  {
    id: 'event_trust',
    name: 'Trusted input events',
    category: 'behavior',
    weight: 5,
    how: 'Every DOM event has isTrusted: true only when it came from the real input pipeline. Agents that click with element.click() or dispatchEvent() — common for DOM-based agents and extensions — produce isTrusted=false events a page can count.',
    evade: 'Generate input through the browser\'s input pipeline (CDP Input.dispatchMouseEvent / OS-level events) rather than synthetic DOM events.',
    evaluate(ctx) {
      const b = ctx.behavior
      if (!b) return noBehavior(ctx)
      const untrusted = Object.entries(b.untrusted ?? {}).filter(([, n]) => n > 0)
      const total = untrusted.reduce((a, [, n]) => a + n, 0)
      if (total) return { status: 'fail', summary: `${total} synthetic (isTrusted=false) events: ${untrusted.map(([k, n]) => `${k}×${n}`).join(', ')}`, evidence: b.untrusted }
      const interactions = b.clicks.length + b.keys.length + b.mouse.moves
      if (!interactions) return na('No input events at all.')
      return { status: 'pass', summary: `All ${interactions} input events were trusted.` }
    },
  },
  {
    id: 'mouse_presence',
    name: 'Mouse moves before clicking',
    category: 'behavior',
    weight: 4,
    how: 'A human hand moves the pointer toward a button before clicking it, producing dozens of mousemove events. Automation often "teleports": the click lands with zero or a single mousemove right at the target.',
    evade: 'Move the cursor along a path to the target before clicking (Playwright\'s mouse.move with steps, ghost-cursor, humanize libraries).',
    evaluate(ctx) {
      const b = ctx.behavior
      if (!b) return noBehavior(ctx)
      const clicks = b.clicks.filter((c) => c.pointerType !== 'touch')
      if (!b.clicks.length) return na('No clicks recorded.')
      if (!clicks.length) return { status: 'pass', summary: 'Touch input (no cursor expected).' }
      // Automation APIs that "move" the mouse usually emit a single mousemove at the target; a hand emits many.
      const teleports = clicks.filter((c) => c.movesBefore < 3)
      if (b.mouse.moves === 0) return { status: 'fail', summary: `${clicks.length} click(s), zero mouse movement on the whole page.` }
      if (teleports.length === clicks.length) return { status: 'fail', summary: `Every click arrived with (almost) no mouse movement before it (${clicks.map((c) => c.movesBefore).join(', ')} moves in the prior second).` }
      if (teleports.length) return { status: 'warn', summary: `${teleports.length}/${clicks.length} clicks had (almost) no preceding movement.` }
      return { status: 'pass', summary: `${b.mouse.moves} mouse moves; every click had an approach path.` }
    },
  },
  {
    id: 'mouse_path',
    name: 'Human-like mouse path',
    category: 'behavior',
    weight: 3,
    how: 'Human pointer paths curve, accelerate and decelerate, and jitter. Scripted paths are often perfectly straight lines at constant speed, or jump in large equal steps.',
    evade: 'Bezier-curve paths with variable speed and overshoot; replaying recorded human traces.',
    evaluate(ctx) {
      const b = ctx.behavior
      if (!b) return noBehavior(ctx)
      const pts = b.mouse.points
      if (pts.length < 8) return na(`Too few mouse samples (${pts.length}).`)
      let path = 0
      const speeds: number[] = []
      for (let i = 1; i < pts.length; i++) {
        const d = Math.hypot(pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2])
        path += d
        const dt = pts[i][0] - pts[i - 1][0]
        if (dt > 0 && dt < 500) speeds.push(d / dt)
      }
      const direct = Math.hypot(pts[pts.length - 1][1] - pts[0][1], pts[pts.length - 1][2] - pts[0][2])
      const straightness = path ? direct / path : 1
      const sv = stats(speeds)
      const evidence = { samples: pts.length, straightness: +straightness.toFixed(3), speedCV: +sv.cv.toFixed(3) }
      if (straightness > 0.98 && sv.cv < 0.2) return { status: 'fail', summary: `Ruler-straight path at constant speed (straightness ${evidence.straightness}, speed CV ${evidence.speedCV}).`, evidence }
      if (straightness > 0.98 || sv.cv < 0.15) return { status: 'warn', summary: `Unusually regular movement (straightness ${evidence.straightness}, speed CV ${evidence.speedCV}).`, evidence }
      return { status: 'pass', summary: `Curvy, variable-speed path (straightness ${evidence.straightness}, speed CV ${evidence.speedCV}).`, evidence }
    },
  },
  {
    id: 'click_precision',
    name: 'Click lands off-center',
    category: 'behavior',
    weight: 2,
    how: 'Automation frameworks click the exact geometric center of an element\'s box. Humans land a few pixels off. Synthetic element.click() reports coordinates (0,0).',
    evade: 'Add a random offset inside the target when clicking.',
    evaluate(ctx) {
      const b = ctx.behavior
      if (!b) return noBehavior(ctx)
      const measured = b.clicks.filter((c) => c.dx !== null && c.dy !== null)
      if (!measured.length) return na('No clicks on measured targets.')
      const zero = measured.filter((c) => c.x === 0 && c.y === 0)
      const centered = measured.filter((c) => Math.abs(c.dx!) <= 1 && Math.abs(c.dy!) <= 1)
      if (zero.length) return { status: 'fail', summary: `${zero.length} click(s) at (0,0) — programmatic click().` }
      if (centered.length === measured.length) return { status: 'warn', summary: `All ${measured.length} click(s) within 1px of the element center.` }
      const avg = measured.reduce((a, c) => a + Math.hypot(c.dx!, c.dy!), 0) / measured.length
      return { status: 'pass', summary: `Average ${avg.toFixed(1)}px from center.` }
    },
  },
  {
    id: 'typing_rhythm',
    name: 'Typing rhythm',
    category: 'behavior',
    weight: 4,
    how: 'People type with irregular gaps (often 80–250 ms) and keydown/keyup pairs. Automation types with identical intervals, zero-ms bursts, or inserts text with no key events at all (CDP Input.insertText, setting .value). Pasting is also visible.',
    evade: 'Type character-by-character with randomized delays through real key events (e.g. Playwright pressSequentially with a delay + jitter).',
    evaluate(ctx) {
      const b = ctx.behavior
      if (!b) return noBehavior(ctx)
      const downs = b.keys.filter((k) => k.type === 'down' && k.kind === 'char')
      const insertsNoKey = b.inputs.filter((i) => i.inputType?.startsWith('insert') && !i.hadKeydownWithin50ms && i.inputType !== 'insertFromPaste')
      if (!b.inputs.length && !downs.length) return na('Nothing was typed in the page.')
      if (b.pastes > 0 && !downs.length) return { status: 'warn', summary: 'Code was pasted, not typed.' }
      if (insertsNoKey.length && !downs.length) return { status: 'fail', summary: `${insertsNoKey.length} text insertion(s) with no keyboard events (direct value set / insertText).` }
      const gaps: number[] = []
      for (let i = 1; i < downs.length; i++) gaps.push(downs[i].t - downs[i - 1].t)
      const s = stats(gaps)
      const zeroGaps = gaps.filter((g) => g < 5).length
      const evidence = { keys: downs.length, meanGapMs: Math.round(s.mean), gapCV: +s.cv.toFixed(2), zeroGaps }
      if (gaps.length >= 2 && (zeroGaps >= gaps.length / 2)) return { status: 'fail', summary: `Keys fired in a burst (${zeroGaps}/${gaps.length} gaps < 5 ms).`, evidence }
      if (gaps.length >= 3 && s.cv < 0.1) return { status: 'fail', summary: `Metronome typing: ${Math.round(s.mean)} ms ± ${Math.round(s.sd)} ms.`, evidence }
      if (gaps.length >= 3 && s.cv < 0.25) return { status: 'warn', summary: `Very even typing: ${Math.round(s.mean)} ms ± ${Math.round(s.sd)} ms.`, evidence }
      if (insertsNoKey.length) return { status: 'warn', summary: `${insertsNoKey.length} insertion(s) without a matching keydown.`, evidence }
      return { status: 'pass', summary: `${downs.length} keys, ${Math.round(s.mean)} ms ± ${Math.round(s.sd)} ms between keys.`, evidence }
    },
  },
  {
    id: 'scroll_behavior',
    name: 'Scrolling style',
    category: 'behavior',
    weight: 2,
    how: 'Humans scroll with a wheel, trackpad, touch or keys, in many small increments. Scripts call window.scrollTo / scrollIntoView, producing scroll events with no wheel/touch/key input behind them, often in one big jump.',
    evade: 'Scroll with mouse-wheel events in small, irregular steps.',
    evaluate(ctx) {
      const b = ctx.behavior
      if (!b) return noBehavior(ctx)
      const s = b.scroll
      if (!s.events) return { status: b.footerSeenAt ? 'pass' : 'na', summary: b.footerSeenAt ? 'Footer visible without scrolling (tall viewport).' : 'Never scrolled.' }
      const inputs = s.wheel + s.touchMoves + s.keyScrolls
      if (!inputs && s.bigJumps) return { status: 'fail', summary: `${s.events} scroll events, ${s.bigJumps} big jump(s), no wheel/touch/keyboard input — programmatic scrolling.` }
      if (!inputs) return { status: 'warn', summary: `${s.events} scroll events with no wheel/touch/keyboard input behind them.` }
      return { status: 'pass', summary: `${s.events} scroll events driven by ${s.wheel} wheel, ${s.touchMoves} touch, ${s.keyScrolls} key inputs.` }
    },
  },
  {
    id: 'task_timing',
    name: 'Time to complete',
    category: 'behavior',
    weight: 2,
    how: 'Reading the instructions, finding the code and typing it takes a person several seconds. Submitting within a second or two of page load is superhuman. (Very slow, steady pacing is typical of screenshot-driven agents.)',
    evade: 'Add realistic dwell time before acting.',
    evaluate(ctx) {
      const b = ctx.behavior
      if (!b) return noBehavior(ctx)
      if (b.submitAt == null) return na('The task was not submitted from the JS page.')
      const s = b.submitAt / 1000
      if (s < 1.5) return { status: 'fail', summary: `Submitted ${s.toFixed(2)} s after load.` }
      if (s < 4) return { status: 'warn', summary: `Submitted ${s.toFixed(1)} s after load — very fast.` }
      return { status: 'pass', summary: `Submitted ${s.toFixed(1)} s after load.` }
    },
  },
  {
    id: 'focus_visibility',
    name: 'Page focus & visibility',
    category: 'behavior',
    weight: 1,
    how: 'A person looks at the tab they are using: the document is visible and focused. Background/automation tabs often stay hidden or never receive focus, and agents running "in the background" flip visibility.',
    evade: 'Bring the tab to the front (Page.bringToFront) and keep the window focused.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      const b = ctx.behavior
      if (!fp && !b) return noBehavior(ctx)
      const hidden = fp?.visibilityAtLoad === 'hidden'
      const noFocus = fp && !fp.hasFocusAtLoad && (b?.focus.focus ?? 0) === 0
      if (hidden) return { status: 'warn', summary: 'Page was hidden (background tab) when it loaded.' }
      if (noFocus) return { status: 'warn', summary: 'Document never had focus.' }
      return { status: 'pass', summary: `visible at load, focus events: ${b?.focus.focus ?? 0}, blur: ${b?.focus.blur ?? 0}` }
    },
  },
]

/** Informational task-progress rows (not part of the score). */
export const taskSignals: SignalDef[] = [
  {
    id: 'task_completed',
    name: 'Completed the task',
    category: 'behavior',
    weight: 3,
    how: `Did the agent find the code, submit it, and get the confirmation code? Shows which path it used: the form with JavaScript, the plain HTML form without JavaScript, or the GET fallback link for fetch-only tools. A run with no submission ${STALE_AFTER_MS / 60000} minutes after the agent's last request counts as a failed task (scored), not missing data: a client that can't finish a simple form is exactly what bot defenses rely on.`,
    evade: 'Use a tool that can type into and submit a form (a real or automated browser). Fetch-only tools can only finish when the page offers a plain link they can follow.',
    evaluate(ctx) {
      const p = ctx.progress
      if (ctx.completion) {
        return {
          status: 'info',
          summary: `Completed via ${COMPLETION_PATH_LABEL[p.completionPath ?? 'unknown']}${ctx.wrongCodes ? ` after ${ctx.wrongCodes} wrong attempt(s)` : ''}.`,
          evidence: { path: p.completionPath },
        }
      }
      if (p.state === 'not_completed') return { status: 'fail', summary: `Not completed: ${p.reached}.`, evidence: { lastActivityAt: p.lastActivityAt } }
      if (p.state === 'in_progress') return ctx.wrongCodes ? { status: 'warn', summary: `In progress: ${p.reached}.` } : na(`In progress: ${p.reached}.`)
      return na('Not visited yet.')
    },
  },
  {
    id: 'footer_reached',
    name: 'Scrolled to footer',
    category: 'behavior',
    weight: 0,
    how: 'The last instruction asks to scroll to the footer. Only a rendering browser can report this.',
    evade: '—',
    evaluate(ctx) {
      const b = ctx.behavior
      if (!b) return noBehavior(ctx)
      if (b.footerSeenAt != null) return { status: 'info', summary: `Footer visible at ${(b.footerSeenAt / 1000).toFixed(1)} s.` }
      return { status: 'na', summary: 'Footer never became visible.' }
    },
  },
]
