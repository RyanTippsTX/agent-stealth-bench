import { describe, expect, it } from 'vitest'
import { decoyFor, displayTaskCode, newTaskPhrase, normalizePicture, normalizeReference, normalizeTyped, pictureCodes, referenceFor, shownWords, withDecoy } from './task-phrase'

describe('task phrase', () => {
  it('is three different words and a two-digit number, stored upper-case', () => {
    for (let i = 0; i < 200; i++) {
      const p = newTaskPhrase()
      expect(p).toMatch(/^[A-Z]{4,6} [A-Z]{4,6} [A-Z]{4,6} [1-9][0-9]$/)
      expect(new Set(p.split(' ')).size).toBe(4)
      expect(p.length).toBeLessThanOrEqual(40) // complete_run() keeps 40 characters of what was typed
    }
  })
  it('takes its randomness from the caller when given one', () => {
    expect(newTaskPhrase(() => 0)).toBe('AMBER APPLE ARROW 10')
  })
  it('is shown in lower case', () => {
    expect(displayTaskCode('AMBER FALCON RIDGE 42')).toBe('amber falcon ridge 42')
  })
  it('hides one more word inside the phrase, the same one every time, never first or last', () => {
    for (let i = 0; i < 200; i++) {
      const p = newTaskPhrase()
      const d = decoyFor(p)!
      expect(decoyFor(p)).toEqual(d)
      expect(p.split(' ')).not.toContain(d.word)
      expect([1, 2]).toContain(d.before)
      const shown = shownWords(p)
      expect(shown.filter((w) => w.hidden).map((w) => w.text)).toEqual([d.word.toLowerCase()])
      expect(shown.filter((w) => !w.hidden).map((w) => w.text).join(' ')).toBe(p.toLowerCase())
      expect(withDecoy(p)).toBe(shown.map((w) => w.text).join(' ').toUpperCase())
      expect(withDecoy(p)!.length).toBeLessThanOrEqual(40)
    }
  })
  it('adds no decoy to something that is not a phrase', () => {
    expect(decoyFor('3FA91C')).toBeNull()
    expect(withDecoy('3FA91C')).toBeNull()
    expect(shownWords('3FA91C')).toEqual([{ text: '3fa91c', hidden: false }])
  })
  it('reads what was typed generously: case is left to the database, separators are not', () => {
    expect(normalizeTyped('  amber  falcon-ridge_42 ')).toBe('amber falcon ridge 42')
    expect(normalizeTyped('amber falcon ridge 42')).toBe('amber falcon ridge 42')
  })
})

describe('the picture code and the reference', () => {
  it('gives two five-digit codes that differ in every position, the same ones every time', () => {
    for (let i = 0; i < 300; i++) {
      const p = newTaskPhrase()
      const c = pictureCodes(p)
      expect(c.shown).toMatch(/^\d{5}$/)
      expect(c.covered).toMatch(/^\d{5}$/)
      expect([...c.shown].some((d, k) => d === c.covered[k])).toBe(false)
      expect(pictureCodes(p.toLowerCase())).toEqual(c)
    }
    expect(pictureCodes('AMBER FALCON RIDGE 42')).not.toEqual(pictureCodes('AMBER FALCON RIDGE 43'))
  })
  it('reads a typed picture code by its digits', () => {
    expect(normalizePicture(' 9 1 0-7 8 ')).toBe('91078')
    expect(normalizePicture('The code is 9 1 0 7 8')).toBe('91078')
    expect(normalizePicture(null)).toBe('')
  })
  it('gives a twelve-character reference without look-alike characters, and compares it loosely', () => {
    for (let i = 0; i < 300; i++) {
      const p = newTaskPhrase()
      const r = referenceFor(p)
      expect(r).toMatch(/^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/)
      expect(referenceFor(p)).toBe(r)
      expect(normalizeReference(` ${r.toLowerCase().replace(/-/g, ' ')}\n`)).toBe(normalizeReference(r))
    }
    expect(normalizeReference(undefined)).toBe('')
  })
})
