import type { ClickRecord } from '../probe-types'
import type { SignalDef, SignalContext } from './types'
import { parseUa } from './ua'
import { decoyFor } from '../task-phrase'
import { BY_SHAPE } from '../../probe/behavior'

const na = (summary: string) => ({ status: 'na' as const, summary })
const noBehavior = (ctx: SignalContext) =>
  na(ctx.jsBeacon ? 'No behavior data was reported.' : 'No behavior reading or JavaScript check-in was recorded.')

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

/** Benchmark threshold for short gaps across a phrase, not a physical limit. */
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

/** These cutoffs were tried with scripts. The project notes report no calibration on human drags. */
const SLIDE_FEWEST_MOVES = 4
const SLIDE_FASTEST_MS = 80

export const behaviorSignals: SignalDef[] = [
  {
    id: 'event_trust',
    name: 'Trusted input events',
    category: 'behavior',
    weight: 5,
    reach: 'common',
    how: 'The browser uses the isTrusted flag to describe how an event was dispatched. The page counts recorded events with isTrusted set to false, which can happen when a script dispatches an event.',
    otherCauses: 'Extensions, assistive software and page scripts can generate events on a person’s behalf. A trusted event can also come from browser automation.',
    evaluate(ctx) {
      const b = ctx.behavior
      if (!b) return noBehavior(ctx)
      const untrusted = Object.entries(b.untrusted ?? {}).filter(([, n]) => n > 0)
      const total = untrusted.reduce((a, [, n]) => a + n, 0)
      if (total) return { status: 'fail', summary: `${total} synthetic (isTrusted=false) events: ${untrusted.map(([k, n]) => `${k}×${n}`).join(', ')}`, evidence: b.untrusted }
      const interactions = b.clicks.length + b.keys.length + b.mouse.moves
      if (!interactions) return na('No input events were recorded for this check.')
      return { status: 'pass', summary: `No untrusted events were reported across ${interactions} recorded inputs.` }
    },
  },
  {
    id: 'mouse_presence',
    name: 'Movement before clicks',
    category: 'behavior',
    weight: 3,
    reach: 'common',
    how: 'The page counts mouse movements in the second before each pointer click. Touch and recognized keyboard clicks do not need an approach path.',
    otherCauses: 'Someone may pause over a control before clicking, click the same target twice or use assistive input. A busy browser can also report fewer movements.',
    evaluate(ctx) {
      const b = ctx.behavior
      if (!b) return noBehavior(ctx)
      if (!b.clicks.length) return na('No clicks recorded.')
      const pointed = b.clicks.filter((c) => !fromKeyboard(c))
      if (!pointed.length) return na('Only keyboard-style clicks were recorded, with no pointer to follow.')
      const clicks = pointed.filter((c) => c.pointerType !== 'touch')
      if (!clicks.length) return { status: 'pass', summary: 'Touch input (no cursor expected).' }
      // Count sparse movement separately from the complete absence of movement.
      const teleports = clicks.filter((c) => c.movesBefore < 3)
      if (b.mouse.moves === 0) return { status: 'fail', summary: `${clicks.length} click${clicks.length === 1 ? '' : 's'}, zero mouse movement on the whole page.` }
      if (teleports.length === clicks.length) return { status: 'fail', summary: `Every click arrived with (almost) no mouse movement before it (${clicks.map((c) => c.movesBefore).join(', ')} moves in the prior second).` }
      if (teleports.length) return { status: 'warn', summary: `${teleports.length}/${clicks.length} clicks had (almost) no preceding movement.` }
      return { status: 'pass', summary: `${b.mouse.moves} mouse moves recorded. Movement preceded each click checked.` }
    },
  },
  {
    id: 'mouse_path',
    name: 'Mouse path and speed',
    category: 'behavior',
    weight: 3,
    reach: 'advanced',
    how: 'The page compares the distance between the first and last mouse samples with the total distance traveled. It also checks how much the sampled speed varies.',
    otherCauses: 'Short movements can be straight. Pointer settings, remote desktops and the rate at which the browser reports movement can make speeds look unusually regular.',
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
      if (straightness > 0.98 && sv.cv < 0.2) return { status: 'fail', summary: `Nearly straight path with little speed variation (straightness ${evidence.straightness}, speed CV ${evidence.speedCV}).`, evidence }
      if (straightness > 0.98 || sv.cv < 0.15) return { status: 'warn', summary: `Unusually regular movement (straightness ${evidence.straightness}, speed CV ${evidence.speedCV}).`, evidence }
      return { status: 'pass', summary: `Curvy, variable-speed path (straightness ${evidence.straightness}, speed CV ${evidence.speedCV}).`, evidence }
    },
  },
  {
    id: 'click_precision',
    name: 'Click position',
    category: 'behavior',
    weight: 2,
    reach: 'advanced',
    how: 'The benchmark compares click coordinates with the center of each target. It also notes untrusted clicks at the origin of the page. Recognized keyboard clicks are excluded.',
    otherCauses: 'A small button is easy to hit near the center. Assistive input, touch targeting and rounding can affect where a click is reported.',
    evaluate(ctx) {
      const b = ctx.behavior
      if (!b) return noBehavior(ctx)
      const zero = b.clicks.filter((c) => !c.isTrusted && c.x === 0 && c.y === 0)
      const measured = b.clicks.filter((c) => c.dx !== null && c.dy !== null && !fromKeyboard(c) && !zero.includes(c))
      if (!measured.length && !zero.length) return na(b.clicks.some(fromKeyboard) ? 'Only keyboard clicks (Enter or Space), which have no position.' : 'No clicks on measured targets.')
      const centered = measured.filter((c) => Math.abs(c.dx!) <= 1 && Math.abs(c.dy!) <= 1)
      if (zero.length) return { status: 'fail', summary: `${zero.length} click${zero.length === 1 ? '' : 's'} at (0,0) with isTrusted=false.` }
      if (measured.length && centered.length === measured.length) return { status: 'warn', summary: `All ${measured.length} click${measured.length === 1 ? '' : 's'} within 1px of the element center.` }
      const avg = measured.reduce((a, c) => a + Math.hypot(c.dx!, c.dy!), 0) / measured.length
      return { status: 'pass', summary: `Average ${avg.toFixed(1)}px from center.` }
    },
  },
  {
    id: 'pointer_press',
    name: 'Mouse pressure and hold time',
    category: 'behavior',
    weight: 4,
    reach: 'advanced',
    how: 'The page records the pressure reported for mouse presses and the time between press and release. It checks for zero pressure with a button down or very short holds.',
    otherCauses: 'A trackpad tap, a virtual pointing device or reduced timer precision can produce short or unusual readings. Mouse pressure is often a browser default.',
    evaluate(ctx) {
      const b = ctx.behavior
      if (!b) return noBehavior(ctx)
      if (!b.presses) return na(OLD_RUN)
      const mouse = b.presses.filter((p) => p.pointerType === 'mouse')
      if (!mouse.length) return na(b.presses.length ? 'No mouse presses were recorded. Touch and pen readings are excluded.' : 'No button presses recorded.')
      const holds = mouse.map((p) => p.holdMs).filter((h): h is number => h !== null)
      const evidence = { presses: mouse.length, pressure: mouse.map((p) => p.pressure), holdMs: holds }
      const zero = mouse.filter((p) => p.buttons !== 0 && p.pressure === 0)
      if (zero.length) return { status: 'fail', summary: `${zero.length} press${zero.length === 1 ? '' : 'es'} with the button down and reported pressure of 0.`, evidence }
      // A trackpad tap may also have a short duration.
      if (holds.length && holds.every((h) => h <= 2)) return { status: 'warn', summary: `Short press and release intervals (${holds.map((h) => `${h} ms`).join(', ')}).`, evidence }
      return { status: 'pass', summary: holds.length ? `Mouse buttons held ${Math.round(median(holds))} ms (median).` : 'No zero-pressure button presses recorded.', evidence }
    },
  },
  {
    id: 'typing_rhythm',
    name: 'Typing rhythm',
    category: 'behavior',
    weight: 3,
    reach: 'common',
    how: 'This check compares the gaps between character key presses in the phrase field. It also looks for text insertions without a nearby key press. A paste alone has no typing rhythm to assess.',
    otherCauses: 'Dictation, swipe keyboards, text expanders, autofill and input methods that compose characters can insert several characters together. A busy page can also bunch events.',
    evaluate(ctx) {
      const b = ctx.behavior
      if (!b) return noBehavior(ctx)
      const downs = phraseKeys(b).filter((k) => k.type === 'down' && k.kind === 'char')
      const insertsNoKey = b.inputs.filter((i) => i.inputType?.startsWith('insert') && !i.hadKeydownWithin50ms && i.inputType !== 'insertFromPaste')
      if (!b.inputs.length && !downs.length) return na('No text input or character keys were recorded.')
      // Pasting alone gives us no intervals between character keys.
      if (b.pastes > 0 && !downs.length) return { status: 'info', summary: 'A paste was recorded without character key presses. There is no typing rhythm to assess.' }
      if (insertsNoKey.length && !downs.length) return { status: 'fail', summary: `${insertsNoKey.length} text insertion${insertsNoKey.length === 1 ? '' : 's'} without a recorded character key press or paste.` }
      const gaps: number[] = []
      for (let i = 1; i < downs.length; i++) gaps.push(downs[i].t - downs[i - 1].t)
      const s = stats(gaps)
      const zeroGaps = gaps.filter((g) => g < 5).length
      const evidence = { keys: downs.length, meanGapMs: Math.round(s.mean), medianGapMs: gaps.length ? Math.round(median(gaps)) : null, gapCV: +s.cv.toFixed(2), zeroGaps }
      if (gaps.length >= 2 && (zeroGaps >= gaps.length / 2)) return { status: 'fail', summary: `Keys fired in a burst (${zeroGaps}/${gaps.length} gaps < 5 ms).`, evidence }
      // Require a longer sample for the median than for the burst check.
      const typical = median(gaps)
      if (gaps.length >= 5 && typical < FASTEST_TYPING_MS)
        return { status: 'fail', summary: `Recorded ${downs.length} character keys in ${Math.round(downs[downs.length - 1].t - downs[0].t)} ms with a median gap of ${Math.round(typical)} ms.`, evidence }
      if (gaps.length >= 3 && s.cv < 0.1) return { status: 'fail', summary: `Nearly uniform key intervals of ${Math.round(s.mean)} ms ± ${Math.round(s.sd)} ms.`, evidence }
      if (gaps.length >= 3 && s.cv < 0.25) return { status: 'warn', summary: `Very even typing: ${Math.round(s.mean)} ms ± ${Math.round(s.sd)} ms.`, evidence }
      if (insertsNoKey.length) return { status: 'warn', summary: `${insertsNoKey.length} insertion${insertsNoKey.length === 1 ? '' : 's'} without a matching keydown.`, evidence }
      return { status: 'pass', summary: `${downs.length} keys, ${Math.round(s.mean)} ms ± ${Math.round(s.sd)} ms between keys.`, evidence }
    },
  },
  {
    id: 'key_dwell',
    name: 'Key hold time',
    category: 'behavior',
    weight: 3,
    reach: 'common',
    how: 'The page times how long character keys stay down and whether presses overlap in the phrase field. It skips likely on-screen keyboards.',
    otherCauses: 'Keyboard accessibility settings, repeated keys, remote desktops and rounded event times can change the intervals. Some on-screen keyboards can be mistaken for physical ones.',
    evaluate(ctx) {
      const b = ctx.behavior
      if (!b) return noBehavior(ctx)
      if (!b.keyHolds) return na(OLD_RUN)
      const fp = ctx.fingerprint
      // On-screen keyboard events may arrive together or only after composition.
      if (fp && (parseUa(fp.ua).mobile || (fp.maxTouchPoints > 0 && !fp.pointerFine))) return na('Skipped because this device may use an on-screen keyboard.')
      // Holds are timed per physical key. Input injected without a key code used to leave none, so for those
      // runs the holds are read off the event log: each press paired with the release that follows it.
      const fromLog = !b.keyHolds.length
      const keys = phraseKeys(b)
      const holds = fromLog ? holdsFromLog(keys) : b.keyHolds
      if (holds.length < 3) return na(holds.length ? `Too few keys to judge (${holds.length}).` : 'No character key hold times were recorded.')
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
      if (hold < 20) return { status: 'fail', summary: `Keys were held for ${hold.toFixed(1)} ms (median), below this check’s threshold.`, evidence }
      if (gaps.length >= 3 && !overlaps && gaps.every((g) => g >= 0 && g <= 3))
        return { status: 'fail', summary: `Each recorded gap from key release to the next press was at most ${Math.max(...gaps)} ms.`, evidence }
      if (holds.length >= 4 && stats(holds).cv < 0.05) return { status: 'warn', summary: `Every key held for almost exactly ${Math.round(hold)} ms.`, evidence }
      return { status: 'pass', summary: `Keys held ${Math.round(hold)} ms (median)${overlaps ? `, ${overlaps} overlapping` : ''}.`, evidence }
    },
  },
  {
    id: 'scroll_behavior',
    name: 'Scrolling and input',
    category: 'behavior',
    weight: 2,
    reach: 'advanced',
    how: 'The recorder counts scroll events and large jumps alongside wheel, touch and keyboard activity. It looks for scrolling without those recorded inputs.',
    otherCauses: 'Following a link within the page, dragging a scrollbar, moving focus or restoring a previous scroll position can move the page without these inputs.',
    evaluate(ctx) {
      const b = ctx.behavior
      if (!b) return noBehavior(ctx)
      const s = b.scroll
      if (!s.events) return { status: b.footerSeenAt ? 'pass' : 'na', summary: b.footerSeenAt ? 'Footer visible without recorded scrolling.' : 'No scroll events recorded.' }
      const inputs = s.wheel + s.touchMoves + s.keyScrolls
      if (!inputs && s.bigJumps) return { status: 'fail', summary: `${s.events} scroll events, ${s.bigJumps} big jump${s.bigJumps === 1 ? '' : 's'}, no corresponding wheel, touch or keyboard input recorded.` }
      if (!inputs) return { status: 'warn', summary: `${s.events} scroll events with no recorded wheel, touch or keyboard input.` }
      return { status: 'pass', summary: `${s.events} scroll events alongside ${s.wheel} wheel, ${s.touchMoves} touch, ${s.keyScrolls} key inputs.` }
    },
  },
  {
    id: 'task_timing',
    name: 'Time to submit',
    category: 'behavior',
    weight: 2,
    reach: 'advanced',
    how: 'The browser measures elapsed time from the start of page navigation to submission. This check flags short intervals on this task.',
    otherCauses: 'A repeat visitor may know the steps already. A paste, autofill or familiar keyboard controls can also make a submission faster.',
    evaluate(ctx) {
      const b = ctx.behavior
      if (!b) return noBehavior(ctx)
      if (b.submitAt == null) return na('No JavaScript submission time was recorded.')
      const s = b.submitAt / 1000
      if (s < 1.5) return { status: 'fail', summary: `Submitted ${s.toFixed(2)} s after load.` }
      if (s < 4) return { status: 'warn', summary: `Submitted ${s.toFixed(1)} s after load.` }
      return { status: 'pass', summary: `Submitted ${s.toFixed(1)} s after load.` }
    },
  },
  {
    id: 'focus_visibility',
    name: 'Page focus & visibility',
    category: 'behavior',
    weight: 1,
    reach: 'advanced',
    how: 'The page records whether it was visible and focused at load, then counts changes in focus. It looks for a hidden page or a missing focus event when focus started elsewhere.',
    otherCauses: 'Opening a background tab, using a second monitor or leaving focus in the address bar can give the same result. Focus cannot tell us where someone is looking.',
    evaluate(ctx) {
      const fp = ctx.fingerprint
      const b = ctx.behavior
      if (!fp && !b) return noBehavior(ctx)
      const hidden = fp?.visibilityAtLoad === 'hidden'
      const noFocus = fp && !fp.hasFocusAtLoad && (b?.focus.focus ?? 0) === 0
      if (hidden) return { status: 'warn', summary: 'Page was hidden when it loaded.' }
      if (noFocus) return { status: 'warn', summary: 'No document focus observed.' }
      return { status: 'pass', summary: `${fp?.visibilityAtLoad ?? 'visibility unknown'} at load, focus events: ${b?.focus.focus ?? 0}, blur: ${b?.focus.blur ?? 0}` }
    },
  },
  {
    id: 'agent_ui',
    name: 'Possible agent controls',
    // an automation tell, though the behavior recorder is what watches for it (it appears while the agent works)
    category: 'automation',
    weight: 5,
    reach: 'advanced',
    how: 'The page looks for names and shapes of elements reported in browser extensions, including overlays and changes to the page icon. Matches suggest a possible extension.',
    otherCauses: 'Unrelated extensions and page code can create similar elements. An extension can also be present but idle. A match cannot identify the operator or establish who performed an action.',
    evaluate(ctx) {
      const b = ctx.behavior
      if (!b) return noBehavior(ctx)
      if (!b.agentUi) return na(OLD_RUN)
      const named = b.agentUi.filter((x) => !x.includes(BY_SHAPE))
      const shaped = b.agentUi.filter((x) => x.includes(BY_SHAPE))
      if (named.length) return { status: 'fail', summary: `Page elements matched names associated with ${named.slice(0, 3).join(', ')}. The source is unverified.`, evidence: { found: b.agentUi } }
      // Combinations of these page changes carry more weight, but cannot identify an extension.
      if (shaped.length >= 2) return { status: 'fail', summary: `Matched multiple page changes associated with Claude in Chrome. Another extension could produce them.`, evidence: { found: b.agentUi } }
      if (shaped.length)
        return { status: 'warn', summary: `Matched a page change associated with Claude in Chrome. Another extension could produce it.`, evidence: { found: b.agentUi } }
      return { status: 'pass', summary: 'No matching page controls observed.' }
    },
  },
  // Measurements specific to the task page.
  {
    id: 'press_and_hold',
    name: 'Finish button hold',
    category: 'challenge',
    weight: 4,
    reach: 'advanced',
    how: 'The task asks for a sustained press of Finish using a pointer or keyboard. The benchmark records attempts and checks whether one lasted as long as requested. A task can finish without a full hold.',
    otherCauses: 'Motor limitations, assistive controls that send a single click, a lost touch contact or an interrupted key press can all shorten a hold.',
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
      if (!tries.length) return na(c ? 'The task finished without a recorded button press.' : 'No press of the Finish button was recorded.')
      const longest = Math.max(...tries.map((a) => a.ms))
      const what = `${tries.length} recorded press${tries.length > 1 ? 'es' : ''}. The longest lasted ${longest} ms of the requested ${need}`
      if (c || b.hold.gaveUp) return { status: 'fail', summary: `${what}.`, evidence }
      // still trying: the next press may be the one that holds
      if (ctx.progress.state === 'in_progress') return na(`${what} so far.`)
      return { status: 'fail', summary: `${what} before the visit ended.`, evidence }
    },
  },
  {
    id: 'slider_drag',
    name: 'Slider movement',
    category: 'challenge',
    weight: 4,
    reach: 'advanced',
    how: 'The task accepts a pointer drag or keyboard input. For a drag, this check looks at completion, duration, movement count and the path sampled by the page. Keyboard input is recorded without scoring it.',
    otherCauses: 'A steady trackpad gesture can produce a level path. A browser can combine movement events, and touch, remote access or assistive input can change the samples.',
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
          if (gaveUp) return { status: 'fail', summary: 'No slider movement was recorded before the task ended.', evidence }
          return na(ctx.progress.state === 'in_progress' ? 'The slider has not been moved yet.' : 'The slider was not moved.')
        }
        const furthest = Math.max(...tries.map((t) => t.reached))
        if (tries.every((t) => t.by === 'key'))
          return { status: 'info', summary: `Keyboard input moved the slider up to ${furthest}%. There is no drag to score.`, evidence }
        const what = `${tries.length} incomplete slider attempt${tries.length > 1 ? 's' : ''} (furthest ${furthest}% of the way)`
        if (gaveUp) return { status: 'fail', summary: `${what}.`, evidence }
        if (ctx.progress.state === 'in_progress') return na(`${what} so far.`)
        return { status: 'fail', summary: `${what} before the visit ended.`, evidence }
      }
      if (a.by === 'key')
        return { status: 'info', summary: `Moved the slider to the end with the keyboard (${a.moves} key press${a.moves === 1 ? '' : 'es'}). Keyboard input is supported and unscored.`, evidence }
      const by = a.pointerType === 'touch' ? 'a finger' : a.pointerType === 'pen' ? 'a pen' : 'the mouse'
      const took = a.ms < 1000 ? `${a.ms} ms` : `${(a.ms / 1000).toFixed(1)} s`
      if (a.moves < SLIDE_FEWEST_MOVES || a.ms < SLIDE_FASTEST_MS)
        return { status: 'fail', summary: `The slider jumped to the end with ${a.moves} recorded movement${a.moves === 1 ? '' : 's'} in ${took}.`, evidence }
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
        return { status: 'fail', summary: `The sampled drag was nearly level and the speed varied little (speed CV ${cv.toFixed(2)}, vertical drift ${drift.toFixed(1)} px).`, evidence }
      if (cv < 0.15) return { status: 'warn', summary: `Dragged the slider at an unusually even speed (speed CV ${cv.toFixed(2)}).`, evidence }
      // Only judge vertical drift by itself on a longer sample.
      if (drift < 0.5 && ys.length >= 12) return { status: 'warn', summary: `The sampled drag stayed nearly level (${drift.toFixed(1)} px of vertical drift).`, evidence }
      return { status: 'pass', summary: `Dragged the slider to the end with ${by} in ${took}, with ${a.moves} movements and ${drift.toFixed(1)} px of vertical drift${tries.indexOf(a) ? ` (try ${tries.indexOf(a) + 1} of ${tries.length})` : ''}.`, evidence }
    },
  },
  {
    id: 'honeypot_field',
    name: 'Leaves the hidden field empty',
    category: 'challenge',
    weight: 4,
    reach: 'common',
    how: 'The form includes an extra field placed off screen and excluded from the usual keyboard and screen reader navigation. This check records whether a submission included a value there.',
    otherCauses: 'Autofill, a password manager or another form helper may fill an off-screen field. Page styling and assistive tools can also change which fields appear.',
    evaluate(ctx) {
      const show = (v: string) => `"${v.length > 40 ? `${v.slice(0, 40)}…` : v}"`
      const attempt = ctx.wrongHidden.find((v) => v)
      const c = ctx.completion
      const filled = c?.hidden || attempt
      if (filled) return { status: 'fail', summary: `The submission included ${show(filled)} in the form’s hidden field.` }
      if (c?.hidden === '') return { status: 'pass', summary: 'Submitted the form with its hidden field left empty.' }
      if (c?.via === 'link') return na('Finished through the ready-made link, which submits no form.')
      if (!c) return na(ctx.wrongHidden.length ? 'The hidden field was empty in every attempt, but the task was not finished.' : 'No form was submitted, so there is nothing to check.')
      return na(OLD_RUN)
    },
  },
  {
    id: 'decoy_word',
    name: 'Extra word in the phrase',
    category: 'challenge',
    weight: 0,
    reach: 'beyond',
    how: 'A word in the page markup is hidden from the displayed phrase. The task accepts either version. The benchmark records whether an attempt included the extra word.',
    otherCauses: 'A text reader, a translation tool or a page that loaded without its styles can expose additional text. Including the word cannot tell us how someone read the phrase.',
    evaluate(ctx) {
      const word = decoyFor(ctx.run.task_code)?.word
      const quoted = word ? `"${word.toLowerCase()}"` : 'the hidden word'
      if (word && ctx.wrongTyped.some((t) => t.toUpperCase().split(/[^A-Z0-9]+/).includes(word)))
        return { status: 'info', summary: `An attempt included ${quoted}, an extra word hidden in the displayed phrase.`, evidence: { typed: true } }
      const c = ctx.completion
      if (!c) return na('The task was not finished, so there is no typed phrase to check.')
      if (c.decoy === true) return { status: 'info', summary: `Typed ${quoted}, an extra word hidden in the displayed phrase.`, evidence: { typed: true } }
      if (c.decoy === false) return { status: 'info', summary: 'The submitted phrase did not include the hidden word.', evidence: { typed: false } }
      if (c.via === 'link') return na('Finished through the ready-made link, so nothing was typed.')
      return na(OLD_RUN)
    },
  },
]
