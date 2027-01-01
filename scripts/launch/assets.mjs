/** Shared inputs for offline media. Never load dashboard data, .env or browser storage here. */
import { readFileSync } from 'node:fs'
import { EXAMPLES, SHARED_CHECKS } from '../../src/lib/reference-data.ts'

export const base = new URL('../../', import.meta.url)
export const logo = readFileSync(new URL('public/favicon.svg', base), 'utf8')
const font = (family) => {
  const path = new URL(`node_modules/@fontsource-variable/${family}/files/${family}-latin-wght-normal.woff2`, base)
  return `@font-face{font-family:${family};font-weight:100 900;src:url(data:font/woff2;base64,${readFileSync(path).toString('base64')})}`
}
export const fonts = ['space-grotesk', 'jetbrains-mono', 'inter'].map(font).join('')
export const example = (id) => EXAMPLES.find((e) => e.slug === id)
export const runs = ['human-chrome', 'skydive'].map(example)
const [a, b] = runs.map((run) => Object.fromEntries([SHARED_CHECKS, run.checks].flatMap((checks) =>
  Object.entries(checks).flatMap(([status, ids]) => ids.map((id) => [id, status])),
)))
export const total = Object.keys(a).length
export const same = Object.keys(a).filter((id) => a[id] === b[id]).length
export const sampleSize = EXAMPLES.length
