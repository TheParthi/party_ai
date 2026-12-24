/** Numbers, money and dates as an administrator in India reads them. */

const LOCALE = 'en-IN'
const number = new Intl.NumberFormat(LOCALE)

/** Decimals arrive from the backend as strings. */
export type Amount = string | number

export const formatNumber = (value: number) => number.format(value)

/** One request can cost a fraction of a paisa, so amounts below one rupee keep more decimals. */
export function formatMoney(value: Amount, currency = 'INR') {
  const amount = Number(value)
  const size = Math.abs(amount)
  const digits = size === 0 || size >= 1 ? 2 : size >= 0.01 ? 4 : 6
  return new Intl.NumberFormat(LOCALE, {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: digits,
  }).format(amount)
}

export const formatPercent = (part: Amount, whole: Amount) =>
  Number(whole) > 0 ? `${Math.round((Number(part) / Number(whole)) * 100)}%` : '0%'

/** "a, b and c" */
export const listOf = (words: string[]) =>
  words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`

/** "1 user", "3 users" */
export const countOf = (count: number, one: string, many = `${one}s`) =>
  `${formatNumber(count)} ${count === 1 ? one : many}`

const day = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'long' })
const date = new Intl.DateTimeFormat(LOCALE, { day: 'numeric', month: 'short', year: 'numeric' })
const time = new Intl.DateTimeFormat(LOCALE, { hour: 'numeric', minute: '2-digit' })
const dateTime = new Intl.DateTimeFormat(LOCALE, {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
})

/** "31 December" */
export const formatDay = (value: string | Date) => day.format(new Date(value))
/** "31 Dec 2026" */
export const formatDate = (value: string | Date) => date.format(new Date(value))
/** "4:05 pm" */
export const formatTime = (value: string | Date) => time.format(new Date(value))
/** "31 Dec 2026, 4:05 pm" */
export const formatDateTime = (value: string | Date) => dateTime.format(new Date(value))

const relative = new Intl.RelativeTimeFormat('en', { numeric: 'auto' })
const STEPS: [Intl.RelativeTimeFormatUnit, number][] = [
  ['day', 86_400],
  ['hour', 3_600],
  ['minute', 60],
]

/** "3 hours ago". Older than a week becomes a date. */
export function formatAgo(value: string | Date, now = Date.now()) {
  const seconds = (new Date(value).getTime() - now) / 1000
  if (Math.abs(seconds) > 7 * 86_400) return formatDate(value)
  for (const [unit, size] of STEPS) {
    if (Math.abs(seconds) >= size) return relative.format(Math.trunc(seconds / size), unit)
  }
  return 'just now'
}

/** "14 minutes" from a number of seconds, rounded up. */
export const formatWait = (seconds: number) =>
  seconds < 60 ? countOf(Math.ceil(seconds), 'second') : countOf(Math.ceil(seconds / 60), 'minute')

/** NEEDS_REVIEW or needs_review becomes "Needs review". */
export function humanize(value: string) {
  const words = value.replace(/[_.]+/g, ' ').trim().toLowerCase()
  return words.charAt(0).toUpperCase() + words.slice(1)
}
