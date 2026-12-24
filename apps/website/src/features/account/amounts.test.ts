import { allowance } from '@/test/samples'
import { extraInWords, readingOf, usedInWords } from './amounts'
import { strokesOf } from './gauge'

const MINUTE = 60
const HOUR = 60 * MINUTE
const listened = (used: number, limit: number | null) => allowance('AUDIO', used, limit)

test.each([
  // used, limit, left, used in words
  [11 * MINUTE + 20, 15 * MINUTE, '3 minutes of listening', '12 of 15 minutes used'],
  [2 * HOUR + 29 * MINUTE, 10 * HOUR, '7.5 hours of listening', '2.5 of 10 hours used'],
  [0, 15 * MINUTE, '15 minutes of listening', '0 of 15 minutes used'],
  [1, 15 * MINUTE, '14 minutes of listening', '1 of 15 minutes used'],
  [1, 5 * HOUR, '4.9 hours of listening', '0.1 of 5 hours used'],
  [13 * MINUTE + 1, 15 * MINUTE, '1 minute of listening', '14 of 15 minutes used'],
  [15 * MINUTE, 15 * MINUTE, '0 minutes of listening', '15 of 15 minutes used'],
  [16 * MINUTE, 15 * MINUTE, '0 minutes of listening', '15 of 15 minutes used'],
  // An extra of ten minutes: no longer a number of hours, so both are read in minutes.
  [HOUR + 1, 5 * HOUR + 10 * MINUTE, '249 minutes of listening', '61 of 310 minutes used'],
])('%i of %i seconds: "%s" left next to "%s"', (used, limit, left, words) => {
  const { figure, unit } = readingOf(listened(used, limit))
  expect(`${figure} ${unit}`).toBe(left)
  expect(usedInWords(listened(used, limit))).toBe(words)
})

test('for every second of a limit, used and left add up to it', () => {
  const numberOf = (text: string) => Number(text.replace(/,/g, '').split(' ')[0])
  for (let used = 0; used <= 14 * MINUTE; used += 1) {
    const sum =
      numberOf(readingOf(listened(used, 15 * MINUTE)).figure) + numberOf(usedInWords(listened(used, 15 * MINUTE)))
    expect(sum).toBe(15)
  }
  for (let used = 0; used <= 9 * HOUR; used += 7) {
    const sum = numberOf(readingOf(listened(used, 10 * HOUR)).figure) + numberOf(usedInWords(listened(used, 10 * HOUR)))
    expect(sum).toBeCloseTo(10, 5)
  }
})

test('the last minute is read in seconds', () => {
  expect(readingOf(listened(14 * MINUTE + 20, 15 * MINUTE))).toEqual({ figure: '40', unit: 'seconds of listening' })
})

test('answers are counted one by one', () => {
  expect(readingOf(allowance('TEXT', 19, 20))).toEqual({ figure: '1', unit: 'text answer' })
  expect(usedInWords(allowance('TEXT', 1400, 1500))).toBe('1,400 of 1,500 used')
  expect(usedInWords(allowance('IMAGE', 3, null))).toBe('3 used')
  expect(usedInWords(listened(90, null))).toBe('2 minutes used')
})

test('an extra is only told where there is a limit it was added to', () => {
  expect(extraInWords(allowance('TEXT', 0, 50, { extra: 30 }))).toBe('30 answers of it as an extra')
  expect(extraInWords(allowance('AUDIO', 0, 25 * MINUTE, { extra: 10 * MINUTE }))).toBe('10 minutes of it as an extra')
  expect(extraInWords(allowance('TEXT', 0, null, { extra: 30 }))).toBeNull()
  expect(extraInWords(allowance('TEXT', 0, 20))).toBeNull()
})

test('the strokes say the same as the number', () => {
  expect(strokesOf(listened(11 * MINUTE + 20, 15 * MINUTE))).toEqual({ total: 15, lit: 3 })
  expect(strokesOf(allowance('TEXT', 0, 20))).toEqual({ total: 20, lit: 20 })
  expect(strokesOf(allowance('TEXT', 1, 1500))).toEqual({ total: 40, lit: 39 })
  expect(strokesOf(allowance('TEXT', 1499, 1500))).toEqual({ total: 40, lit: 1 })
  expect(strokesOf(allowance('TEXT', 20, 20))).toEqual({ total: 20, lit: 0 })
})
