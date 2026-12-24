import { formatMoney, formatNumber } from '@/lib/format'
import type { KeyTracking, Quota } from './api'

/** One thing that can come to an end: the credit, or a limit of the provider for one model. */
export type Left = {
  /** "Credit", or the name of the model. */
  of: string
  /** "62 of 1,000 requests" */
  text: string
  /** From 0 (nothing left) to 1. */
  share: number
  /** At the pace so far. Null when it does not end before it is filled up again. */
  runsOutAt: string | null
  /** When all of it is free again. Money never is. */
  resetsAt: string | null
}

/** What the provider said is out of date as soon as its period is over. */
const isOver = (resetsAt: string | null, now: number) => resetsAt !== null && Date.parse(resetsAt) <= now

/** The parts of a limit the provider told about, as they are now. */
export function quotaParts(quota: Quota, now: number) {
  const parts = [
    {
      unit: 'requests',
      limit: quota.requests_limit,
      left: quota.requests_left,
      resetsAt: quota.requests_reset_at,
      runsOutAt: quota.runs_out_at,
    },
    {
      unit: 'tokens',
      limit: quota.tokens_limit,
      left: quota.tokens_left,
      resetsAt: quota.tokens_reset_at,
      runsOutAt: null,
    },
  ]
  return parts.flatMap(({ unit, limit, left, resetsAt, runsOutAt }) => {
    if (limit === null || left === null) return []
    const over = isOver(resetsAt, now)
    return [
      {
        unit,
        limit,
        left: over ? limit : left,
        resetsAt: over ? null : resetsAt,
        runsOutAt: over ? null : runsOutAt,
      },
    ]
  })
}

/** Everything that can end, the most urgent first. Empty when nobody said anything about limits. */
export function whatIsLeft(key: KeyTracking, now: number): Left[] {
  const found: Left[] = []
  const { credit } = key
  if (credit && credit.left !== null) {
    const [left, amount] = [Math.max(Number(credit.left), 0), Number(credit.amount)]
    found.push({
      of: 'Credit',
      text: `${formatMoney(left, credit.currency)} of ${formatMoney(amount, credit.currency)}`,
      share: amount > 0 ? left / amount : 0,
      runsOutAt: credit.runs_out_at,
      resetsAt: null,
    })
  }
  for (const model of key.models) {
    if (!model.quota) continue
    for (const { unit, limit, left, resetsAt, runsOutAt } of quotaParts(model.quota, now)) {
      found.push({
        of: model.name,
        text: `${formatNumber(left)} of ${formatNumber(limit)} ${unit}`,
        share: limit > 0 ? left / limit : 0,
        runsOutAt,
        resetsAt,
      })
    }
  }
  const time = (one: Left) => (one.share === 0 ? 0 : one.runsOutAt ? Date.parse(one.runsOutAt) : Infinity)
  return found.sort((a, b) => time(a) - time(b) || a.share - b.share)
}
