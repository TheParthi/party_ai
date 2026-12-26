/** Plans in words, for the website and for both programs. */
import type { Schema } from '@quickassist/shared-types'
import { countOf, formatMoney, formatNumber, listOf, type Amount } from './format'

export type Plan = Schema<'PlanOut'>

/** "₹199", and "₹199.50" when there are paise. */
export const formatPrice = (price: Amount) => formatMoney(price).replace(/\.00$/, '')

/** "15 minutes", "5 hours" */
export function formatMinutes(minutes: number) {
  if (minutes < 60 || minutes % 60 !== 0) return countOf(minutes, 'minute')
  return countOf(minutes / 60, 'hour')
}

export type Limit = { amount: string; unit: string }

/** What a plan contains, as a number and what it counts. Null means that nobody counts. */
export function limitsOf(plan: Pick<Plan, 'text_limit' | 'image_limit' | 'audio_minutes'>): Limit[] {
  const count = (limit: number | null, one: string, many: string): Limit =>
    limit === null
      ? { amount: 'No limit', unit: `for ${many}` }
      : { amount: formatNumber(limit), unit: limit === 1 ? one : many }
  const audio = plan.audio_minutes
  const [amount, unit] = audio === null ? ['No limit', 'for listening'] : formatMinutes(audio).split(' ')
  return [
    count(plan.text_limit, 'text answer', 'text answers'),
    count(plan.image_limit, 'picture answer', 'picture answers'),
    { amount: amount!, unit: audio === null ? unit! : `${unit} of listening` },
  ]
}

export function periodOf(plan: Pick<Plan, 'is_free' | 'period_days'>) {
  if (plan.period_days === null) return plan.is_free ? 'once' : ''
  return `${plan.is_free ? 'every' : 'for'} ${countOf(plan.period_days, 'day')}`
}

/** "20 text answers, 5 picture answers and 15 minutes of listening" */
export function limitsInWords(plan: Pick<Plan, 'text_limit' | 'image_limit' | 'audio_minutes'>) {
  return listOf(limitsOf(plan).map(({ amount, unit }) => `${amount.replace('No', 'no')} ${unit}`))
}
