/** The first line of the account: the one thing worth knowing now, and what to do about it. */
import { formatDay } from '@quickassist/ui/lib/format'
import { PRODUCTS } from '../site/api'
import { forecastOf, isLow, isUsedUp, KIND_NAMES, leftOf, readingOf } from './amounts'
import type { Access, Account, Allowance, Order } from './api'

export type Summary = {
  title: string
  text: string
  action: { to: string; label: string } | { pay: Order } | null
}

const PLANS = { to: '/pricing', label: 'See bigger plans' }
const DOWNLOAD = { to: '/download', label: 'Get Party' }

const again = ({ renews_at, ends_at, plan_name }: Access) =>
  renews_at
    ? `You start again with the full amount on ${formatDay(renews_at)}.`
    : ends_at
      ? `Your ${plan_name} plan runs until ${formatDay(ends_at)}.`
      : ''

const list = (names: string[]) =>
  names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`
const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** `online`: orders can be paid on this page. */
export function summaryOf({ access, orders }: Account, online: boolean): Summary {
  const pending = orders.find(({ status }) => status === 'PENDING')
  if (pending) {
    const product = `It is for the ${PRODUCTS[pending.product].inText}.`
    return {
      title: `Your ${pending.plan_name} order waits for the payment`,
      ...(online
        ? { text: `${product} It starts as soon as you have paid.`, action: { pay: pending } }
        : {
            text: `${product} When the payment has arrived, a person switches the plan on, and you see it here.`,
            action: { to: '#orders', label: 'See how to pay' },
          }),
    }
  }
  for (const one of access) {
    const empty = one.allowances.filter(isUsedUp)
    if (empty.length === 0) continue
    const names = empty.map(({ kind }) => (kind === 'AUDIO' ? 'listening' : KIND_NAMES[kind].many))
    return {
      title: `${sentence(list(names))} ${names.join() === 'listening' ? 'is' : 'are'} used up ${PRODUCTS[one.product].where}`,
      text: [again(one), 'A bigger plan starts as soon as it is paid.'].filter(Boolean).join(' '),
      action: PLANS,
    }
  }
  const low = access.flatMap((one) => one.allowances.filter(isLow).map((allowance) => ({ one, allowance })))
  if (low[0]) {
    const { one, allowance } = low.sort((a, b) => partLeft(a.allowance) - partLeft(b.allowance))[0]!
    const { figure, unit } = readingOf(allowance)
    const until = forecastOf(allowance, one)
    return {
      title: `${figure} ${unit} left ${PRODUCTS[one.product].where}`,
      text: [until && `At your pace that lasts until ${formatDay(until)}.`, again(one)].filter(Boolean).join(' '),
      action: PLANS,
    }
  }
  const used = access.some((one) => one.allowances.some((allowance) => allowance.used > 0))
  if (!used) {
    return {
      title: 'Nothing used yet. Ask something',
      text: 'Get Party on your computer and sign in with this account. What you use is counted here.',
      action: DOWNLOAD,
    }
  }
  if (access.every((one) => one.allowances.every(({ limit }) => limit === null))) {
    return { title: 'No limits for you', text: 'Nothing here can run out at the moment.', action: DOWNLOAD }
  }
  const paid = access.find(({ source }) => source === 'PAID')
  if (paid?.ends_at) {
    return {
      title: `${paid.plan_name} runs until ${formatDay(paid.ends_at)}`,
      text: `That is your plan for the ${PRODUCTS[paid.product].inText}. It does not renew by itself.`,
      action: { to: '/pricing', label: 'See the plans' },
    }
  }
  return { title: 'You have enough left', text: again(access[0]!), action: DOWNLOAD }
}

const partLeft = (allowance: Allowance) => leftOf(allowance)! / allowance.limit!
