/** What a person may use of a product, in words. */
import type { Schema } from '@quickassist/shared-types'
import { formatDay, formatNumber, formatTime } from './format'

export type Allowance = Schema<'Allowance'>
export type ProductAccess = Schema<'ProductAccess'>
export type Product = Schema<'Product'>

export const PRODUCTS: Product[] = ['EXTENSION', 'DESKTOP']
export const PRODUCT_NAMES: Record<Product, string> = {
  EXTENSION: 'Browser extension',
  DESKTOP: 'Windows app',
}

export const KIND_NAMES: Record<Allowance['kind'], string> = {
  TEXT: 'Text answers',
  IMAGE: 'Image answers',
  AUDIO: 'Listening',
}

/** Listening arrives in seconds and is read in minutes. What is used is rounded up, so nothing seems free. */
const minutes = (seconds: number) => formatNumber(Math.ceil(seconds / 60))

/** "17 of 20", "12 of 15 minutes" or "17, no limit" */
export function describeAllowance({ kind, used, limit }: Allowance) {
  const amount = kind === 'AUDIO' ? minutes : formatNumber
  const unit = kind === 'AUDIO' ? ' minutes' : ''
  return limit === null
    ? `${amount(used)}${unit}, no limit`
    : `${amount(Math.min(used, limit))} of ${amount(limit)}${unit}`
}

const LEFT: Record<Allowance['kind'], [one: string, many: string]> = {
  TEXT: ['text answer', 'text answers'],
  IMAGE: ['image answer', 'image answers'],
  AUDIO: ['minute of listening', 'minutes of listening'],
}
/** "17 text answers, 5 image answers, 12 minutes of listening". Only what is limited. */
export function describeLeft(allowances: Allowance[]) {
  return allowances
    .filter(({ limit }) => limit !== null)
    .map(({ kind, used, limit }) => {
      const left = Math.max(limit! - used, 0)
      const amount = kind === 'AUDIO' ? Math.floor(left / 60) : left
      return `${formatNumber(amount)} ${LEFT[kind][amount === 1 ? 0 : 1]}`
    })
    .join(', ')
}

const SHORT: Record<Allowance['kind'], string> = { TEXT: 'text', IMAGE: 'pictures', AUDIO: 'minutes' }
/** "14 of 20 text, 3 of 5 pictures, 9 of 15 minutes": what is left of what there was. Null where nothing is limited. */
export function describeTracker(allowances: Allowance[]) {
  const limited = allowances.filter(({ limit }) => limit !== null)
  if (limited.length === 0) return null
  return limited
    .map(({ kind, used, limit }) => {
      const inUnit = (value: number) => (kind === 'AUDIO' ? Math.floor(value / 60) : value)
      return `${formatNumber(inUnit(Math.max(limit! - used, 0)))} of ${formatNumber(inUnit(limit!))} ${SHORT[kind]}`
    })
    .join(', ')
}

export const isUsedUp = ({ used, limit }: Allowance) => limit !== null && used >= limit

/** From this share on it is worth a warning. */
const LOW = 0.8
export function allowanceTone(allowance: Allowance): 'normal' | 'warning' | 'danger' {
  if (isUsedUp(allowance)) return 'danger'
  return allowance.limit !== null && allowance.used / allowance.limit >= LOW ? 'warning' : 'normal'
}

/** "today at 4:10 pm", "tomorrow" or "on 26 December" */
export function describeMoment(value: string, now = new Date()) {
  const moment = new Date(value)
  const dayOf = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
  const days = Math.round((dayOf(moment) - dayOf(now)) / 86_400_000)
  if (days <= 0) return `today at ${formatTime(moment)}`
  return days === 1 ? 'tomorrow' : `on ${formatDay(moment)}`
}
