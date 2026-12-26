/** What the plan still covers, and what can be bought, for the answer box. A page gets finished words, and never an address. */
import type { Schema } from '@quickassist/shared-types'
import { apiUrl, readJson, send } from '@ui/lib/http'
import { isUsedUp, type ProductAccess } from '@ui/lib/allowance'
import { formatPrice, limitsInWords, periodOf } from '@ui/lib/plans'
import { CLIENT } from '~/api/tokens'
import type { AnswerKind, PlansReply } from '~/shared/messages'
import { asUser } from './answer'

const read = async <T>(path: string) =>
  readJson<T>(await asUser(({ accessToken }) => send(apiUrl(path), { headers: { ...CLIENT, Authorization: `Bearer ${accessToken}` } })))
const readSite = () => read<Schema<'PublicSite'>>('/public/site')

export async function readPlans(kind: AnswerKind): Promise<PlansReply> {
  const [access, site] = await Promise.all([read<ProductAccess>('/account/allowance'), readSite()])
  const own = access.allowances.find((one) => one.kind === kind)
  const offer = site.products.find(({ product }) => product === 'EXTENSION')
  const paid = offer && !offer.free_for_all ? offer.plans.filter(({ is_free }) => !is_free) : []
  return {
    ok: true,
    isCovered: own !== undefined && access.source !== 'NONE' && !isUsedUp(own),
    // Without online payment an order waits until a person has seen the money.
    verb: site.online_payment === 'OFF' ? 'Order' : 'Buy',
    plans: paid.map((plan) => ({
      id: plan.id,
      name: plan.name,
      price: `${formatPrice(plan.price)} ${periodOf(plan)}`.trim(),
      contents: limitsInWords(plan),
      isRecommended: plan.is_recommended,
    })),
  }
}

/** The address comes from the backend each time: it is the only one who knows where its website is. */
export async function openPlans(plan?: string) {
  const { website_url } = await readSite()
  if (!/^https?:\/\//.test(website_url)) throw new Error('The server has no website.')
  await chrome.tabs.create({ url: `${website_url}/pricing${plan ? `?plan=${plan}` : ''}` })
}
