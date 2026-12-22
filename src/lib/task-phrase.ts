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

/** What a visitor typed, tidied before it is compared: outer spaces dropped, and any run of spaces, hyphens or underscores read as one space. */
export const normalizeTyped = (typed: string) => typed.trim().replace(/[\s\-_]+/g, ' ')
