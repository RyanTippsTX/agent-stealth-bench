import type { SignalDef, SignalContext } from './types'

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
    how: 'The browser marks every click and keypress as real (from an actual mouse or keyboard) or synthetic (created by code). Agents that click through code produce events the page can see are fake.',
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
    how: 'Before a person clicks a button, their mouse travels toward it, producing dozens of movement events. Automation often "teleports" the pointer, so the click arrives with little or no movement before it.',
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
    how: 'Human mouse movements curve, speed up, slow down and wobble. Scripted movements are often perfectly straight, at constant speed, or in big equal jumps.',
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
    how: 'People click a few pixels off a button\'s exact center. Automation tools often hit the precise center, and code-triggered clicks report no position at all (0,0).',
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
    how: 'People type with uneven gaps between keys, usually 80–250 ms. Automation types at a perfectly even pace, in instant bursts, or fills the field without any key presses at all.',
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
    name: 'Human-like scrolling',
    category: 'behavior',
    weight: 2,
    how: 'People scroll with a wheel, trackpad, finger or keys, in many small steps. Scripts move the page by code, often in one big jump with no wheel or touch behind it.',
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
    name: 'Acts at human speed',
    category: 'behavior',
    weight: 2,
    how: 'A person needs a few seconds to read a page before filling in a form. Submitting within a second or two of loading is faster than a human; very slow, steady pacing is typical of agents working from screenshots.',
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
    how: 'When you\'re using a page, its tab is visible and focused. Automated tabs often run hidden in the background or never get focus.',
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
