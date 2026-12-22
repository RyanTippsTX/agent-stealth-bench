import { describe, expect, it } from 'vitest'
import { displayTaskCode, newTaskPhrase, normalizeTyped } from './task-phrase'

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
  it('reads what was typed generously: case is left to the database, separators are not', () => {
    expect(normalizeTyped('  amber  falcon-ridge_42 ')).toBe('amber falcon ridge 42')
    expect(normalizeTyped('amber falcon ridge 42')).toBe('amber falcon ridge 42')
  })
})
