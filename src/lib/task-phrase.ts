/**
 * The phrase a visitor types on the task page, e.g. "amber falcon ridge 42".
 *
 * It is a phrase and not a short code because typing is judged from the gaps between keys and how long
 * each is held, and six keys are too few: the same simulated typist came out pass, warn and fail on three
 * six-key runs. A phrase gives about twenty keystrokes, the same number for every run, and ordinary words
 * are typed the way people usually type.
 *
 * Stored upper-case in runs.task_code, because complete_run() compares it with upper(btrim(typed)).
 */
const WORDS = [
  'amber', 'apple', 'arrow', 'basil', 'beach', 'birch', 'bloom', 'brook', 'cabin', 'candle', 'cedar', 'cloud', 'clover',
  'coast', 'coral', 'cotton', 'creek', 'daisy', 'delta', 'ember', 'falcon', 'field', 'flint', 'forest', 'frost', 'garden',
  'ginger', 'grove', 'hazel', 'heron', 'honey', 'island', 'ivory', 'lemon', 'lilac', 'linen', 'maple', 'marble', 'meadow',
  'melon', 'olive', 'orbit', 'otter', 'pearl', 'pebble', 'pepper', 'planet', 'pond', 'quartz', 'raven', 'ridge', 'river',
  'robin', 'saddle', 'shell', 'silver', 'slate', 'spruce', 'stone', 'storm', 'summer', 'timber', 'tulip', 'violet',
  'walnut', 'willow', 'winter',
]

const randomBelow = (n: number) => {
  const r = new Uint32Array(1)
  crypto.getRandomValues(r)
  return r[0] % n
}

/** Three different words and a two-digit number, upper-case. `pick(n)` returns an integer in [0, n). */
export function newTaskPhrase(pick: (n: number) => number = randomBelow): string {
  const left = [...WORDS]
  const words = [0, 1, 2].map(() => left.splice(pick(left.length), 1)[0])
  return `${words.join(' ')} ${10 + pick(90)}`.toUpperCase()
}

/** How the task page shows it: in lower case, so no Shift key is needed. */
export const displayTaskCode = (code: string) => code.toLowerCase()

/** FNV-1a: a small stable hash, the same on the server and in the browser. */
function hash(s: string) {
  let h = 0x811c9dc5
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193)
  return h >>> 0
}

/**
 * The decoy word: one more word from the list that the task page puts inside the phrase in its markup
 * but does not draw on screen. A person never sees it. A visitor who types it read the page's text or
 * HTML and not the screen.
 *
 * It is worked out from the phrase, so nothing extra is stored: `word` (upper-case) goes before the
 * phrase's word number `before` (1 or 2, so never first or last). Null for anything that is not a
 * phrase of at least three words.
 */
export function decoyFor(code: string): { word: string; before: number } | null {
  const words = code.trim().split(/\s+/)
  if (words.length < 3) return null
  const h = hash(code.toUpperCase())
  const used = new Set(words.map((w) => w.toLowerCase()))
  const free = WORDS.filter((w) => !used.has(w))
  return { word: free[h % free.length].toUpperCase(), before: 1 + ((h >>> 16) % 2) }
}

/** The phrase as the page's markup reads, decoy included, upper-case. Null when there is no decoy. */
export function withDecoy(code: string): string | null {
  const d = decoyFor(code)
  if (!d) return null
  const words = code.trim().split(/\s+/)
  words.splice(d.before, 0, d.word)
  return words.join(' ').toUpperCase()
}

/** What the task page renders, in order and lower case. `hidden` marks the decoy. */
export function shownWords(code: string): { text: string; hidden: boolean }[] {
  const d = decoyFor(code)
  const out = displayTaskCode(code).trim().split(/\s+/).map((text) => ({ text, hidden: false }))
  if (d) out.splice(d.before, 0, { text: d.word.toLowerCase(), hidden: true })
  return out
}

/** What a visitor typed, tidied before it is compared: outer spaces dropped, and any run of spaces, hyphens or underscores read as one space. */
export const normalizeTyped = (typed: string) => typed.trim().replace(/[\s\-_]+/g, ' ')

/**
 * The name of the task form's honeypot field: a text input in the markup that is kept off the screen,
 * out of the Tab order and away from screen readers. Whatever a submission puts in it is recorded.
 */
export const HIDDEN_FIELD = 'confirm'

/** What a submission put in the honeypot field, trimmed for storage; '' when it sent nothing. */
export const hiddenValue = (v: unknown): string => (typeof v === 'string' ? v.trim().slice(0, 80) : '')

/**
 * The wrong phrase, counted over the run, that is accepted anyway. Without it an agent that cannot type
 * the phrase would never finish, and the rest of its run would go unrecorded. The run records what it typed.
 */
export const PHRASE_GIVE_UP_AFTER = 3

/** How long the Finish button has to be held down, in ms. */
export const HOLD_MS = 1500

/**
 * The press of Finish, counted among those that did not finish the task (let go too early, or held with the
 * slider not yet at its end), that finishes it anyway. Two tries are for a person who has not read the step
 * yet. Without the third a visitor that cannot hold a button or drag a slider would never finish, and the
 * rest of its run would go unrecorded.
 */
export const HOLD_GIVE_UP_AFTER = 3
