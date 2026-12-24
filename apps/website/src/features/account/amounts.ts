/** Allowances in words and figures. Text and pictures are counted, listening arrives in seconds. */
import { countOf, formatNumber } from '@quickassist/ui/lib/format'
import type { Access, Allowance } from './api'

type Kind = Allowance['kind']
export const KINDS: Kind[] = ['TEXT', 'IMAGE', 'AUDIO']

export const KIND_NAMES: Record<Kind, { title: string; one: string; many: string }> = {
  TEXT: { title: 'Text', one: 'text answer', many: 'text answers' },
  IMAGE: { title: 'Pictures', one: 'picture answer', many: 'picture answers' },
  AUDIO: { title: 'Listening', one: 'of listening', many: 'of listening' },
}

/** Fewer than this part of the limit is worth a warning. */
const LOW = 0.2

/** Null when nobody counts. */
export const leftOf = ({ used, limit }: Allowance) => (limit === null ? null : Math.max(0, limit - used))
export const isUsedUp = (allowance: Allowance) => leftOf(allowance) === 0 && allowance.limit !== 0
export const isLow = (allowance: Allowance) =>
  allowance.limit !== null && leftOf(allowance)! > 0 && leftOf(allowance)! <= allowance.limit * LOW

/** Listening is counted in seconds and read in minutes, or in tenths of an hour when the limit is a number of hours. */
type Scale = { unit: string; step: number; steps: number }
const SECONDS: Scale = { unit: 'second', step: 1, steps: 1 }
const MINUTES: Scale = { unit: 'minute', step: 60, steps: 1 }
const HOURS: Scale = { unit: 'hour', step: 360, steps: 10 }
const HOUR = 3_600
const scaleOf = (seconds: number) => (seconds >= HOUR && seconds % HOUR === 0 ? HOURS : MINUTES)

// What is left is rounded down and what is used is rounded up, so the two always add up to the limit.
const down = (seconds: number, { step, steps }: Scale) => Math.floor(seconds / step) / steps
const up = (seconds: number, { step, steps }: Scale) => Math.ceil(seconds / step) / steps
const unitOf = (figure: number, { unit }: Scale) => (figure === 1 ? unit : `${unit}s`)
const amountOf = (figure: number, scale: Scale) => `${formatNumber(figure)} ${unitOf(figure, scale)}`

export type Reading = { figure: string; unit: string }

/** What is left of something limited: "3" and "minutes of listening". */
export function readingOf(allowance: Allowance): Reading {
  const { kind, limit } = allowance
  const left = leftOf(allowance)!
  if (kind !== 'AUDIO') {
    return { figure: formatNumber(left), unit: left === 1 ? KIND_NAMES[kind].one : KIND_NAMES[kind].many }
  }
  // The last hour and the last minute are worth knowing exactly.
  const scale = left > 0 && left < 60 ? SECONDS : left < HOUR ? MINUTES : scaleOf(limit!)
  const figure = down(left, scale)
  return { figure: formatNumber(figure), unit: `${unitOf(figure, scale)} of listening` }
}

/** "17 of 20 used", "12 of 15 minutes used", "2.5 of 10 hours used" */
export function usedInWords({ kind, used, limit }: Allowance) {
  if (limit === null) {
    return `${kind === 'AUDIO' ? amountOf(up(used, MINUTES), MINUTES) : formatNumber(used)} used`
  }
  const counted = Math.min(used, limit)
  if (kind !== 'AUDIO') return `${formatNumber(counted)} of ${formatNumber(limit)} used`
  const scale = scaleOf(limit)
  return `${formatNumber(up(counted, scale))} of ${amountOf(up(limit, scale), scale)} used`
}

/** "10 answers of it as an extra". Null without one, and without a limit, which nothing can be added to. */
export function extraInWords({ kind, extra, limit }: Allowance) {
  if (limit === null || extra <= 0) return null
  const scale = scaleOf(extra)
  return `${kind === 'AUDIO' ? amountOf(up(extra, scale), scale) : countOf(extra, 'answer')} of it as an extra`
}

/** When it is likely to run out, if that is before it starts anew or ends. */
export function forecastOf(allowance: Allowance, access: Pick<Access, 'renews_at' | 'ends_at'>) {
  const { runs_out_at: runsOut } = allowance
  const end = access.renews_at ?? access.ends_at
  if (!runsOut || !leftOf(allowance)) return null
  return end && new Date(runsOut) >= new Date(end) ? null : runsOut
}
