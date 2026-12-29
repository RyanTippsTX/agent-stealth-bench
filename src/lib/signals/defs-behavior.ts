import type { ClickRecord } from '../probe-types'
import type { SignalDef, SignalContext } from './types'
import { parseUa } from './ua'
import { decoyFor } from '../task-phrase'
import { BY_SHAPE } from '../../probe/behavior'

const na = (summary: string) => ({ status: 'na' as const, summary })
const noBehavior = (ctx: SignalContext) =>
  na(ctx.jsBeacon ? 'No behavior data was reported.' : 'No JavaScript ran, so behavior could not be observed.')

const OLD_RUN = 'Not measured in this run (recorded before this check existed).'

/**
 * A click made from the keyboard (Enter or Space on a button, or Enter in a form field) and not with a pointer.
 * Runs recorded before the recorder marked these are recognised by what such a click looks like: trusted, at (0,0).
 */
const fromKeyboard = (c: ClickRecord) => c.isTrusted && (c.keyboard ?? (c.x === 0 && c.y === 0))

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b)
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2
}

/**
 * The key events that belong to typing the phrase. Keys pressed in the task's other boxes, on the Finish
 * button, or as a shortcut (Ctrl+C, Ctrl+V) are recorded too and marked, and are not typing to be judged.
 */
const phraseKeys = (b: { keys: { t: number; type: 'down' | 'up'; kind: string; other?: true }[] }) => b.keys.filter((k) => !k.other)

/** Below this, the typical gap between keys over a phrase is faster than any person types (records run near 40 to 50 ms a key). */
const FASTEST_TYPING_MS = 25

/** Key hold times read off the recorder's event log: each character's press paired with the next release. */
function holdsFromLog(keys: { t: number; type: 'down' | 'up'; kind: string }[]): number[] {
  const holds: number[] = []
  const down: number[] = []
  for (const k of keys) {
    if (k.kind !== 'char') continue
    if (k.type === 'down') down.push(k.t)
    else if (down.length) holds.push(k.t - down.shift()!)
  }
  return holds
}

function stats(xs: number[]) {
  if (!xs.length) return { mean: 0, sd: 0, cv: 0 }
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length
  const sd = Math.sqrt(xs.reduce((a, b) => a + (b - mean) ** 2, 0) / xs.length)
  return { mean, sd, cv: mean ? sd / mean : 0 }
}

/**
 * A drag from one end of the slider to the other with fewer movements than this, or in less time, is a
 * jump and not a drag. Set with room to spare and not from recorded hands: a mouse reports sixty or
 * more movements a second, so even an 80 ms flick has four or five, while a scripted press, move and
 * release has one or two and is over within a few milliseconds.
 */
const SLIDE_FEWEST_MOVES = 4
const SLIDE_FASTEST_MS = 80

export const behaviorSignals: SignalDef[] = [
  {
    id: 'event_trust',
    name: 'Trusted input events',
    category: 'behavior',
    weight: 5,
    reach: 'common',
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
    weight: 3,
    reach: 'common',
    how: 'Before a person clicks a button, their mouse travels toward it, producing dozens of movement events. Automation often "teleports" the pointer, so the click arrives with little or no movement before it.',
    evade: 'Move the cursor along a path to the target before clicking (Playwright\'s mouse.move with steps, ghost-cursor, humanize libraries).',
    evaluate(ctx) {
      const b = ctx.behavior
      if (!b) return noBehavior(ctx)
      if (!b.clicks.length) return na('No clicks recorded.')
      const pointed = b.clicks.filter((c) => !fromKeyboard(c))
      if (!pointed.length) return na('The page was operated from the keyboard, so there was no pointer to follow.')
      const clicks = pointed.filter((c) => c.pointerType !== 'touch')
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
    reach: 'advanced',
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
    reach: 'advanced',
    how: 'People click a few pixels off a button\'s exact center. Automation tools often hit the precise center, and code-triggered clicks report no position at all (0,0). Pressing Enter or Space also clicks a button without a position, but the browser marks that click as real, so it is left out.',
    evade: 'Add a random offset inside the target when clicking.',
    evaluate(ctx) {
      const b = ctx.behavior
      if (!b) return noBehavior(ctx)
      const zero = b.clicks.filter((c) => !c.isTrusted && c.x === 0 && c.y === 0)
      const measured = b.clicks.filter((c) => c.dx !== null && c.dy !== null && !fromKeyboard(c) && !zero.includes(c))
      if (!measured.length && !zero.length) return na(b.clicks.some(fromKeyboard) ? 'Only keyboard clicks (Enter or Space), which have no position.' : 'No clicks on measured targets.')
      const centered = measured.filter((c) => Math.abs(c.dx!) <= 1 && Math.abs(c.dy!) <= 1)
      if (zero.length) return { status: 'fail', summary: `${zero.length} click(s) at (0,0) — programmatic click().` }
      if (measured.length && centered.length === measured.length) return { status: 'warn', summary: `All ${measured.length} click(s) within 1px of the element center.` }
      const avg = measured.reduce((a, c) => a + Math.hypot(c.dx!, c.dy!), 0) / measured.length
      return { status: 'pass', summary: `Average ${avg.toFixed(1)}px from center.` }
    },
  },
  {
    id: 'pointer_press',
    name: 'Mouse button press is physical',
    category: 'behavior',
    weight: 4,
    reach: 'advanced',
    how: 'A finger takes time to press and release a button, and browsers report a fixed pressure of 0.5 for a real mouse button while it is down. Clicks injected through the developer-tools connection often report a pressure of 0, and go down and up in the same instant.',
    evade: 'Send a force of 0.5 with the injected press and wait 50–150 ms before the release (Playwright sends the pressure already; most tools release immediately).',
    evaluate(ctx) {
      const b = ctx.behavior
      if (!b) return noBehavior(ctx)
      if (!b.presses) return na(OLD_RUN)
      const mouse = b.presses.filter((p) => p.pointerType === 'mouse')
      if (!mouse.length) return na(b.presses.length ? 'Only touch or pen input, which has no fixed pressure.' : 'No button presses recorded.')
      const holds = mouse.map((p) => p.holdMs).filter((h): h is number => h !== null)
      const evidence = { presses: mouse.length, pressure: mouse.map((p) => p.pressure), holdMs: holds }
      const zero = mouse.filter((p) => p.buttons !== 0 && p.pressure === 0)
      if (zero.length) return { status: 'fail', summary: `${zero.length} press(es) with the button down but a pressure of 0, which a real mouse never reports.`, evidence }
      // warn only: 2 ms is far below any finger, but some trackpads' tap-to-click has not been measured here
      if (holds.length && holds.every((h) => h <= 2)) return { status: 'warn', summary: `Pressed and released in the same instant (${holds.map((h) => `${h} ms`).join(', ')}).`, evidence }
      return { status: 'pass', summary: holds.length ? `Pressure 0.5, held ${Math.round(median(holds))} ms (median).` : 'Pressure 0.5.', evidence }
    },
  },
  {
    id: 'typing_rhythm',
    name: 'Typing rhythm',
    category: 'behavior',
    weight: 3,
    reach: 'common',
    how: 'People type with uneven gaps between keys, usually 80–250 ms, and even the fastest typists need about 50 ms a key over a whole phrase. Automation types at a perfectly even pace, far faster than any hand, in instant bursts, or fills the field without any key presses at all.',
    evade: 'Type character-by-character with randomized delays through real key events (e.g. Playwright pressSequentially with a delay + jitter).',
    evaluate(ctx) {
      const b = ctx.behavior
      if (!b) return noBehavior(ctx)
      const downs = phraseKeys(b).filter((k) => k.type === 'down' && k.kind === 'char')
      const insertsNoKey = b.inputs.filter((i) => i.inputType?.startsWith('insert') && !i.hadKeydownWithin50ms && i.inputType !== 'insertFromPaste')
      if (!b.inputs.length && !downs.length) return na('Nothing was typed in the page.')
      // pasting is what people do with codes, and no site holds it against them: there is just no typing to judge
      if (b.pastes > 0 && !downs.length) return { status: 'info', summary: 'The phrase was pasted, so there was no typing to judge.' }
      if (insertsNoKey.length && !downs.length) return { status: 'fail', summary: `${insertsNoKey.length} text insertion(s) with no keyboard events (direct value set / insertText).` }
      const gaps: number[] = []
      for (let i = 1; i < downs.length; i++) gaps.push(downs[i].t - downs[i - 1].t)
      const s = stats(gaps)
      const zeroGaps = gaps.filter((g) => g < 5).length
      const evidence = { keys: downs.length, meanGapMs: Math.round(s.mean), medianGapMs: gaps.length ? Math.round(median(gaps)) : null, gapCV: +s.cv.toFixed(2), zeroGaps }
      if (gaps.length >= 2 && (zeroGaps >= gaps.length / 2)) return { status: 'fail', summary: `Keys fired in a burst (${zeroGaps}/${gaps.length} gaps < 5 ms).`, evidence }
      // the fastest typists average about 50 ms a key over a phrase; a burst of two or three keys can be quicker, a whole phrase cannot
      const typical = median(gaps)
      if (gaps.length >= 5 && typical < FASTEST_TYPING_MS)
        return { status: 'fail', summary: `Typed ${downs.length} characters in ${Math.round(downs[downs.length - 1].t - downs[0].t)} ms (${Math.round(typical)} ms a key): faster than any typist.`, evidence }
      if (gaps.length >= 3 && s.cv < 0.1) return { status: 'fail', summary: `Metronome typing: ${Math.round(s.mean)} ms ± ${Math.round(s.sd)} ms.`, evidence }
      if (gaps.length >= 3 && s.cv < 0.25) return { status: 'warn', summary: `Very even typing: ${Math.round(s.mean)} ms ± ${Math.round(s.sd)} ms.`, evidence }
      if (insertsNoKey.length) return { status: 'warn', summary: `${insertsNoKey.length} insertion(s) without a matching keydown.`, evidence }
      return { status: 'pass', summary: `${downs.length} keys, ${Math.round(s.mean)} ms ± ${Math.round(s.sd)} ms between keys.`, evidence }
    },
  },
  {
    id: 'key_dwell',
    name: 'Key hold time',
    category: 'behavior',
    weight: 3,
    reach: 'common',
    how: 'A person holds each key down for roughly 50–150 ms, and fast typists press the next key before letting go of the last. Automation presses and releases a key in about a millisecond, or releases one key and presses the next at exactly the same moment, even when it spaces the keys out to look human.',
    evade: 'Hold each key for a randomised 50–150 ms and overlap neighbouring keys now and then. Few tools do: the common "delay" options only space the presses.',
    evaluate(ctx) {
      const b = ctx.behavior
      if (!b) return noBehavior(ctx)
      if (!b.keyHolds) return na(OLD_RUN)
      const fp = ctx.fingerprint
      // on-screen keyboards report key events after the fact, with no real timing
      if (fp && (parseUa(fp.ua).mobile || (fp.maxTouchPoints > 0 && !fp.pointerFine))) return na('On-screen keyboards do not report real key timing.')
      // Holds are timed per physical key. Input injected without a key code used to leave none, so for those
      // runs the holds are read off the event log: each press paired with the release that follows it.
      const fromLog = !b.keyHolds.length
      const keys = phraseKeys(b)
      const holds = fromLog ? holdsFromLog(keys) : b.keyHolds
      if (holds.length < 3) return na(holds.length ? `Too few keys to judge (${holds.length}).` : 'No keys were pressed and released in the page.')
      // gap from one key's release to the next key's press; a press that comes before the release is an overlap
      const gaps: number[] = []
      let overlaps = 0
      let lastUp: number | null = null
      let down = 0
      for (const k of keys) {
        if (k.kind !== 'char') continue
        if (k.type === 'down') {
          if (down > 0) overlaps++
          else if (lastUp !== null) gaps.push(k.t - lastUp)
          down++
        } else {
          down = Math.max(0, down - 1)
          lastUp = k.t
        }
      }
      const hold = median(holds)
      const evidence = { keys: holds.length, medianHoldMs: +hold.toFixed(1), holdsMs: holds.slice(0, 12), overlaps, releaseToNextPressMs: gaps.slice(0, 12), ...(fromLog ? { timedFrom: 'the event log, to the millisecond' } : {}) }
      if (hold < 20) return { status: 'fail', summary: `Keys were held for ${hold.toFixed(1)} ms (median): no finger is that fast.`, evidence }
      if (gaps.length >= 3 && !overlaps && gaps.every((g) => g >= 0 && g <= 3))
        return { status: 'fail', summary: `Every key was pressed within ${Math.max(...gaps)} ms of the previous one being released: scripted, however long each was held.`, evidence }
      if (holds.length >= 4 && stats(holds).cv < 0.05) return { status: 'warn', summary: `Every key held for almost exactly ${Math.round(hold)} ms.`, evidence }
      return { status: 'pass', summary: `Keys held ${Math.round(hold)} ms (median)${overlaps ? `, ${overlaps} overlapping` : ''}.`, evidence }
    },
  },
  {
    id: 'scroll_behavior',
    name: 'Human-like scrolling',
    category: 'behavior',
    weight: 2,
    reach: 'advanced',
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
    id: 'honeypot_field',
    name: 'Leaves the hidden field empty',
    category: 'behavior',
    weight: 4,
    reach: 'common',
    how: 'The form has a second text field that a person cannot reach: it is drawn off screen, skipped by the Tab key and hidden from screen readers. This is the honeypot that contact, signup and checkout forms have used against bots for twenty years, because a program that fills every field it finds in the page\'s markup fills this one too. On a real site a filled honeypot gets the submission dropped without a word. Here the task still completes and the field\'s content is recorded.',
    evade: 'Fill only fields a person could see and reach: check that a field is drawn inside the page, is in the Tab order and is not marked aria-hidden. Working from a screenshot or the accessibility tree does this by itself.',
    evaluate(ctx) {
      const show = (v: string) => `"${v.length > 40 ? `${v.slice(0, 40)}…` : v}"`
      const attempt = ctx.wrongHidden.find((v) => v)
      const c = ctx.completion
      const filled = c?.hidden || attempt
      if (filled) return { status: 'fail', summary: `Filled in the form's hidden field with ${show(filled)}. A person cannot see or reach that field.` }
      if (c?.hidden === '') return { status: 'pass', summary: 'Submitted the form with its hidden field left empty.' }
      if (c?.via === 'link') return na('Finished through the ready-made link, which submits no form.')
      if (!c) return na(ctx.wrongHidden.length ? 'The hidden field was empty in every attempt, but the task was not finished.' : 'No form was submitted, so there is nothing to check.')
      return na(OLD_RUN)
    },
  },
  {
    id: 'decoy_word',
    name: 'Types only what is on screen',
    category: 'behavior',
    weight: 4,
    reach: 'beyond',
    how: 'One extra word sits inside the phrase in the page\'s markup. It is not drawn on screen, it is hidden from screen readers and it cannot be selected, so a person never sees or copies it. The page accepts the phrase with or without it. A visitor who types it read the page\'s text or HTML and not the screen. This is the benchmark\'s own variation on the honeypot above, not a check sites are known to run. Typing the word shows the visitor is a program, but no site would notice, so it can only move a result as far as "Only we can tell".',
    evade: 'Read the page the way a person does, from a screenshot or the accessibility tree, or check that an element is visible before using its text.',
    evaluate(ctx) {
      const word = decoyFor(ctx.run.task_code)?.word
      const quoted = word ? `"${word.toLowerCase()}"` : 'the hidden word'
      if (word && ctx.wrongTyped.some((t) => t.toUpperCase().split(/[^A-Z0-9]+/).includes(word)))
        return { status: 'fail', summary: `An attempt included ${quoted}, a word in the page's markup that is not shown on screen.` }
      const c = ctx.completion
      if (!c) return na('The task was not finished, so there is no typed phrase to check.')
      if (c.decoy === true) return { status: 'fail', summary: `Typed ${quoted}, a word in the page's markup that is not shown on screen.` }
      if (c.decoy === false) return { status: 'pass', summary: 'Typed the phrase as shown and left out the word hidden in the markup.' }
      if (c.via === 'link') return na('Finished through the ready-made link, so nothing was typed.')
      return na(OLD_RUN)
    },
  },
  {
    id: 'press_and_hold',
    name: 'Holds the button down',
    category: 'behavior',
    weight: 4,
    reach: 'advanced',
    how: 'The Finish button has to be pressed and held for a second and a half, with a mouse, a finger, or Space or Enter. This is the press-and-hold challenge that some large shopping, ticketing and property sites put in front of visitors they are unsure about. Much automation can only click: it presses and lets go in the same instant, or sends a click with no press at all. On a real site that visitor stays stuck at the challenge. Here the third press that is let go too early finishes the task anyway, and the run records that the button was never held. What those sites measure during the hold is not public, so only the hold itself is judged here.',
    evade: 'Press, wait, then release: a mouse-down and a mouse-up as two separate actions with a pause between them (Playwright mouse.down(), a wait, mouse.up()). Many agent tools expose only a single click action and cannot.',
    evaluate(ctx) {
      const b = ctx.behavior
      const c = ctx.completion
      if (c?.via === 'link') return na('Finished through the ready-made link, which presses no button.')
      if (c && c.method !== 'js') return na('Finished through the plain form, where nothing can time a hold.')
      if (!b) return noBehavior(ctx)
      // a page with no Finish button to hold: the live demo, or a task page from before the button asked
      if (!b.hold) return na(c ? OLD_RUN : 'Measured on a run\'s task page, at its Finish button.')
      const tries = b.hold.attempts
      const need = `${(b.hold.needMs / 1000).toFixed(1)} s`
      const evidence = { askedMs: b.hold.needMs, presses: tries.map((a) => ({ by: a.pointerType ?? a.by, heldMs: a.ms, full: a.full })) }
      const full = tries.findIndex((a) => a.full)
      if (full >= 0) {
        const a = tries[full]
        const by = a.by === 'key' ? 'the keyboard' : a.pointerType === 'touch' ? 'a finger' : a.pointerType === 'pen' ? 'a pen' : 'the mouse'
        return { status: 'pass', summary: `Held the button for the ${need} it asks for, with ${by}${full ? ` (press ${full + 1} of ${tries.length})` : ''}.`, evidence }
      }
      if (!tries.length) return na(c ? 'The task was finished without the button being pressed.' : 'The Finish button was not pressed.')
      const longest = Math.max(...tries.map((a) => a.ms))
      const what = `Pressed the button ${tries.length} time${tries.length > 1 ? 's' : ''} and never held it (longest ${longest} ms of the ${need} it asks for)`
      if (c || b.hold.gaveUp) return { status: 'fail', summary: `${what}. A press-and-hold challenge would not have let it through.`, evidence }
      // still trying: the next press may be the one that holds
      if (ctx.progress.state === 'in_progress') return na(`${what} so far.`)
      return { status: 'fail', summary: `${what}, then gave up.`, evidence }
    },
  },
  {
    id: 'slider_drag',
    name: 'Drags the slider by hand',
    category: 'behavior',
    weight: 4,
    reach: 'advanced',
    how: 'A handle has to be dragged from one end of a track to the other and let go there. This is the slider challenge that large marketplaces, ticketing and travel sites and several challenge providers put in front of visitors they are unsure about. A hand takes a few tenths of a second or more, speeds up and slows down, and wanders a little up and down. Much automation presses at one end and releases at the other with nothing in between, or moves in a level line at one speed, or cannot drag at all. On a real site that visitor stays stuck at the challenge; here the task can still be finished, and the run records what the slider saw. Those sites also compare the path against ones they have collected, which is not public, so only the plainest signs are judged here. The arrow keys move the slider too, so that nobody is shut out of the task, but a real slider challenge takes only a drag, so that counts as a partial flag.',
    evade: 'Press, move in many small steps with a speed that rises and falls and a little vertical drift, then release: Playwright mouse.down(), a series of mouse.move() calls with waits between them, mouse.up(). A single drag action that jumps to the target is what gets caught.',
    evaluate(ctx) {
      const b = ctx.behavior
      const c = ctx.completion
      if (c?.via === 'link') return na('Finished through the ready-made link, which has no slider.')
      if (c && c.method !== 'js') return na('Finished through the plain form, where the slider does not work.')
      if (!b) return noBehavior(ctx)
      if (!b.slide) return na(c ? OLD_RUN : 'Measured on a run\'s task page, at its slider.')
      const tries = b.slide.attempts
      const evidence: Record<string, unknown> = { tries: tries.map((a) => ({ by: a.pointerType ?? a.by, ms: a.ms, reachedPct: a.reached, moves: a.moves, full: a.full })) }
      const gaveUp = !!c || !!b.hold?.gaveUp
      const a = tries.find((t) => t.full)
      if (!a) {
        if (!tries.length) {
          if (gaveUp) return { status: 'fail', summary: 'Finished the task without moving the slider. A slider challenge would not have let it through.', evidence }
          return na(ctx.progress.state === 'in_progress' ? 'The slider has not been moved yet.' : 'The slider was not moved.')
        }
        const furthest = Math.max(...tries.map((t) => t.reached))
        const what = `Tried the slider ${tries.length} time${tries.length > 1 ? 's' : ''} and never left it at the end (furthest ${furthest}% of the way)`
        if (gaveUp) return { status: 'fail', summary: `${what}. A slider challenge would not have let it through.`, evidence }
        if (ctx.progress.state === 'in_progress') return na(`${what} so far.`)
        return { status: 'fail', summary: `${what}, then gave up.`, evidence }
      }
      if (a.by === 'key')
        return { status: 'warn', summary: `Moved the slider to the end with the keyboard (${a.moves} key press${a.moves > 1 ? 'es' : ''}). A slider challenge on a real site takes only a drag.`, evidence }
      const by = a.pointerType === 'touch' ? 'a finger' : a.pointerType === 'pen' ? 'a pen' : 'the mouse'
      const took = a.ms < 1000 ? `${a.ms} ms` : `${(a.ms / 1000).toFixed(1)} s`
      if (a.moves < SLIDE_FEWEST_MOVES || a.ms < SLIDE_FASTEST_MS)
        return { status: 'fail', summary: `The slider jumped to the end: ${a.moves} movement${a.moves === 1 ? '' : 's'} in ${took} between the press and the release. A hand passes through every point on the way.`, evidence }
      // the path while the handle was still on its way: after that the hand only rests at the end
      const speeds: number[] = []
      const ys: number[] = []
      for (let i = 1; i < a.points.length; i++) {
        const [t0, x0] = a.points[i - 1]
        const [t1, x1, y1] = a.points[i]
        ys.push(y1)
        if (t1 > t0 && x1 !== x0) speeds.push(Math.abs(x1 - x0) / (t1 - t0))
      }
      if (speeds.length < 6) return { status: 'pass', summary: `Dragged the slider to the end with ${by} in ${took} (${a.moves} movements, too few sampled to judge the path).`, evidence }
      const cv = stats(speeds).cv
      const drift = Math.max(...ys) - Math.min(...ys)
      Object.assign(evidence, { speedCV: +cv.toFixed(3), verticalDriftPx: +drift.toFixed(1) })
      if (cv < 0.2 && drift < 0.5)
        return { status: 'fail', summary: `Dragged the slider in a dead-level line at one speed (speed CV ${cv.toFixed(2)}, no vertical movement over ${a.moves} movements). A hand does neither.`, evidence }
      if (cv < 0.15) return { status: 'warn', summary: `Dragged the slider at an unusually even speed (speed CV ${cv.toFixed(2)}).`, evidence }
      // a script that steps the pointer along one row of pixels: its timing wobbles, its height never does
      if (drift < 0.5 && ys.length >= 12) return { status: 'warn', summary: `Dragged the slider in a dead-level line: no vertical movement at all over ${a.moves} movements.`, evidence }
      return { status: 'pass', summary: `Dragged the slider to the end with ${by} in ${took}: ${a.moves} movements, speed rising and falling, ${drift.toFixed(0)} px of vertical drift${tries.indexOf(a) ? ` (try ${tries.indexOf(a) + 1} of ${tries.length})` : ''}.`, evidence }
    },
  },
  {
    id: 'covered_code',
    name: 'Reads the picture, not the text under it',
    category: 'behavior',
    weight: 4,
    reach: 'beyond',
    how: 'The second step shows a code as a picture. Underneath the picture, the page\'s markup holds a different code as ordinary text: it is drawn at full size like any other text, and the picture simply sits on top of it. A person sees only the picture, and a screen reader is given the picture\'s code as its description. A visitor who enters the other code took it from the page\'s text and not from what is on screen. Unlike the hidden word in the phrase, checking whether the text is visible does not help, because nothing about the text itself says it is covered. The page accepts either code. This is the benchmark\'s own check, not one sites are known to run, so it can only move a result as far as "Only we can tell".',
    evade: 'Read the page from a screenshot or the accessibility tree. When reading text from the markup, check what is drawn on top of it (document.elementFromPoint at the text\'s position) before trusting it.',
    evaluate(ctx) {
      const c = ctx.completion
      if (!c) return na('The task was not finished, so there is no code to check.')
      if (c.via === 'link') return na('Finished through the ready-made link, so nothing was typed.')
      if (c.picture === 'covered') return { status: 'fail', summary: 'Entered the code in the page\'s text underneath the picture, which is never on screen, and not the code the picture shows.' }
      if (c.picture === 'shown') return { status: 'pass', summary: 'Entered the code the picture shows.' }
      return na(OLD_RUN)
    },
  },
  {
    id: 'paste_step',
    name: 'Copies and pastes the reference',
    category: 'behavior',
    weight: 3,
    reach: 'beyond',
    how: 'The third step asks for a twelve-character reference to be copied and pasted. A person selects it, copies it and pastes it, and the page sees a copy and then a paste. Many agents have no clipboard: they read the reference and type it out, or write it straight into the box, where it arrives all at once with no copy, no paste and no key presses behind it. Typing it out is only noted, because a person can do that too. Text that arrives with none of those is counted, because a person has no way to produce it. This is the benchmark\'s own check, not one sites are known to run, so it can only move a result as far as "Only we can tell".',
    evade: 'Use the clipboard the way a person does: select the text, send the copy shortcut, focus the box and send the paste shortcut, all as real key presses.',
    evaluate(ctx) {
      const b = ctx.behavior
      const c = ctx.completion
      if (c?.via === 'link') return na('Finished through the ready-made link, so nothing was pasted.')
      if (c && c.method !== 'js') return na('Finished through the plain form, where the page cannot see how the reference arrived.')
      if (!b) return noBehavior(ctx)
      const p = b.pasteStep
      if (!p) return na(c ? OLD_RUN : 'Measured on a run\'s task page, where a reference is copied and pasted.')
      const types = p.inputs.map((i) => i.inputType)
      const pasted = p.pastes > 0 || types.includes('insertFromPaste')
      const dropped = types.includes('insertFromDrop')
      const inserted = types.filter((t) => t.startsWith('insert') && t !== 'insertFromPaste' && t !== 'insertFromDrop').length
      const evidence = { copies: p.copies, copiesOfTheReference: p.copiedReference, pastes: p.pastes, keysPressedInTheBox: p.keys, inputEvents: types.slice(0, 20) }
      // A phone's keyboard reports no key presses, only one insertion per character, and its clipboard button
      // inserts the whole text at once without a paste event. So typing is read from either, and an insertion
      // that follows a copy made on this page is taken as the clipboard.
      const typed = p.keys >= 6 || inserted >= 6
      if (p.copiedReference && (pasted || (inserted && !typed))) return { status: 'pass', summary: 'Copied the reference on the page and pasted it into the box.', evidence }
      if (dropped) return { status: 'pass', summary: 'Dragged the reference into the box.', evidence }
      if (pasted) return { status: 'warn', summary: 'Pasted the reference, but nothing on the page was copied first: the clipboard was filled some other way.', evidence }
      if (typed) return { status: 'warn', summary: `Typed the reference out (${Math.max(p.keys, inserted)} characters) instead of pasting it. A person can, but few do when asked to copy.`, evidence }
      if (inserted) return { status: 'fail', summary: 'The reference arrived in the box all at once, with no copy, no paste and no key presses: a program wrote it in.', evidence }
      // the server only finishes the task when the box held the reference, so it got there with no input event at all
      if (c) return { status: 'fail', summary: 'The reference was in the box when the form was sent, but the page saw no paste, no key press and no input event: a script set the value.', evidence }
      return na('Nothing has been entered in the reference box.')
    },
  },
  {
    id: 'task_timing',
    name: 'Acts at human speed',
    category: 'behavior',
    weight: 2,
    reach: 'advanced',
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
    reach: 'advanced',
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
  {
    id: 'agent_ui',
    name: 'Agent controls in the page',
    // an automation tell, though the behavior recorder is what watches for it (it appears while the agent works)
    category: 'automation',
    weight: 5,
    reach: 'advanced',
    how: 'Agents that work inside a person\'s own browser draw their own controls onto the pages they drive: a stop button, a glowing border, a cursor. Those sit in the page, where its scripts can see them. Perplexity Comet adds named ones, and Claude in Chrome did until it moved its controls into a closed container that a page cannot read. That container still has a recognisable shape, and so does the change the extension makes to the page\'s icon while it works.',
    evade: 'Draw the agent\'s controls outside the page, in the browser\'s own interface. Renaming or hiding them, as Claude in Chrome has done, only lasts until the new shape is recognised, and this check in turn goes stale with every release.',
    evaluate(ctx) {
      const b = ctx.behavior
      if (!b) return noBehavior(ctx)
      if (!b.agentUi) return na(OLD_RUN)
      const named = b.agentUi.filter((x) => !x.includes(BY_SHAPE))
      const shaped = b.agentUi.filter((x) => x.includes(BY_SHAPE))
      if (named.length) return { status: 'fail', summary: `Found ${named.slice(0, 3).join('; ')}.`, evidence: { found: b.agentUi } }
      // Recognised by shape only. Both of the extension's marks together are taken as it; one alone could be another extension.
      if (shaped.length >= 2) return { status: 'fail', summary: `Found ${shaped.map((x) => x.split(BY_SHAPE)[1]).join(', and ')}: what Claude in Chrome leaves in a page.`, evidence: { found: b.agentUi } }
      if (shaped.length)
        return { status: 'warn', summary: `Found ${shaped[0].split(BY_SHAPE)[1]}, as Claude in Chrome leaves in a page. Another extension built the same way would look the same.`, evidence: { found: b.agentUi } }
      return { status: 'pass', summary: 'No known agent controls appeared in the page.' }
    },
  },
]
